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

AGENT_VERSION=2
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
# port the LisekMovie server listens on (counts connected clients)
SERVER_PORT=8096
# folders whose disks are shown
WATCH_DIRS="/ $HOME $HOME/lisek $HOME/lisek-file"
# shellcheck disable=SC1091
[ -f "$DIR/agent.conf" ] && . "$DIR/agent.conf"
# sysfs root (tests point it at a fake tree)
SYS="${SYS_ROOT:-/sys}"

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

# GPUs: /sys/class/drm/cardN (not the connector entries like card0-HDMI-A-1)
gpu_cards() { local c; for c in "$SYS"/class/drm/card[0-9]*; do case "${c##*/}" in *-*) ;; *) [ -e "$c/device" ] && echo "$c" ;; esac; done; }
# Intel: time the GPU spent idle (RC6) in ms; busy = 1 - idle/elapsed over the 1 s sample
rc6() { cat "$1/power/rc6_residency_ms" 2>/dev/null || cat "$1/gt/gt0/rc6_residency_ms" 2>/dev/null; }

# per core: "cpuN total idle"
core_sample() { awk '/^cpu[0-9]/{idle=$5+$6; t=0; for(i=2;i<=NF;i++) t+=$i; print $1, t, idle}' /proc/stat; }
# whole disks only: "name sectorsRead sectorsWritten"
disk_sample() { local b; for b in "$SYS"/block/*; do b=${b##*/}; case "$b" in loop*|ram*|zram*|dm-*|sr*) continue ;; esac; awk -v n="$b" '$3==n{print n, $6, $10}' /proc/diskstats; done; }
# "iface rx tx" (bytes since boot)
net_sample() { awk 'NR>2{ gsub(/:/, " "); print $1, $2, $10 }' /proc/net/dev; }

cpu_sample() { awk '/^cpu /{idle=$5+$6; t=0; for(i=2;i<=NF;i++) t+=$i; print t, idle; exit}' /proc/stat; }

