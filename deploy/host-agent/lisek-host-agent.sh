#!/usr/bin/env bash
# LisekMovie Panel host agent. Runs on the machine with the LisekMovie server, started by SSH.
#
# The panel's SSH key is allowed to run only this script (authorized_keys "command=...,restrict"),
# so the key can't open a shell, forward ports or run anything else. The panel asks for one word,
# which SSH passes in SSH_ORIGINAL_COMMAND:
#   status      machine and service state as JSON (read-only)
#   logs        last lines of the LisekMovie service log (read-only)
#   update-log  last lines of the last update run (read-only)
#   restart     restart the LisekMovie service
#   update      start the update script in the background (pulls and rebuilds the server)
#   version     agent version
# Anything else is refused. Optional settings: ~/.lisek-panel/agent.conf (see below).
set -u
export LC_ALL=C

AGENT_VERSION=1
DIR="$HOME/.lisek-panel"

# ---- settings (override in ~/.lisek-panel/agent.conf) ----
# systemd unit of the LisekMovie server; empty = find one whose name starts with "lisek"
SERVICE=""
# process name of the server, used when there is no systemd unit
PROCESS="lisek-server"
# folder with the server's git checkout (for the running commit)
SERVER_DIR="$HOME/lisek"
# command that pulls and rebuilds the server
UPDATE_CMD="bash $HOME/update.sh"
# command that restarts the server; empty = systemctl (user unit, or system unit through sudo -n)
RESTART_CMD=""
# folders whose disks are shown
WATCH_DIRS="/ $HOME $HOME/lisek $HOME/lisek-file"
# shellcheck disable=SC1091
[ -f "$DIR/agent.conf" ] && . "$DIR/agent.conf"

mkdir -p "$DIR" 2>/dev/null
UPDATE_LOG="$DIR/update.log"
UPDATE_STATE="$DIR/update.state"

