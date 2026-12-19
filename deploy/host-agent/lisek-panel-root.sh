#!/bin/bash
# LisekMovie Panel root helper. Installed by `npm run host-setup -- --root` as
# /usr/local/libexec/lisek-panel-root (owner root, mode 755, so the machine user can't change it).
# sudoers lets the panel's user run ONLY this file as root; the file itself allows only the
# operations listed below, each with strictly checked arguments. Nothing here runs a command
# taken from the caller, and nothing here deletes files outside the fixed cache/log paths.
set -u
export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin
HELPER_VERSION=3
CONF=/etc/lisek-panel/root.conf
SERVICE=""
# root-owned git checkout of the LisekMovie server with update-linux.sh (set by host-setup from ~/update.sh)
SRC_DIR=""
# shellcheck disable=SC1090
[ -r "$CONF" ] && . "$CONF"

js() {
	local s
	s=$(printf '%s' "${1-}" | tr -d '\000-\010\013\014\016-\037')
	s=${s//\\/\\\\}; s=${s//\"/\\\"}; s=${s//$'\n'/\\n}; s=${s//$'\t'/\\t}
	printf '"%s"' "$s"
}
reply() { printf '{"ok":%s,"message":%s}\n' "$1" "$(js "$2")"; }
die() { reply false "$1"; exit 2; }

# Units the panel may never stop or disable: without them the machine or the panel's own way in breaks.
PROTECTED='^(ssh|sshd|systemd-.*|dbus|dbus-broker|networking|NetworkManager|systemd-networkd|wg-quick@.*|getty@.*|user@.*|polkit|sudo|cron|rsyslog)\.(service|socket)$'

unit_ok() {
	[[ "$1" =~ ^[A-Za-z0-9@._:-]{1,100}\.(service|timer|socket|mount)$ ]] || die "bad unit name"
	systemctl cat -- "$1" >/dev/null 2>&1 || die "no such unit"
}

# du of the root filesystem, two levels, biggest first (read-only).
disk_usage() {
	local out
	out=$(nice -n 19 ionice -c3 du -x -B1 -d 3 / 2>/dev/null | sort -rn | head -n 250)
	printf '{"ok":true,"entries":['
	local first=1 size path
	while IFS=$'\t' read -r size path; do
		[ -n "$path" ] || continue
		[ $first = 1 ] || printf ','
		first=0
		printf '{"size":%s,"path":%s}' "$size" "$(js "$path")"
	done <<<"$out"
	printf ']}\n'
}

# Pull and rebuild the server the same way the machine's own ~/update.sh does
# (sudo git pull --ff-only; sudo bash update-linux.sh --force), but without a password prompt.
# --yes: nobody can answer the script's "Zaktualizować teraz?" from the panel; starting the update is the answer.
# Only the fixed checkout from root.conf, and only if root owns it and nobody else can write to it.
server_update() {
	[ -n "$SRC_DIR" ] || die "SRC_DIR not set in $CONF"
	[[ "$SRC_DIR" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "bad SRC_DIR"
	[ -d "$SRC_DIR/.git" ] && [ -f "$SRC_DIR/update-linux.sh" ] || die "no checkout with update-linux.sh in $SRC_DIR"
	[ "$(stat -c %U "$SRC_DIR")" = root ] && [ "$(stat -c %U "$SRC_DIR/update-linux.sh")" = root ] || die "$SRC_DIR must belong to root"
	find "$SRC_DIR" "$SRC_DIR/update-linux.sh" -maxdepth 0 -perm /022 | grep -q . && die "$SRC_DIR is writable by others"
	local jobs=""
	case "${1:-}" in "") ;; lowmem) jobs=1 ;; *) die "bad option" ;; esac
	cd "$SRC_DIR" || die "cd failed"
	echo "== git pull --ff-only in $SRC_DIR"
	git pull --ff-only || exit $?
	echo "== bash update-linux.sh --force --yes${jobs:+ (CARGO_BUILD_JOBS=1)}"
	if [ -n "$jobs" ]; then CARGO_BUILD_JOBS=1 exec bash update-linux.sh --force --yes; else exec bash update-linux.sh --force --yes; fi
}

bytes_of() { du -sB1 "$@" 2>/dev/null | awk '{s+=$1} END{print s+0}'; }