status() {
	find_service
	SCOPE=$(unit_scope)
	local t1 i1 t2 i2 cpu
	local -A r1=()
	local g ms1 ms2
	for g in $(gpu_cards); do r1[$g]=$(rc6 "$g"); done
	local cores1 cores2 dstat1 dstat2 nets1 nets2
	ms1=$(date +%s%3N)
	read -r t1 i1 < <(cpu_sample)
	cores1=$(core_sample); dstat1=$(disk_sample); nets1=$(net_sample)
	sleep 1
	read -r t2 i2 < <(cpu_sample)
	cores2=$(core_sample); dstat2=$(disk_sample); nets2=$(net_sample)
	ms2=$(date +%s%3N)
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
	for h in "$SYS"/class/hwmon/hwmon*; do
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
		for f in "$SYS"/class/thermal/thermal_zone*/temp; do
			[ -r "$f" ] || continue
			v=$(cat "$f" 2>/dev/null) || continue
			[ $first = 1 ] || printf ','
			first=0
			printf '{"chip":%s,"label":"","c":%s}' "$(js "$(cat "$(dirname "$f")/type" 2>/dev/null)")" "$(awk -v x="$v" 'BEGIN{printf "%.1f", x/1000}')"
		done
	fi
	printf '],"fans":['
	first=1
	for f in "$SYS"/class/hwmon/hwmon*/fan*_input; do
		[ -r "$f" ] || continue
		v=$(cat "$f" 2>/dev/null) || continue
		[ $first = 1 ] || printf ','
		first=0
		printf '%s' "$(num "$v")"
	done
	printf '],'

	# battery (a laptop as a server: is it on the charger?)
	local b ac=""
	for b in "$SYS"/class/power_supply/*; do
		[ "$(cat "$b/type" 2>/dev/null)" = Mains ] && ac=$(cat "$b/online" 2>/dev/null)
	done
	printf '"power":{"ac":%s,"batteries":[' "$( [ "$ac" = 1 ] && echo true || { [ "$ac" = 0 ] && echo false || echo null; })"
	first=1
	for b in "$SYS"/class/power_supply/BAT*; do
		[ -r "$b/capacity" ] || continue
		[ $first = 1 ] || printf ','
		first=0
		printf '{"name":%s,"percent":%s,"status":%s}' "$(js "${b##*/}")" "$(num "$(cat "$b/capacity" 2>/dev/null)")" "$(js "$(cat "$b/status" 2>/dev/null)")"
	done
	printf ']},'

	# graphics: Intel (i915: frequency + busy from RC6), AMD (gpu_busy_percent, VRAM), NVIDIA (nvidia-smi)
	printf '"gpus":['
	first=1
	local dev drv vid busy cur mx vu vt gname r2
	for g in $(gpu_cards); do
		dev=$(readlink -f "$g/device")
		drv=$(basename "$(readlink -f "$g/device/driver" 2>/dev/null)" 2>/dev/null)
		vid=$(cat "$g/device/vendor" 2>/dev/null)
		[ "$drv" = nvidia ] && continue
		busy="" cur="" mx="" vu="" vt=""
		gname=""
		command -v lspci >/dev/null 2>&1 && gname=$(lspci -s "${dev##*/}" 2>/dev/null | sed 's/^[^:]*: //; s/^[^:]*:[^:]*: //' | head -n1)
		if [ -r "$g/device/gpu_busy_percent" ]; then
			busy=$(cat "$g/device/gpu_busy_percent" 2>/dev/null)
			vu=$(cat "$g/device/mem_info_vram_used" 2>/dev/null)
			vt=$(cat "$g/device/mem_info_vram_total" 2>/dev/null)
		fi
		cur=$(cat "$g/gt_act_freq_mhz" 2>/dev/null || cat "$g/gt_cur_freq_mhz" 2>/dev/null)
		mx=$(cat "$g/gt_max_freq_mhz" 2>/dev/null)
		r2=$(rc6 "$g")
		if [ -z "$busy" ] && [ -n "${r1[$g]:-}" ] && [ -n "$r2" ] && [ "$ms2" -gt "$ms1" ]; then
			busy=$(awk -v a="${r1[$g]}" -v b="$r2" -v t="$((ms2 - ms1))" 'BEGIN{ x = 100 - (b-a)*100/t; if (x<0) x=0; if (x>100) x=100; printf "%.0f", x }')
		fi
		[ $first = 1 ] || printf ','
		first=0
		printf '{"name":%s,"driver":%s,"vendor":%s,"busy":%s,"mhz":%s,"maxMhz":%s,"vramUsed":%s,"vramTotal":%s,"temp":null}' \
			"$(js "$gname")" "$(js "$drv")" "$(js "$vid")" "$(num "$busy")" "$(num "$cur")" "$(num "$mx")" "$(num "$vu")" "$(num "$vt")"
	done
	if command -v nvidia-smi >/dev/null 2>&1; then
		local nn nu nt nmu nmt
		while IFS=',' read -r nn nu nt nmu nmt; do
			[ -n "$nn" ] || continue
			[ $first = 1 ] || printf ','
			first=0
			printf '{"name":%s,"driver":"nvidia","vendor":"0x10de","busy":%s,"mhz":null,"maxMhz":null,"vramUsed":%s,"vramTotal":%s,"temp":%s}' \
				"$(js "$(echo "$nn" | sed 's/^ *//')")" "$(num "${nu// /}")" "$(num "$(( ${nmu// /:-0} * 1048576 ))")" "$(num "$(( ${nmt// /:-0} * 1048576 ))")" "$(num "${nt// /}")"
		done < <(nvidia-smi --query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total --format=csv,noheader,nounits 2>/dev/null)
	fi
	printf '],'

	# ---- more about the machine ----
	local dmi="$SYS/class/dmi/id"
	printf '"machine":{"vendor":%s,"product":%s,"version":%s,"bios":%s},' "$(js "$(cat "$dmi/sys_vendor" 2>/dev/null)")" "$(js "$(cat "$dmi/product_name" 2>/dev/null)")" "$(js "$(cat "$dmi/product_version" 2>/dev/null)")" "$(js "$(cat "$dmi/bios_version" 2>/dev/null)")"
	# cores: usage over the 1 s sample, frequency, governor
	printf '"coreUse":['
	awk 'NR==FNR{t[$1]=$2; i[$1]=$3; next} ($1 in t){a=$2-t[$1]; b=$3-i[$1]; printf "%s%.0f", (n++?",":""), (a>0 ? (a-b)*100/a : 0)}' <(echo "$cores1") <(echo "$cores2")
	printf '],'
	local fq fmax gov
	fq=$(cat "$SYS"/devices/system/cpu/cpu[0-9]*/cpufreq/scaling_cur_freq 2>/dev/null | awk '{s+=$1; n++} END{ if (n) printf "%.0f", s/n/1000 }')
	[ -z "$fq" ] && fq=$(awk -F': ' '/^cpu MHz/{s+=$2; n++} END{ if (n) printf "%.0f", s/n }' /proc/cpuinfo)
	fmax=$(awk '{printf "%.0f", $1/1000}' "$SYS/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq" 2>/dev/null)
	gov=$(cat "$SYS/devices/system/cpu/cpu0/cpufreq/scaling_governor" 2>/dev/null)
	printf '"cpuMhz":%s,"cpuMaxMhz":%s,"governor":%s,' "$(num "$fq")" "$(num "$fmax")" "$(js "$gov")"
	printf '"memDetail":{"cached":%s,"buffers":%s,"shared":%s},' "$(num "$(awk '/^Cached:/{print $2*1024}' /proc/meminfo)")" "$(num "$(awk '/^Buffers:/{print $2*1024}' /proc/meminfo)")" "$(num "$(awk '/^Shmem:/{print $2*1024}' /proc/meminfo)")"
	# physical disks: model, type, size, read/write speed now
	printf '"drives":['
	first=1
	local dn r1s w1s r2s w2s dt
	dt=$(( ms2 > ms1 ? ms2 - ms1 : 1000 ))
	while read -r dn r2s w2s; do
		[ -n "$dn" ] || continue
		read -r _ r1s w1s < <(echo "$dstat1" | awk -v n="$dn" '$1==n')
		[ $first = 1 ] || printf ','
		first=0
		printf '{"name":%s,"model":%s,"ssd":%s,"size":%s,"readBps":%s,"writeBps":%s}' "$(js "$dn")" "$(js "$(cat "$SYS/block/$dn/device/model" 2>/dev/null | sed 's/ *$//')")" \
			"$( [ "$(cat "$SYS/block/$dn/queue/rotational" 2>/dev/null)" = 0 ] && echo true || echo false)" "$(num "$(( $(cat "$SYS/block/$dn/size" 2>/dev/null || echo 0) * 512 ))")" \
			"$(num "$(( (${r2s:-0} - ${r1s:-0}) * 512 * 1000 / dt ))")" "$(num "$(( (${w2s:-0} - ${w1s:-0}) * 512 * 1000 / dt ))")"
	done <<<"$dstat2"
	printf '],'
	# network cards: state, address, link speed, traffic now
	printf '"ifaces":['
	first=1
	local nn rx2 tx2 rx1 tx1 ip4 spd
	while read -r nn rx2 tx2; do
		[ -n "$nn" ] && [ "$nn" != lo ] || continue
		read -r _ rx1 tx1 < <(echo "$nets1" | awk -v n="$nn" '$1==n')
		ip4=$(ip -4 -o addr show dev "$nn" 2>/dev/null | awk '{print $4}' | head -n1)
		spd=$(cat "$SYS/class/net/$nn/speed" 2>/dev/null)
		[ "${spd:-0}" -gt 0 ] 2>/dev/null || spd=""
		[ $first = 1 ] || printf ','
		first=0
		printf '{"name":%s,"state":%s,"ip":%s,"mbit":%s,"wifi":%s,"rxBps":%s,"txBps":%s}' "$(js "$nn")" "$(js "$(cat "$SYS/class/net/$nn/operstate" 2>/dev/null)")" "$(js "$ip4")" "$(num "$spd")" \
			"$( [ -d "$SYS/class/net/$nn/wireless" ] && echo true || echo false)" "$(num "$(( (rx2 - ${rx1:-$rx2}) * 1000 / dt ))")" "$(num "$(( (tx2 - ${tx1:-$tx2}) * 1000 / dt ))")"
	done <<<"$nets2"
	printf '],'
	# battery health
	local bf bd bc
	for b in "$SYS"/class/power_supply/BAT*; do
		[ -r "$b/capacity" ] || continue
		bf=$(cat "$b/energy_full" 2>/dev/null || cat "$b/charge_full" 2>/dev/null)
		bd=$(cat "$b/energy_full_design" 2>/dev/null || cat "$b/charge_full_design" 2>/dev/null)
		bc=$(cat "$b/cycle_count" 2>/dev/null)
		break
	done
	printf '"batteryHealth":{"percent":%s,"cycles":%s},' "$( [ -n "${bf:-}" ] && [ "${bd:-0}" -gt 0 ] 2>/dev/null && awk -v a="$bf" -v b="$bd" 'BEGIN{printf "%.0f", a*100/b}' || printf null)" "$(num "${bc:-}")"
	# top programs by CPU (average since start) and by RAM
	printf '"top":{"cpu":['
	ps -eo pid=,pcpu=,rss=,comm= --sort=-pcpu 2>/dev/null | head -n 6 | awk '{ name=$0; sub(/^ *[0-9]+ +[0-9.]+ +[0-9]+ +/, "", name); gsub(/["\\]|[[:cntrl:]]/, "", name); printf "%s{\"pid\":%d,\"name\":\"%s\",\"cpu\":%s,\"rss\":%d}", (n++?",":""), $1, name, $2, $3*1024 }'
	printf '],"mem":['
	ps -eo pid=,pcpu=,rss=,comm= --sort=-rss 2>/dev/null | head -n 6 | awk '{ name=$0; sub(/^ *[0-9]+ +[0-9.]+ +[0-9]+ +/, "", name); gsub(/["\\]|[[:cntrl:]]/, "", name); printf "%s{\"pid\":%d,\"name\":\"%s\",\"cpu\":%s,\"rss\":%d}", (n++?",":""), $1, name, $2, $3*1024 }'
	printf ']},'
	# system: processes, logged-in users, clients connected to the server, failed units, updates, reboot
	local conns="" failed="" upd="" sec=""
	command -v ss >/dev/null 2>&1 && conns=$(ss -Htn state established "( sport = :$SERVER_PORT )" 2>/dev/null | wc -l)
	command -v systemctl >/dev/null 2>&1 && failed=$(systemctl --failed --no-legend 2>/dev/null | grep -c .)
	if [ -x /usr/lib/update-notifier/apt-check ]; then IFS=';' read -r upd sec < <(/usr/lib/update-notifier/apt-check 2>&1 | tail -n1); fi
	printf '"system":{"procs":%s,"users":%s,"clients":%s,"port":%s,"failedUnits":%s,"updates":%s,"securityUpdates":%s,"rebootRequired":%s,"bootTime":%s},' \
		"$(num "$(ls -d /proc/[0-9]* 2>/dev/null | wc -l)")" "$(num "$(who 2>/dev/null | wc -l)")" "$(num "$conns")" "$(num "$SERVER_PORT")" "$(num "$failed")" "$(num "$upd")" "$(num "$sec")" \
		"$( [ -f /var/run/reboot-required ] && echo true || echo false)" "$(num "$(( $(date +%s) - up ))")"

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