# ---- JSON helpers (no jq needed) ----
js() {
	local s
	s=$(printf '%s' "${1-}" | tr -d '\000-\010\013\014\016-\037')
	s=${s//\\/\\\\}
	s=${s//\"/\\\"}
	s=${s//$'\n'/\\n}
	s=${s//$'\t'/\\t}
	s=${s//$'\r'/}
	printf '"%s"' "$s"
}
num() { # a number, or null
	case "${1-}" in '' | *[!0-9.-]* | . | - ) printf 'null' ;; *) printf '%s' "$1" ;; esac
}

# ---- systemd unit ----
unit_scope() { # prints "user", "system" or nothing
	command -v systemctl >/dev/null 2>&1 || return 0
	[ -n "$SERVICE" ] || return 0
	if systemctl --user cat "$SERVICE" >/dev/null 2>&1; then echo user; return; fi
	if systemctl cat "$SERVICE" >/dev/null 2>&1; then echo system; fi
}
find_service() {
	[ -n "$SERVICE" ] && return
	command -v systemctl >/dev/null 2>&1 || return
	local u
	u=$(systemctl --user list-unit-files --type=service --no-legend 2>/dev/null | awk '{print $1}' | grep -i '^lisek' | head -n1)
	[ -z "$u" ] && u=$(systemctl list-unit-files --type=service --no-legend 2>/dev/null | awk '{print $1}' | grep -i '^lisek' | head -n1)
	SERVICE="$u"
}
sc() { # systemctl in the right scope
	if [ "$SCOPE" = user ]; then systemctl --user "$@"; else systemctl "$@"; fi
}

cpu_sample() { awk '/^cpu /{idle=$5+$6; t=0; for(i=2;i<=NF;i++) t+=$i; print t, idle; exit}' /proc/stat; }

status() {
	find_service
	SCOPE=$(unit_scope)
	local t1 i1 t2 i2 cpu
	read -r t1 i1 < <(cpu_sample)
	sleep 1
	read -r t2 i2 < <(cpu_sample)
	cpu=$(awk -v a="$((t2 - t1))" -v b="$((i2 - i1))" 'BEGIN{ if (a>0) printf "%.1f", (a-b)*100/a; else print 0 }')

	local up load1 load5 load15
	up=$(awk '{printf "%d", $1}' /proc/uptime)
	read -r load1 load5 load15 _ < /proc/loadavg
	local mt ma st sf
	mt=$(awk '/^MemTotal:/{print $2*1024}' /proc/meminfo)
	ma=$(awk '/^MemAvailable:/{print $2*1024}' /proc/meminfo)
	st=$(awk '/^SwapTotal:/{print $2*1024}' /proc/meminfo)
	sf=$(awk '/^SwapFree:/{print $2*1024}' /proc/meminfo)
	local os=""
	[ -r /etc/os-release ] && os=$(. /etc/os-release && printf '%s' "${PRETTY_NAME:-$NAME}")
	local model
	model=$(awk -F': ' '/^model name/{print $2; exit}' /proc/cpuinfo)

	printf '{"agent":%s,"time":%s,"hostname":%s,"os":%s,"kernel":%s,"cpuModel":%s,"cores":%s,' \
		"$AGENT_VERSION" "$(date +%s)" "$(js "$(hostname)")" "$(js "$os")" "$(js "$(uname -r)")" "$(js "$model")" "$(num "$(nproc 2>/dev/null)")"
	printf '"uptime":%s,"load":[%s,%s,%s],"cpu":%s,' "$(num "$up")" "$(num "$load1")" "$(num "$load5")" "$(num "$load15")" "$(num "$cpu")"
	printf '"mem":{"total":%s,"available":%s,"swapTotal":%s,"swapFree":%s},' "$(num "$mt")" "$(num "$ma")" "$(num "$st")" "$(num "$sf")"

	# disks: one entry per mount point
	printf '"disks":['
	local first=1 seen=" " d line
	for d in $WATCH_DIRS; do
		[ -e "$d" ] || continue
		line=$(df -P -B1 "$d" 2>/dev/null | awk 'NR==2{print $6"\t"$2"\t"$3"\t"$4}')
		[ -n "$line" ] || continue
		local mnt size used avail
		IFS=$'\t' read -r mnt size used avail <<<"$line"
		case "$seen" in *" $mnt "*) continue ;; esac
		seen="$seen$mnt "
		[ $first = 1 ] || printf ','
		first=0
		printf '{"mount":%s,"path":%s,"size":%s,"used":%s,"avail":%s}' "$(js "$mnt")" "$(js "$d")" "$(num "$size")" "$(num "$used")" "$(num "$avail")"
	done
	printf '],'

	# temperatures and fans (hwmon: coretemp, thinkpad, acpitz, ...)
	printf '"temps":['
	first=1
	local h f name label v n=0
	for h in /sys/class/hwmon/hwmon*; do
		[ -r "$h/name" ] || continue
		name=$(cat "$h/name" 2>/dev/null)
		for f in "$h"/temp*_input; do
			[ -r "$f" ] || continue
			v=$(cat "$f" 2>/dev/null) || continue
			[ -n "$v" ] || continue
			label=$(cat "${f%_input}_label" 2>/dev/null || true)
			[ $n -lt 24 ] || break
			n=$((n + 1))
			[ $first = 1 ] || printf ','
			first=0
			printf '{"chip":%s,"label":%s,"c":%s}' "$(js "$name")" "$(js "$label")" "$(awk -v x="$v" 'BEGIN{printf "%.1f", x/1000}')"
		done
	done
	if [ $first = 1 ]; then # no hwmon: thermal zones
		for f in /sys/class/thermal/thermal_zone*/temp; do
			[ -r "$f" ] || continue
			v=$(cat "$f" 2>/dev/null) || continue
			[ $first = 1 ] || printf ','
			first=0
			printf '{"chip":%s,"label":"","c":%s}' "$(js "$(cat "$(dirname "$f")/type" 2>/dev/null)")" "$(awk -v x="$v" 'BEGIN{printf "%.1f", x/1000}')"
		done
	fi
	printf '],"fans":['
	first=1
	for f in /sys/class/hwmon/hwmon*/fan*_input; do
		[ -r "$f" ] || continue
		v=$(cat "$f" 2>/dev/null) || continue
		[ $first = 1 ] || printf ','
		first=0
		printf '%s' "$(num "$v")"
	done
	printf '],'

	# battery (a laptop as a server: is it on the charger?)
	local b ac=""
	for b in /sys/class/power_supply/*; do
		[ "$(cat "$b/type" 2>/dev/null)" = Mains ] && ac=$(cat "$b/online" 2>/dev/null)
	done
	printf '"power":{"ac":%s,"batteries":[' "$( [ "$ac" = 1 ] && echo true || { [ "$ac" = 0 ] && echo false || echo null; })"
	first=1
	for b in /sys/class/power_supply/BAT*; do
		[ -r "$b/capacity" ] || continue
		[ $first = 1 ] || printf ','
		first=0
		printf '{"name":%s,"percent":%s,"status":%s}' "$(js "${b##*/}")" "$(num "$(cat "$b/capacity" 2>/dev/null)")" "$(js "$(cat "$b/status" 2>/dev/null)")"
	done
	printf ']},'

	# network: bytes since boot, all interfaces except loopback and WireGuard
	local rx tx
	read -r rx tx < <(awk 'NR>2{ gsub(/:/, " "); if ($1 != "lo" && $1 !~ /^wg/) { r+=$2; t+=$10 } } END{ printf "%d %d", r, t }' /proc/net/dev)
	printf '"net":{"rx":%s,"tx":%s},' "$(num "$rx")" "$(num "$tx")"

	# the LisekMovie service
	local active="" since="" pid=""
	if [ -n "$SCOPE" ]; then
		active=$(sc is-active "$SERVICE" 2>/dev/null)
		since=$(sc show -p ActiveEnterTimestamp --value "$SERVICE" 2>/dev/null)
		pid=$(sc show -p MainPID --value "$SERVICE" 2>/dev/null)
		[ "$pid" = 0 ] && pid=""
	fi
	[ -z "$pid" ] && pid=$(pgrep -x "$PROCESS" 2>/dev/null | head -n1)
	local rss="" pcpu="" etimes=""
	if [ -n "$pid" ]; then read -r rss pcpu etimes < <(ps -o rss=,pcpu=,etimes= -p "$pid" 2>/dev/null); fi
	local running=false
	if [ -n "$SCOPE" ]; then [ "$active" = active ] && running=true; elif [ -n "$etimes" ]; then running=true; fi
	printf '"service":{"name":%s,"manager":%s,"state":%s,"running":%s,"since":%s,"pid":%s,"rss":%s,"cpu":%s,"seconds":%s,"canRestart":%s},' \
		"$(js "${SERVICE:-$PROCESS}")" "$(js "${SCOPE:-none}")" "$(js "$active")" "$running" "$(js "$since")" "$(num "$pid")" \
		"$( [ -n "$rss" ] && num "$((rss * 1024))" || printf null)" "$(num "$pcpu")" "$(num "$etimes")" \
		"$( { [ -n "$RESTART_CMD" ] || [ "$SCOPE" = user ] || { [ "$SCOPE" = system ] && sudo -n -l systemctl restart "$SERVICE" >/dev/null 2>&1; }; } && echo true || echo false)"

	# the server's code: running commit
	local commit=""
	[ -d "$SERVER_DIR/.git" ] && commit=$(git -C "$SERVER_DIR" log -1 --format='%h%x09%cI%x09%s' 2>/dev/null)
	local ch="" cd="" cs=""
	[ -n "$commit" ] && IFS=$'\t' read -r ch cd cs <<<"$commit"
	printf '"code":{"dir":%s,"commit":%s,"date":%s,"subject":%s},' "$(js "$SERVER_DIR")" "$(js "$ch")" "$(js "$cd")" "$(js "$cs")"

	# the last update run
	local us="" ucode="" ustart="" uend="" upid=""
	[ -r "$UPDATE_STATE" ] && read -r us ucode ustart uend upid < "$UPDATE_STATE"
	if [ "$us" = running ] && [ -n "$upid" ] && ! kill -0 "$upid" 2>/dev/null; then us=lost; fi
	printf '"update":{"state":%s,"exit":%s,"started":%s,"finished":%s,"available":%s}' \
		"$(js "${us:-never}")" "$(num "$ucode")" "$(num "$ustart")" "$(num "$uend")" "$( [ -n "$UPDATE_CMD" ] && echo true || echo false)"
	printf '}\n'
}

reply() { printf '{"ok":%s,"message":%s}\n' "$1" "$(js "$2")"; }

restart() {
	find_service
	SCOPE=$(unit_scope)
	local out
	if [ -n "$RESTART_CMD" ]; then
		out=$(bash -c "$RESTART_CMD" 2>&1) && reply true "Restarted." || reply false "$out"
	elif [ "$SCOPE" = user ]; then
		out=$(systemctl --user restart "$SERVICE" 2>&1) && reply true "Restarted $SERVICE." || reply false "$out"
	elif [ "$SCOPE" = system ]; then
		out=$(sudo -n systemctl restart "$SERVICE" 2>&1) && reply true "Restarted $SERVICE." || reply false "no-sudo: $out"
	else
		reply false "no-service: no systemd unit found and RESTART_CMD is not set in $DIR/agent.conf"
	fi
}

update() {
	[ -n "$UPDATE_CMD" ] || { reply false "UPDATE_CMD is empty"; return; }
	local us="" upid=""
	[ -r "$UPDATE_STATE" ] && read -r us _ _ _ upid < "$UPDATE_STATE"
	if [ "$us" = running ] && [ -n "$upid" ] && kill -0 "$upid" 2>/dev/null; then reply false "already-running"; return; fi
	# Detached from the SSH session: the panel's connection ends now, the update keeps going.
	UPDATE_CMD="$UPDATE_CMD" UPDATE_LOG="$UPDATE_LOG" UPDATE_STATE="$UPDATE_STATE" setsid nohup bash -c '
		start=$(date +%s)
		echo "running - $start - $$" > "$UPDATE_STATE"
		{ echo "== update started $(date -Is)"; cd "$HOME" && bash -c "$UPDATE_CMD"; } > "$UPDATE_LOG" 2>&1 < /dev/null
		code=$?
		echo "== finished with exit code $code at $(date -Is)" >> "$UPDATE_LOG"
		echo "done $code $start $(date +%s) -" > "$UPDATE_STATE"
	' > /dev/null 2>&1 < /dev/null &
	reply true "started"
}

logs() {
	find_service
	SCOPE=$(unit_scope)
	local out=""
	if [ "$SCOPE" = user ]; then out=$(journalctl --user -u "$SERVICE" -n 80 --no-pager -o short-iso 2>&1)
	elif [ "$SCOPE" = system ]; then out=$(journalctl -u "$SERVICE" -n 80 --no-pager -o short-iso 2>&1)
	elif [ -n "${LOG_FILE:-}" ] && [ -r "$LOG_FILE" ]; then out=$(tail -n 80 "$LOG_FILE")
	else out="No systemd unit for the server. Set LOG_FILE in $DIR/agent.conf to show a log file."
	fi
	printf '{"ok":true,"text":%s}\n' "$(js "$out")"
}

case "${SSH_ORIGINAL_COMMAND:-${1:-status}}" in
	status) status ;;
	restart) restart ;;
	update) update ;;
	logs) logs ;;
	update-log) printf '{"ok":true,"text":%s}\n' "$(js "$(tail -n 80 "$UPDATE_LOG" 2>/dev/null)")" ;;
	version) printf '{"agent":%s}\n' "$AGENT_VERSION" ;;
	*) reply false "unknown command"; exit 2 ;;
esac