# System cleanup items: size first ("preview"), then the clean. Fixed paths only.
clean_preview() {
	local n=0
	case "$1" in
		journal) n=$(du -sB1 /var/log/journal 2>/dev/null | awk '{print $1}'); n=$(( ${n:-0} > 209715200 ? n - 209715200 : 0 )) ;;
		apt) n=$(bytes_of /var/cache/apt/archives/*.deb /var/cache/apt/*.bin) ;;
		autoremove) n=$(apt-get -s autoremove 2>/dev/null | awk '/^Remv /{print $2}' | xargs -r dpkg-query -Wf '${Installed-Size}\n' 2>/dev/null | awk '{s+=$1*1024} END{print s+0}') ;;
		oldlogs) n=$(find /var/log -xdev -type f \( -name '*.gz' -o -name '*.[0-9]' -o -name '*.old' \) -printf '%s\n' 2>/dev/null | awk '{s+=$1} END{print s+0}') ;;
		crash) n=$(bytes_of /var/crash/* /var/lib/systemd/coredump/*) ;;
		snap) command -v snap >/dev/null && n=$(snap list --all 2>/dev/null | awk '/disabled/{print "/var/lib/snapd/snaps/"$1"_"$3".snap"}' | xargs -r du -cB1 2>/dev/null | awk 'END{print $1+0}') ;;
		docker) command -v docker >/dev/null && n=$(docker system df --format '{{.Reclaimable}}' 2>/dev/null | head -n1 | grep -oE '^[0-9.]+[kMGT]?B' | awk '{v=$1+0; u=$1; if (u~/GB/) v*=1073741824; else if (u~/MB/) v*=1048576; else if (u~/kB/) v*=1024; print int(v)}') ;;
		*) die "unknown item" ;;
	esac
	printf '{"ok":true,"item":%s,"bytes":%s}\n' "$(js "$1")" "${n:-0}"
}
clean() {
	local out
	case "$1" in
		journal) out=$(journalctl --vacuum-size=200M 2>&1 | tail -n 3) ;;
		apt) out=$(apt-get clean 2>&1) ;;
		autoremove) out=$(DEBIAN_FRONTEND=noninteractive apt-get -y autoremove --purge 2>&1 | tail -n 5) ;;
		oldlogs) out=$(find /var/log -xdev -type f \( -name '*.gz' -o -name '*.[0-9]' -o -name '*.old' \) -delete -print 2>&1 | wc -l) ; out="$out files" ;;
		crash) rm -f /var/crash/* /var/lib/systemd/coredump/* 2>/dev/null; out=done ;;
		snap) out=$(snap list --all 2>/dev/null | awk '/disabled/{print $1, $3}' | while read -r s r; do snap remove "$s" --revision="$r" 2>&1; done | tail -n 3) ;;
		docker) out=$(docker system prune -f 2>&1 | tail -n 2) ;;
		*) die "unknown item" ;;
	esac
	reply true "$out"
}

read -r verb a1 a2 rest <<<"$*"
[ -z "${rest:-}" ] || die "too many arguments"
case "$verb" in
	version) printf '{"helper":%s}\n' "$HELPER_VERSION" ;;
	server)
		[ -n "$SERVICE" ] || die "SERVICE not set in $CONF"
		case "$a1" in start|stop|restart) ;; *) die "bad action" ;; esac
		out=$(systemctl "$a1" -- "$SERVICE" 2>&1) && reply true "$a1 $SERVICE" || reply false "$out" ;;
	unit-restart)
		[[ "$a1" =~ ^wg-quick@ ]] && die "protected unit"
		unit_ok "$a1"
		out=$(systemctl restart -- "$a1" 2>&1) && reply true "restarted $a1" || reply false "$out" ;;
	unit-reset)
		unit_ok "$a1"
		out=$(systemctl reset-failed -- "$a1" 2>&1) && reply true "reset $a1" || reply false "$out" ;;
	unit-disable)
		[[ "$a1" =~ $PROTECTED ]] && die "protected unit"
		unit_ok "$a1"
		[ "$a1" = "$SERVICE" ] && die "use server stop"
		out=$(systemctl disable --now -- "$a1" 2>&1; systemctl reset-failed -- "$a1" 2>&1) && reply true "disabled $a1" || reply false "$out" ;;
	unit-enable)
		unit_ok "$a1"
		out=$(systemctl enable --now -- "$a1" 2>&1) && reply true "enabled $a1" || reply false "$out" ;;
	journal)
		unit_ok "$a1"
		[[ "${a2:-100}" =~ ^[0-9]{1,4}$ ]] || die "bad count"
		printf '{"ok":true,"text":%s}\n' "$(js "$(journalctl -u "$a1" -n "${a2:-100}" --no-pager -o short-iso 2>&1)")" ;;
	journal-follow)
		unit_ok "$a1"
		exec journalctl -u "$a1" -f -n 60 --no-pager -o short-iso ;;
	server-update) server_update "${a1:-}" ;;
	disk-usage) disk_usage ;;
	clean-preview) clean_preview "$a1" ;;
	clean) clean "$a1" ;;
	*) die "unknown command" ;;
esac
