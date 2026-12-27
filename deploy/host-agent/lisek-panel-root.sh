#!/bin/bash
# LisekMovie Panel root helper. Installed by `npm run host-setup -- --root` as
# /usr/local/libexec/lisek-panel-root (owner root, mode 755, so the machine user can't change it).
# sudoers lets the panel's user run ONLY this file as root; the file itself allows only the
# operations listed below, each with strictly checked arguments. Nothing here runs a command
# taken from the caller, and nothing here deletes files outside the fixed cache/log paths.
set -u
export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin
HELPER_VERSION=13
CONF=/etc/lisek-panel/root.conf
# tests only (sudo never passes this through, and root ignores it)
[ "$(id -u)" != 0 ] && [ -n "${LISEK_ROOT_CONF:-}" ] && CONF=$LISEK_ROOT_CONF
SERVICE=""
# root-owned git checkout of the LisekMovie server with update-linux.sh (set by host-setup from ~/update.sh)
SRC_DIR=""
# LisekMovie install folder (install.conf, app/), its data folder (.env) and the database backups.
# PREFIX defaults to the folder above src/ of SRC_DIR, DATA_DIR to install.conf's value.
PREFIX=""
DATA_DIR=""
BACKUP_DIR=/var/backups/lisekmovie
# file manager: a folder for uploads (made on first use) and the biggest upload allowed (bytes)
UPLOAD_DIR=/srv/lisekmovie-upload
UPLOAD_MAX=1099511627776
# extra folders for the file manager, separated by ":" (besides the libraries, uploads and backups)
EXTRA_DIRS=""
UPDATE_LOCK=/run/lock/lisekmovie-update.lock
# shellcheck disable=SC1090
[ -r "$CONF" ] && . "$CONF"
if [ -z "$PREFIX" ]; then case "$SRC_DIR" in */src/*) PREFIX=${SRC_DIR%/src/*} ;; *) PREFIX=/opt/lisekmovie ;; esac; fi
if [ -z "$DATA_DIR" ]; then
	# install.conf is shell code owned by root; only the one value is read here, never sourced.
	DATA_DIR=$(sed -n 's/^DATA_DIR=["'"'"']\{0,1\}\([^"'"'"']*\)["'"'"']\{0,1\}$/\1/p' "$PREFIX/install.conf" 2>/dev/null | tail -n1)
	[ -n "$DATA_DIR" ] || DATA_DIR=/var/lib/lisekmovie
fi
ENV_FILE="$DATA_DIR/.env"

js() {
	local s
	s=$(printf '%s' "${1-}" | tr -d '\000-\010\013-\037')
	s=${s//\\/\\\\}; s=${s//\"/\\\"}; s=${s//$'\n'/\\n}; s=${s//$'\t'/\\t}
	printf '"%s"' "$s"
}
num() { [[ "${1:-}" =~ ^-?[0-9]+(\.[0-9]+)?$ ]] && printf '%s' "$1" || printf null; }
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
# ---- how the server is installed, and updating it the same way ----
# install.conf (written by the server's install-linux.sh) names the method: source, docker or release.
# Without it: a .deb package, a manual git clone + docker compose, or the checkout from ~/update.sh.
conf_val() { sed -n "s/^$1=//p" "$PREFIX/install.conf" 2>/dev/null | tail -n1 | sed "s/^['\"]//; s/['\"]$//; s/\\\\\(.\)/\1/g"; }
# A file or folder root may run from: owned by root and not writable by group or others.
root_safe() { local f; for f in "$@"; do [ -e "$f" ] && [ "$(stat -c %u "$f")" = 0 ] && [ -z "$(find "$f" -maxdepth 0 -perm /022 2>/dev/null)" ] || return 1; done; }
DEB_NAMES="lisekmovie lisekmovie-server lisek-server"
install_detect() {
	M="" VER="" UPD="" GITDIR="" PKG=""
	if [ -f "$PREFIX/install.conf" ]; then
		M=$(conf_val METHOD); VER=$(conf_val INSTALLED_VERSION)
		local src; src=$(conf_val SRC_DIR); src=${src:-$PREFIX/src}
		local app="$src/LisekMovie-app"
		[ -n "$SRC_DIR" ] && [ -f "$SRC_DIR/update-linux.sh" ] && app=$SRC_DIR
		if [ "$M" != release ] && [ -d "$app/.git" ] && [ -f "$app/update-linux.sh" ]; then GITDIR=$app; UPD="$app/update-linux.sh"
		elif [ -f "$PREFIX/update-linux.sh" ]; then UPD="$PREFIX/update-linux.sh"; fi
		[ -f "$PREFIX/app/VERSION" ] && VER=$(head -c 80 "$PREFIX/app/VERSION")
		return
	fi
	local n
	for n in $DEB_NAMES; do
		if dpkg-query -W -f '${Status}' "$n" 2>/dev/null | grep -q 'install ok installed'; then M=deb; PKG=$n; VER=$(dpkg-query -W -f '${Version}' "$n"); return; fi
	done
	if command -v docker >/dev/null; then
		local dir; dir=$(docker ps -a --filter label=com.docker.compose.service=lisek-server --format '{{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null | head -n1)
		if [ -n "$dir" ] && [ -f "$dir/update-linux.sh" ]; then M=docker; UPD="$dir/update-linux.sh"; [ -d "$dir/.git" ] && GITDIR=$dir; VER=$(git -C "$dir" rev-parse --short HEAD 2>/dev/null); return; fi
	fi
	if [ -n "$SRC_DIR" ] && [ -d "$SRC_DIR/.git" ] && [ -f "$SRC_DIR/update-linux.sh" ]; then M=source; GITDIR=$SRC_DIR; UPD="$SRC_DIR/update-linux.sh"; return; fi
	M=unknown
}
install_info() {
	install_detect
	local safe=false
	case "$M" in
		deb) safe=true ;;
		source|docker|release) [ -n "$UPD" ] && root_safe "$UPD" "$(dirname "$UPD")" ${GITDIR:+"$GITDIR"} && safe=true ;;
	esac
	printf '{"ok":true,"method":%s,"version":%s,"prefix":%s,"updater":%s,"gitDir":%s,"package":%s,"conf":%s,"safe":%s}\n' "$(js "$M")" "$(js "$VER")" "$(js "$PREFIX")" \
		"$(js "$UPD")" "$(js "$GITDIR")" "$(js "$PKG")" "$( [ -f "$PREFIX/install.conf" ] && echo true || echo false)" "$safe"
}
# A hand-installed Node.js sits in /usr/local/bin, which is not on this helper's own PATH. Only the
# LisekMovie updater gets it, and only when nobody but root can change what is there.
updater_path() {
	local d=${LISEK_LOCAL_BIN:-/usr/local/bin}
	[ "$(id -u)" = 0 ] && d=/usr/local/bin
	[ -e "$d/node" ] && root_safe "$d" "$(readlink -f "$d/node")" && printf '%s:%s' "$d" "$PATH" || printf '%s' "$PATH"
}
server_update() {
	local jobs=""
	case "${1:-}" in "") ;; lowmem) jobs=1 ;; *) die "bad option" ;; esac
	install_detect
	echo "== installation: $M${VER:+ $VER}"
	case "$M" in
		deb)
			# The package's own maintainer scripts update it; back up the database first like update-linux.sh does.
			db_backup before-update >/dev/null 2>&1 && echo "== database backup written" || echo "== database backup skipped (no local database found)"
			echo "== apt-get install --only-upgrade $PKG"
			DEBIAN_FRONTEND=noninteractive apt-get update -q 2>&1 | tail -n 3
			exec env DEBIAN_FRONTEND=noninteractive apt-get install -y -q --only-upgrade -o Dpkg::Options::=--force-confold "$PKG" ;;
		source|docker|release)
			[ -n "$UPD" ] || die "no update-linux.sh found for this installation"
			root_safe "$UPD" "$(dirname "$UPD")" ${GITDIR:+"$GITDIR"} || die "$(dirname "$UPD") must belong to root and not be writable by others"
			if [ -n "$GITDIR" ]; then
				# Fresh updater first (it updates itself only through git).
				echo "== git pull --ff-only in $GITDIR"
				git -C "$GITDIR" pull --ff-only || exit $?
			fi
			cd "$(dirname "$UPD")" || die "cd failed"
			echo "== bash update-linux.sh --force --yes${jobs:+ (CARGO_BUILD_JOBS=1)}"
			PATH=$(updater_path)
			if [ -n "$jobs" ]; then CARGO_BUILD_JOBS=1 exec bash "$UPD" --force --yes; else exec bash "$UPD" --force --yes; fi ;;
		*) die "unknown installation: no install.conf, no package and no checkout" ;;
	esac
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

# ---- stage 2: database backups, server settings, system updates, power ----

# True while update-linux.sh runs (it holds this lock); backups, restores and .env edits wait for it.
updating() { [ -e "$UPDATE_LOCK" ] && ! flock -n "$UPDATE_LOCK" true 2>/dev/null; }

env_value() { sed -n "s/^$1=//p" "$ENV_FILE" 2>/dev/null | tail -n1 | sed 's/^["'"'"']//; s/["'"'"']$//'; }

# DATABASE_URL from the server's .env -> PG_USER PG_PASS PG_HOST PG_PORT PG_DB (the password never
# reaches a command line).
pg_from_env() {
	local url rest auth hostport
	url=$(env_value DATABASE_URL)
	[ -n "$url" ] || { echo "DATABASE_URL is not set in $ENV_FILE"; return 1; }
	rest=${url#*://}; rest=${rest%%\?*}
	auth=${rest%@*}; [ "$auth" = "$rest" ] && auth=""
	hostport=${rest##*@}
	PG_DB=${hostport#*/}; hostport=${hostport%%/*}
	PG_USER=${auth%%:*}; PG_PASS=""
	case "$auth" in *:*) PG_PASS=${auth#*:} ;; esac
	PG_PASS=$(printf '%b' "${PG_PASS//%/\\x}")
	PG_HOST=${hostport%%:*}; PG_PORT=5432
	case "$hostport" in *:*) PG_PORT=${hostport##*:} ;; esac
	[[ "$PG_USER" =~ ^[a-z_][a-z0-9_]{0,62}$ && "$PG_DB" =~ ^[a-z_][a-z0-9_]{0,62}$ && "$PG_PORT" =~ ^[0-9]{1,5}$ ]] || { echo "unexpected DATABASE_URL in $ENV_FILE"; return 1; }
}

# Writes a compressed pg_dump next to the updater's own (same name pattern, so the updater keeps the
# newest 5 of them all). Plain text output for the job log; the last line names the file.
db_backup() {
	local tag=${1:-panel} ver f free
	updating && { echo "An update is running. Try again when it has finished."; return 1; }
	command -v pg_dump >/dev/null || { echo "pg_dump was not found (package postgresql-client)."; return 1; }
	pg_from_env || return 1
	install -d -m 0700 "$BACKUP_DIR"
	free=$(df -PB1 "$BACKUP_DIR" | awk 'NR==2{print $4}')
	[ "${free:-0}" -gt 524288000 ] || { echo "Less than 500 MB free in $BACKUP_DIR: no backup. Free up space first."; return 1; }
	ver=$(cat "$PREFIX/app/VERSION" 2>/dev/null); ver=${ver//[^A-Za-z0-9._+-]/_}
	f="$BACKUP_DIR/lisekmovie-db-$(date +%Y%m%d-%H%M%S)-${ver:-unknown}-$tag.sql.gz"
	echo "== pg_dump $PG_USER@$PG_HOST:$PG_PORT/$PG_DB -> $f"
	# pipefail: a failed pg_dump must fail the backup (gzip alone would still write a valid, empty file).
	if (set -o pipefail; umask 077 && PGPASSWORD=$PG_PASS pg_dump --no-owner --no-privileges -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d "$PG_DB" | gzip -c > "$f.partial") \
		&& [ -s "$f.partial" ] && gzip -t "$f.partial"; then
		mv -f "$f.partial" "$f"
		echo "== saved $(du -h "$f" | awk '{print $1}'): $f"
		return 0
	fi
	rm -f -- "$f.partial"
	echo "== backup failed"
	return 1
}

db_backups() {
	local first=1 f
	printf '{"ok":true,"dir":%s,"pgDump":%s,"updating":%s,"files":[' "$(js "$BACKUP_DIR")" "$(command -v pg_dump >/dev/null && echo true || echo false)" "$(updating && echo true || echo false)"
	while read -r t size f; do
		[ -n "$f" ] || continue
		[ $first = 1 ] || printf ','
		first=0
		printf '{"name":%s,"size":%s,"mtime":%s}' "$(js "${f##*/}")" "$size" "${t%.*}"
	done < <(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'lisekmovie-db-*.sql.gz' -printf '%T@ %s %p\n' 2>/dev/null | sort -rn)
	printf ']}\n'
}

# Restore a backup: a fresh backup of the current database first, then the server stops, the
# database is replaced in ONE transaction (any error leaves the current data as it was), and the
# server starts again. Local PostgreSQL only (run as the postgres superuser, objects owned by the
# server's own role).
db_restore() {
	local name=$1 file rc
	[[ "$name" =~ ^lisekmovie-db-[A-Za-z0-9._+-]{1,120}\.sql\.gz$ ]] || { echo "bad backup name"; return 2; }
	file="$BACKUP_DIR/$name"
	[ -f "$file" ] || { echo "no such backup: $name"; return 2; }
	[ -n "$SERVICE" ] || { echo "SERVICE not set in $CONF"; return 2; }
	command -v psql >/dev/null || { echo "psql was not found."; return 1; }
	pg_from_env || return 1
	case "$PG_HOST" in localhost|127.0.0.1|::1|'') ;; *) echo "The database is not on this machine ($PG_HOST): restore it there."; return 1 ;; esac
	echo "== checking $name"
	gzip -t "$file" || { echo "the backup file is damaged"; return 1; }
	echo "== backup of the current database first (it can be restored the same way)"
	db_backup before-restore || return 1
	echo "== stopping $SERVICE"
	systemctl stop -- "$SERVICE"
	echo "== restoring $name (one transaction)"
	{
		printf 'DROP SCHEMA IF EXISTS public CASCADE;\nCREATE SCHEMA public AUTHORIZATION %s;\nSET ROLE %s;\n' "$PG_USER" "$PG_USER"
		gzip -dc "$file"
	} | PGOPTIONS='-c client_min_messages=warning' runuser -u postgres -- psql -X -q -o /dev/null -v ON_ERROR_STOP=1 --single-transaction -p "$PG_PORT" -d "$PG_DB" -f - 2>&1 | tail -n 20
	rc=${PIPESTATUS[1]}
	[ "$rc" = 0 ] && echo "== restored" || echo "== restore failed, nothing was changed (exit $rc)"
	echo "== starting $SERVICE"
	systemctl start -- "$SERVICE" || rc=1
	return "$rc"
}

# Server settings the panel may show and change: none of them is a secret.
ENV_KEYS="LISEK_LOG_LEVEL LISEK_TRICKPLAY LISEK_TRUST_PROXY LISEK_BIND_ADDR LISEK_CORS_ORIGINS LISEK_FFMPEG LISEK_FFPROBE TZ"
env_valid() {
	local k=$1 v=$2
	case "$k" in
		LISEK_LOG_LEVEL) [[ "$v" =~ ^[a-z][a-z0-9_:=,]{0,199}$ ]] ;;
		LISEK_TRICKPLAY|LISEK_TRUST_PROXY) [[ "$v" =~ ^[01]$ ]] ;;
		LISEK_BIND_ADDR) [[ "$v" =~ ^([0-9.]{7,15}|\[[0-9a-fA-F:]{2,39}\]):[0-9]{1,5}$ ]] ;;
		LISEK_CORS_ORIGINS) [[ -z "$v" || "$v" =~ ^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?(,https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?)*$ ]] ;;
		LISEK_FFMPEG|LISEK_FFPROBE) [[ -z "$v" || ( "$v" =~ ^/[A-Za-z0-9._/-]{1,200}$ && "$v" != *..* ) ]] ;;
		TZ) [[ "$v" =~ ^[A-Za-z_]{1,20}(/[A-Za-z0-9_+-]{1,30}){0,2}$ ]] ;;
		*) return 1 ;;
	esac
}
env_get() {
	[ -f "$ENV_FILE" ] || die "no $ENV_FILE"
	local k first=1 n
	printf '{"ok":true,"file":%s,"updating":%s,"values":{' "$(js "$ENV_FILE")" "$(updating && echo true || echo false)"
	for k in $ENV_KEYS; do
		[ $first = 1 ] || printf ','
		first=0
		if grep -q "^$k=" "$ENV_FILE"; then printf '"%s":%s' "$k" "$(js "$(env_value "$k")")"; else printf '"%s":null' "$k"; fi
	done
	n=$(find "$BACKUP_DIR/env" -maxdepth 1 -type f -name 'env-*' 2>/dev/null | wc -l)
	printf '},"undo":%s}\n' "$n"
}
# Keep a copy of .env (for "undo"), then write the new file next to it and move it over the old one.
env_write() { # stdin: new content
	local tmp
	install -d -m 0700 "$BACKUP_DIR/env"
	cp -p -- "$ENV_FILE" "$BACKUP_DIR/env/env-$(date +%Y%m%d-%H%M%S-%N)" || return 1
	tmp=$(mktemp "$ENV_FILE.panel.XXXXXX") || return 1
	cat > "$tmp"
	chown --reference="$ENV_FILE" -- "$tmp" && chmod --reference="$ENV_FILE" -- "$tmp" && mv -f -- "$tmp" "$ENV_FILE"
}
env_set() {
	local k=$1 enc=$2 v
	[ -f "$ENV_FILE" ] || die "no $ENV_FILE"
	updating && die "update running"
	case " $ENV_KEYS " in *" $k "*) ;; *) die "key not allowed" ;; esac
	[[ "$enc" =~ ^v[A-Za-z0-9_-]{0,400}$ ]] || die "bad value"
	enc=${enc#v}; enc=$(printf '%s' "$enc" | tr '_-' '/+')
	while [ $(( ${#enc} % 4 )) != 0 ]; do enc="$enc="; done
	v=$(printf '%s' "$enc" | base64 -d 2>/dev/null) || die "bad value"
	env_valid "$k" "$v" || die "invalid value for $k"
	if grep -q "^$k=" "$ENV_FILE"; then
		awk -v k="$k" -v v="$v" 'BEGIN{d=0} index($0, k "=") == 1 { if (!d) print k "=" v; d=1; next } { print }' "$ENV_FILE" | env_write || die "write failed"
	else
		{ cat "$ENV_FILE"; printf '%s=%s\n' "$k" "$v"; } | env_write || die "write failed"
	fi
	reply true "$k"
}
env_undo() {
	local last
	updating && die "update running"
	last=$(find "$BACKUP_DIR/env" -maxdepth 1 -type f -name 'env-*' -printf '%f\n' 2>/dev/null | sort | tail -n1)
	[ -n "$last" ] || die "nothing to undo"
	cat -- "$BACKUP_DIR/env/$last" > "$ENV_FILE" && rm -f -- "$BACKUP_DIR/env/$last" && reply true "$last" || reply false "restore failed"
}

APT_ENV="DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l APT_LISTCHANGES_FRONTEND=none"
APT_OPTS=(-o DPkg::Lock::Timeout=300 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold)
# Packages with a newer version, from the last package list refresh (read-only, simulated).
apt_list() {
	command -v apt-get >/dev/null || die "no apt"
	local stamp first=1 name old new sec sim
	# one simulated run (it takes seconds on a slow machine), read twice
	sim=$(apt-get -s -o Debug::NoLocking=1 dist-upgrade 2>/dev/null)
	stamp=$(stat -c %Y /var/lib/apt/periodic/update-success-stamp 2>/dev/null || stat -c %Y /var/lib/apt/lists 2>/dev/null)
	printf '{"ok":true,"refreshed":%s,"reboot":%s,"rebootPkgs":%s,"packages":[' "${stamp:-null}" \
		"$([ -f /var/run/reboot-required ] && echo true || echo false)" "$(js "$(cat /var/run/reboot-required.pkgs 2>/dev/null | sort -u | head -n 20)")"
	while read -r name old new sec; do
		[ -n "$name" ] || continue
		[ $first = 1 ] || printf ','
		first=0
		printf '{"name":%s,"from":%s,"to":%s,"security":%s}' "$(js "$name")" "$(js "$old")" "$(js "$new")" "$sec"
	done < <(printf '%s\n' "$sim" | awk '/^Inst /{
		old = "-"; if ($3 ~ /^\[/) { old = $3; gsub(/[\[\]]/, "", old) }
		m = $0; sub(/^[^(]*\(/, "", m); split(m, a, " ")
		print $2, old, a[1], (m ~ /-security|Debian-Security/ ? "true" : "false") }')
	printf '],"remove":%s}\n' "$(printf '%s\n' "$sim" | grep -c '^Remv ')"
}
apt_refresh() { env $APT_ENV apt-get "${APT_OPTS[@]}" update 2>&1; }
apt_upgrade() {
	local pkgs
	case "$1" in
		all) env $APT_ENV apt-get "${APT_OPTS[@]}" -y --no-remove dist-upgrade 2>&1 ;;
		security)
			pkgs=$(apt-get -s -o Debug::NoLocking=1 dist-upgrade 2>/dev/null | awk '/^Inst / && /-security|Debian-Security/ {print $2}' | grep -E '^[a-z0-9][a-z0-9.+-]*(:[a-z0-9]+)?$')
			[ -n "$pkgs" ] || { echo "No security updates."; return 0; }
			# shellcheck disable=SC2086
			env $APT_ENV apt-get "${APT_OPTS[@]}" -y --only-upgrade install $pkgs 2>&1 ;;
		*) echo "bad option"; return 2 ;;
	esac
}

# Restart or power off the machine. "now" waits 5 s so the answer reaches the panel first.
power() {
	case "$1" in reboot|poweroff) ;; *) die "bad action" ;; esac
	if [ -z "${2:-}" ]; then
		setsid nohup sh -c "sleep 5; systemctl $1" >/dev/null 2>&1 < /dev/null &
		reply true "$1 in 5 s"
		return
	fi
	[[ "$2" =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]] || die "bad time"
	local out
	if [ "$1" = reboot ]; then out=$(shutdown -r "$2" 2>&1); else out=$(shutdown -P "$2" 2>&1); fi && reply true "$out" || reply false "$out"
}
power_status() {
	local f=/run/systemd/shutdown/scheduled usec="" mode=""
	if [ -r "$f" ]; then usec=$(sed -n 's/^USEC=//p' "$f"); mode=$(sed -n 's/^MODE=//p' "$f"); fi
	printf '{"ok":true,"scheduled":%s,"mode":%s,"reboot":%s}\n' "$( [ -n "$usec" ] && echo "$((usec / 1000))" || echo null)" "$(js "$mode")" "$([ -f /var/run/reboot-required ] && echo true || echo false)"
}

# Is a newer server version waiting? update-linux.sh --check (exit 10 = yes); changes nothing.
server_check() {
	updating && die "update running"
	install_detect
	local out rc
	case "$M" in
		deb)
			out=$(DEBIAN_FRONTEND=noninteractive timeout 240 apt-get update -q 2>&1; apt-get -s install --only-upgrade "$PKG" 2>&1 | grep -E "^Inst $PKG ") && [ -n "$(printf '%s' "$out" | grep "^Inst ")" ] && rc=10 || rc=0 ;;
		source|docker|release)
			[ -n "$UPD" ] && root_safe "$UPD" || die "no root-owned update-linux.sh for this installation"
			out=$(cd "$(dirname "$UPD")" && PATH=$(updater_path) NO_COLOR=1 timeout 240 bash "$UPD" --check --yes 2>&1); rc=$? ;;
		*) die "unknown installation" ;;
	esac
	case $rc in
		0) printf '{"ok":true,"available":false,"method":%s,"text":%s}\n' "$(js "$M")" "$(js "$(printf '%s' "$out" | tail -n 30)")" ;;
		10) printf '{"ok":true,"available":true,"method":%s,"text":%s}\n' "$(js "$M")" "$(js "$(printf '%s' "$out" | tail -n 30)")" ;;
		*) reply false "$(printf '%s' "$out" | tail -n 15)" ;;
	esac
}

# ---- file manager: only inside allowed folders (library roots from the database, uploads, backups) ----
# Paths travel as "p" + base64url, so names with spaces or Polish letters pass the agent's argument check.
# Nothing is deleted: "trash" moves into .lisek-trash in the same folder (the server's scanner skips
# hidden folders); emptying the trash is a separate, explicit action.
server_user() {
	local u; u=$(conf_val SERVICE_USER)
	[ -n "$u" ] || u=$(systemctl show -p User --value -- "$SERVICE" 2>/dev/null)
	[ -n "$u" ] && id -u "$u" >/dev/null 2>&1 && printf '%s' "$u" || printf 'root'
}
pdec() {
	[[ "$1" =~ ^p[A-Za-z0-9_-]{1,1400}$ ]] || die "bad path"
	local b=${1#p}; b=${b//-/+}; b=${b//_//}
	while [ $(( ${#b} % 4 )) -ne 0 ]; do b+="="; done
	local out; out=$(printf '%s' "$b" | base64 -d 2>/dev/null) || die "bad path"
	[[ "$out" == /* ]] && [[ "$out" != *$'\n'* ]] && [[ "$out" != *'/../'* ]] && [[ "$out" != *'/..' ]] || die "bad path"
	PDEC=$out
}
# label<TAB>kind<TAB>path for each allowed folder
fs_roots_raw() {
	if pg_from_env >/dev/null 2>&1 && command -v psql >/dev/null; then
		PGPASSWORD=$PG_PASS psql -X -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d "$PG_DB" -At -F $'\t' \
			-c "SELECT l.name, p FROM libraries l, unnest(l.root_paths) p ORDER BY l.sort_order, p" 2>/dev/null | while IFS=$'\t' read -r n p; do [ -n "$p" ] && printf '%s\tmedia\t%s\n' "$n" "$p"; done
	fi
	printf '%s\tupload\t%s\n' "Wgrane pliki" "$UPLOAD_DIR"
	printf '%s\tbackup\t%s\n' "Kopie bazy danych" "$BACKUP_DIR"
	local IFS=:; for p in $EXTRA_DIRS; do [ -n "$p" ] && printf '%s\textra\t%s\n' "${p##*/}" "$p"; done
}
# root of a path (realpath), or die; sets FS_KIND and FS_ROOT
fs_inside() {
	local real=$1 label kind root r
	while IFS=$'\t' read -r label kind root; do
		r=$(realpath -e -- "$root" 2>/dev/null) || continue
		if [ "$real" = "$r" ] || [[ "$real" == "$r"/* ]]; then FS_KIND=$kind; FS_ROOT=$r; return 0; fi
	done < <(fs_roots_raw)
	return 1
}
fs_path() { # P [new] -> checked real path in FS_P (existing unless "new": then the parent must exist)
	local p; pdec "$1"; p=$PDEC
	if [ "${2:-}" = new ]; then
		local parent; parent=$(realpath -e -- "$(dirname -- "$p")" 2>/dev/null) || die "no such folder"
		FS_P="$parent/$(basename -- "$p")"
		fs_inside "$parent" || die "outside allowed folders"
	else
		FS_P=$(realpath -e -- "$p" 2>/dev/null) || die "not found"
		fs_inside "$FS_P" || die "outside allowed folders"
	fi
	[[ "$FS_P" == */.lisek-trash || "$FS_P" == */.lisek-trash/* ]] && die "use the trash actions"
	# machine backups and .env copies hold the server's secrets: never through the file manager
	[[ "$FS_P" == "$BACKUP_DIR/machine" || "$FS_P" == "$BACKUP_DIR/machine/"* || "$FS_P" == "$BACKUP_DIR/env" || "$FS_P" == "$BACKUP_DIR/env/"* ]] && die "outside allowed folders"
	return 0
}
fs_name_ok() { [[ -n "$1" && "$1" != . && "$1" != .. && "$1" != */* && "$1" != .lisek-* && ${#1} -le 255 && "$1" != *$'\n'* ]]; }
can_as() { local u=$1; shift; [ "$u" = root ] && return 0; runuser -u "$u" -- test "$@" 2>/dev/null; }
fs_roots() {
	local su first=1 label kind root real free=null w r
	su=$(server_user)
	printf '{"ok":true,"serverUser":%s,"uploadMax":%s,"roots":[' "$(js "$su")" "$UPLOAD_MAX"
	while IFS=$'\t' read -r label kind root; do
		real=$(realpath -e -- "$root" 2>/dev/null) || real=""
		w=false; r=false; free=null
		if [ -n "$real" ]; then
			can_as "$su" -r "$real" -a -x "$real" && r=true
			can_as "$su" -w "$real" && w=true
			free=$(df -PB1 -- "$real" 2>/dev/null | awk 'NR==2{print $4}')
		fi
		[ $first = 1 ] || printf ','; first=0
		printf '{"label":%s,"kind":%s,"path":%s,"exists":%s,"serverRead":%s,"serverWrite":%s,"free":%s}' "$(js "$label")" "$(js "$kind")" "$(js "${real:-$root}")" \
			"$( [ -n "$real" ] && echo true || echo false)" "$r" "$w" "$(num "$free")"
	done < <(fs_roots_raw)
	printf ']}\n'
}
fs_ls() {
	fs_path "$1"; [ -d "$FS_P" ] || die "not a folder"
	local su; su=$(server_user)
	printf '{"ok":true,"path":%s,"root":%s,"kind":%s,"serverRead":%s,"serverWrite":%s,"entries":' "$(js "$FS_P")" "$(js "$FS_ROOT")" "$(js "$FS_KIND")" \
		"$(can_as "$su" -r "$FS_P" -a -x "$FS_P" && echo true || echo false)" "$(can_as "$su" -w "$FS_P" && echo true || echo false)"
	find "$FS_P" -mindepth 1 -maxdepth 1 ! -name '.lisek-*' ! -path "$BACKUP_DIR/machine" ! -path "$BACKUP_DIR/env" -printf '%y\t%s\t%T@\t%u\t%m\t%f\n' 2>/dev/null | sort -t$'\t' -k6,6 | head -n 3000 | jarr
	printf ',"truncated":%s}\n' "$( [ "$(find "$FS_P" -mindepth 1 -maxdepth 1 | head -n 3001 | wc -l)" -gt 3000 ] && echo true || echo false)"
}
fs_owner_like() { chown --reference="$1" -- "$2" 2>/dev/null || true; } # new files belong to whoever owns the folder (disks like exFAT have no owners)
fs_mkdir() {
	fs_path "$1" new; fs_name_ok "$(basename -- "$FS_P")" || die "bad name"
	[ -e "$FS_P" ] && die "already exists"
	mkdir -- "$FS_P" && fs_owner_like "$(dirname -- "$FS_P")" "$FS_P" && reply true "created" || die "mkdir failed"
}
fs_rename() {
	fs_path "$1"; [ "$FS_P" != "$FS_ROOT" ] || die "cannot rename an allowed folder"
	local n; pdec "$2"; n=$PDEC; n=${n#/}; fs_name_ok "$n" || die "bad name"
	local to; to="$(dirname -- "$FS_P")/$n"
	[ -e "$to" ] && die "already exists"
	mv -n -- "$FS_P" "$to" && reply true "renamed" || die "rename failed"
}
fs_move() {
	fs_path "$1"; local src=$FS_P sroot=$FS_ROOT
	[ "$src" != "$sroot" ] || die "cannot move an allowed folder"
	fs_path "$2"; [ -d "$FS_P" ] || die "target is not a folder"
	[[ "$FS_P" == "$src" || "$FS_P" == "$src"/* ]] && die "cannot move a folder into itself"
	local to="$FS_P/$(basename -- "$src")"
	[ -e "$to" ] && die "already exists"
	mv -n -- "$src" "$to" && reply true "moved" || die "move failed"
}
fs_trash() {
	fs_path "$1"; [ "$FS_P" != "$FS_ROOT" ] || die "cannot remove an allowed folder"
	local id; id="$(date +%Y%m%d-%H%M%S)-$RANDOM"
	local t="$FS_ROOT/.lisek-trash/$id"
	install -d -m 0700 "$t" || die "no trash folder"
	printf 'path=%s\nwhen=%s\nby=%s\n' "$FS_P" "$(date +%s)" "${2:-panel}" > "$t/.meta"
	mv -n -- "$FS_P" "$t/" && reply true "$id" || { rm -rf -- "$t"; die "move to trash failed"; }
}
fs_trash_list() {
	local label kind root real t first=1 p when size
	printf '{"ok":true,"items":['
	while IFS=$'\t' read -r label kind root; do
		real=$(realpath -e -- "$root" 2>/dev/null) || continue
		for t in "$real"/.lisek-trash/*/; do
			[ -f "$t.meta" ] || continue
			p=$(sed -n 's/^path=//p' "$t.meta"); when=$(sed -n 's/^when=//p' "$t.meta")
			size=$(du -sB1 -- "$t" 2>/dev/null | awk '{print $1}')
			[ $first = 1 ] || printf ','; first=0
			printf '{"id":%s,"root":%s,"kind":%s,"path":%s,"when":%s,"size":%s,"by":%s}' "$(js "$(basename -- "$t")")" "$(js "$real")" "$(js "$kind")" "$(js "$p")" "$(num "$when")" "$(num "$size")" "$(js "$(sed -n 's/^by=//p' "$t.meta")")"
		done
	done < <(fs_roots_raw)
	printf ']}\n'
}
fs_trash_item() { # ROOT-P ID -> FS_T (the trash folder of that item)
	fs_path "$1"; [ "$FS_P" = "$FS_ROOT" ] || die "not an allowed folder"
	[[ "$2" =~ ^[0-9]{8}-[0-9]{6}-[0-9]{1,5}$ ]] || die "bad id"
	FS_T="$FS_ROOT/.lisek-trash/$2"; [ -f "$FS_T/.meta" ] || die "no such item"
}
fs_untrash() {
	fs_trash_item "$1" "$2"
	local p; p=$(sed -n 's/^path=//p' "$FS_T/.meta")
	[ -e "$p" ] && die "something already exists at the old place"
	[ -d "$(dirname -- "$p")" ] || die "the old folder is gone"
	mv -n -- "$FS_T/$(basename -- "$p")" "$p" && rm -f -- "$FS_T/.meta" && rmdir -- "$FS_T" && reply true "restored" || die "restore failed"
}
fs_purge() { fs_trash_item "$1" "$2"; rm -rf -- "$FS_T" && reply true "deleted" || die "delete failed"; }
# What the server cannot read (media) or write (uploads) in a folder, and the fix: read access for the
# server's user through ACLs when available, else its group; uploads also get write access.
fs_perm() {
	fs_path "$2"; [ -d "$FS_P" ] || die "not a folder"
	local su; su=$(server_user); [ "$su" = root ] && die "server runs as root"
	local want=rX; [ "$FS_KIND" = upload ] && want=rwX
	case "$1" in
		check)
			local n; n=$(find "$FS_P" -xdev \( -type d ! -perm -o+rx ! -user "$su" \) -o \( -type f ! -perm -o+r ! -user "$su" \) 2>/dev/null | head -n 100000 | while read -r f; do can_as "$su" -r "$f" || echo x; done | wc -l)
			printf '{"ok":true,"unreadable":%s,"user":%s,"acl":%s}\n' "$n" "$(js "$su")" "$(command -v setfacl >/dev/null && echo true || echo false)" ;;
		fix)
			if command -v setfacl >/dev/null; then setfacl -R -m "u:$su:$want" -m "d:u:$su:$want" -- "$FS_P" 2>&1 | tail -n 3
			else chgrp -R -- "$(id -gn "$su")" "$FS_P" && chmod -R "g+$want" -- "$FS_P"; fi
			reply true "fixed" ;;
		*) die "bad option" ;;
	esac
}
fs_get() { fs_path "$1"; [ -f "$FS_P" ] || die "not a file"; exec cat -- "$FS_P"; }
# ---- looking at files in the browser ----
# fs-read P OFFSET LENGTH and fs-play P SECONDS answer with one JSON line, then the raw bytes.
fs_read() {
	fs_path "$1"; [ -f "$FS_P" ] || die "not a file"
	[ "$FS_KIND" != backup ] || die "backups are not shown"
	[[ "$2" =~ ^[0-9]{1,15}$ && "$3" =~ ^[0-9]{1,15}$ ]] || die "bad range"
	printf '{"ok":true,"size":%s}\n' "$(stat -c %s -- "$FS_P")"
	[ "$3" = 0 ] && return 0
	tail -c "+$(( 10#$2 + 1 ))" -- "$FS_P" 2>/dev/null | head -c "$3"
}
# Media programs read files other people made, so they never run as root: they run as the server's user, or
# (server in a container or as root) as the owner of the file, or nobody.
fs_media_user() {
	fs_path "$1"; [ -f "$FS_P" ] || die "not a file"
	[ "$FS_KIND" != backup ] || die "backups are not shown"
	MU=$(server_user)
	[ "$MU" != root ] || MU=$(stat -c %U -- "$FS_P")
	case "$MU" in root|UNKNOWN|"") MU=nobody ;; esac
	can_as "$MU" -r "$FS_P" || die "server cannot read"
}
FF_SAFE=(-protocol_whitelist file,pipe -format_whitelist matroska,webm,mov,mp4,avi,mpegts,mpeg,mpegvideo,asf,flv,ogg,mp3,flac,wav,aac,h264,hevc)
fs_probe_raw() { runuser -u "$MU" -- timeout 20 ffprobe -v error "${FF_SAFE[@]}" -show_entries 'format=format_name,duration,bit_rate:stream=codec_type,codec_name,profile,pix_fmt,width,height,channels,avg_frame_rate,color_transfer:stream_tags=language,title:stream_disposition=attached_pic,default,forced:stream_side_data=side_data_type,dv_profile' -of json=c=1 -- "$FS_P" 2>/dev/null; }
fs_probe() {
	fs_media_user "$1"; command -v ffprobe >/dev/null || die "no ffmpeg"
	local out; out=$(fs_probe_raw) && [[ "$out" == \{* ]] || die "not a media file"
	printf '{"ok":true,"size":%s,"probe":%s}\n' "$(stat -c %s -- "$FS_P")" "$(printf '%s' "$out" | tr -d '\n')"
}
# Copied video can only start at a key frame: where playing from SECONDS really begins, so the clock and subtitles fit.
fs_seek() {
	fs_media_user "$1"; [[ "$2" =~ ^[0-9]{1,6}$ ]] || die "bad time"
	command -v ffprobe >/dev/null || die "no ffmpeg"
	local t; t=$(runuser -u "$MU" -- timeout 20 ffprobe -v error "${FF_SAFE[@]}" -select_streams V:0 -read_intervals "$2%+#1" -show_entries packet=pts_time -of csv=p=0 -- "$FS_P" 2>/dev/null | head -n1 | tr -d ,)
	[[ "$t" =~ ^[0-9]+(\.[0-9]+)?$ ]] || t=$2
	printf '{"ok":true,"start":"%s"}\n' "$t"
}
# A film as MP4 the browser can play, from SECONDS on. H.264 video is copied; anything else is made smaller and
# converted, at low priority so it does not disturb people who are watching.
fs_play() {
	fs_media_user "$1"; [[ "$2" =~ ^[0-9]{1,6}$ ]] || die "bad time"
	command -v ffmpeg >/dev/null || die "no ffmpeg"
	local v; v=$(runuser -u "$MU" -- timeout 20 ffprobe -v error "${FF_SAFE[@]}" -select_streams V:0 -show_entries stream=codec_name,pix_fmt -of csv=p=0 -- "$FS_P" 2>/dev/null | head -n1)
	[ -n "$v" ] || die "not a media file"
	local how=(-c:v libx264 -preset veryfast -crf 24 -pix_fmt yuv420p -vf "scale=-2:'min(720,ih)'" -g 48)
	[ "$v" = h264,yuv420p ] && how=(-c:v copy)
	printf '{"ok":true}\n'
	exec runuser -u "$MU" -- nice -n 15 ffmpeg -nostdin -v error "${FF_SAFE[@]}" -ss "$2" -i "file:$FS_P" -map 0:V:0 -map '0:a:0?' -sn -dn "${how[@]}" \
		-c:a aac -ac 2 -b:a 160k -max_muxing_queue_size 2048 -movflags frag_keyframe+empty_moov+default_base_moof -f mp4 pipe:1 2>/dev/null
}
# Uploads in chunks: fs-put DIR NAME OFFSET [SHA256] appends stdin (max 64 MB) to a hidden part file when its size
# equals OFFSET. With a checksum the piece is read back from the disk: one that differs is cut off again, and a piece
# left half written by a lost connection (OFFSET a little behind the end) is replaced. fs-put-done DIR NAME SIZE checks the size and gives the file its name (never overwrites).
fs_part() { fs_path "$1"; [ -d "$FS_P" ] || die "not a folder"; local n; pdec "$2"; n=$PDEC; n=${n#/}; fs_name_ok "$n" || die "bad name"; FS_NAME=$n; FS_PART="$FS_P/.lisek-upload-$(printf '%s' "$n" | sha1sum | cut -c1-16).part"; }
fs_put() {
	fs_part "$1" "$2"; [[ "$3" =~ ^[0-9]{1,15}$ ]] || die "bad offset"
	[[ "${4:-}" =~ ^([0-9a-f]{64})?$ ]] || die "bad checksum"
	[ "$3" -le "$UPLOAD_MAX" ] || die "file too big"
	local have=0; [ -f "$FS_PART" ] && have=$(stat -c %s -- "$FS_PART")
	[ "$3" = 0 ] && { : > "$FS_PART"; have=0; fs_owner_like "$FS_P" "$FS_PART"; }
	if [ -n "${4:-}" ] && [ "$have" -gt "$3" ] && [ $((have - $3)) -le 67108864 ]; then truncate -s "$3" -- "$FS_PART" && have=$3; fi
	[ "$have" = "$3" ] || die "offset $have"
	local free; free=$(df -PB1 -- "$FS_P" | awk 'NR==2{print $4}')
	[ "${free:-0}" -gt 1073741824 ] || die "less than 1 GB free"
	head -c 67108864 >> "$FS_PART" || die "write failed"
	if [ -n "${4:-}" ] && [ "$(tail -c "+$((10#$3 + 1))" -- "$FS_PART" | sha256sum | cut -d' ' -f1)" != "$4" ]; then truncate -s "$3" -- "$FS_PART"; die "checksum"; fi
	printf '{"ok":true,"size":%s}\n' "$(stat -c %s -- "$FS_PART")"
}
fs_put_done() {
	fs_part "$1" "$2"; [[ "$3" =~ ^[0-9]{1,15}$ ]] || die "bad size"
	[ -f "$FS_PART" ] && [ "$(stat -c %s -- "$FS_PART")" = "$3" ] || die "size does not match"
	local to="$FS_P/$FS_NAME" base ext i=2
	if [ -e "$to" ]; then
		base=${FS_NAME%.*}; ext=${FS_NAME##*.}; [ "$base" = "$FS_NAME" ] && ext="" || ext=".$ext"
		while [ -e "$FS_P/$base ($i)$ext" ]; do i=$((i + 1)); done
		to="$FS_P/$base ($i)$ext"
	fi
	mv -n -- "$FS_PART" "$to" && chmod 0644 -- "$to" && reply true "$(basename -- "$to")" || die "rename failed"
}
# A file already on the machine goes into its place under a new name (never overwrites). On another disk it is copied
# under a hidden name first and compared byte for byte, so the server never sees half a film.
fs_place() {
	fs_path "$1"; [ -f "$FS_P" ] || die "not a file"; local src=$FS_P
	[ "$FS_KIND" != backup ] || die "outside allowed folders"
	fs_part "$2" "$3"; [ "$FS_KIND" != backup ] || die "outside allowed folders"
	local to="$FS_P/$FS_NAME" size free
	[ -e "$to" ] && die "already exists"
	if [ "$(stat -c %d -- "$src")" != "$(stat -c %d -- "$FS_P")" ]; then
		size=$(stat -c %s -- "$src"); free=$(df -PB1 -- "$FS_P" | awk 'NR==2{print $4}')
		[ "${free:-0}" -gt $((size + 1073741824)) ] || die "less than 1 GB free"
		cp -- "$src" "$FS_PART" && cmp -s -- "$src" "$FS_PART" || { rm -f -- "$FS_PART"; die "write failed"; }
		mv -n -- "$FS_PART" "$to" && [ ! -e "$FS_PART" ] || die "move failed"
		rm -f -- "$src"
	else mv -n -- "$src" "$to" && [ ! -e "$src" ] || die "move failed"; fi
	fs_owner_like "$FS_P" "$to"; chmod 0644 -- "$to" 2>/dev/null
	reply true "placed"
}
# Every file under a folder with its size and time ("SIZE<TAB>TIME<TAB>PATH"), hidden ones left out.
fs_tree() {
	fs_path "$1"; [ -d "$FS_P" ] || die "not a folder"; [ "$FS_KIND" != backup ] || die "outside allowed folders"
	local list; list=$(find "$FS_P" -mindepth 1 -maxdepth 6 -name '.*' -prune -o -type f -printf '%s\t%T@\t%P\n' 2>/dev/null | LC_ALL=C sort -t$'\t' -k3 | head -n 5001)
	printf '{"ok":true,"path":%s,"now":%s,"truncated":%s,"files":' "$(js "$FS_P")" "$(date +%s)" "$( [ "$(printf '%s\n' "$list" | wc -l)" -gt 5000 ] && echo true || echo false)"
	{ [ -z "$list" ] || printf '%s\n' "$list"; } | head -n 5000 | jarr
	printf '}\n'
}
# Are two files the same film? Equal sizes and equal samples (16 MB at the start, middle and end); reading 100 GB would take an hour.
fs_same() {
	local a sa sb x y off
	fs_path "$1"; [ -f "$FS_P" ] || die "not a file"; a=$FS_P
	fs_path "$2"; [ -f "$FS_P" ] || die "not a file"
	sa=$(stat -c %s -- "$a"); sb=$(stat -c %s -- "$FS_P")
	[ "$(stat -c %d:%i -- "$a")" = "$(stat -c %d:%i -- "$FS_P")" ] && { printf '{"ok":true,"same":true,"how":"link"}\n'; return; }
	[ "$sa" = "$sb" ] || { printf '{"ok":true,"same":false,"how":"size"}\n'; return; }
	for off in 0 $((sa / 2)) $((sa > 16777216 ? sa - 16777216 : 0)); do
		x=$(tail -c "+$((off + 1))" -- "$a" 2>/dev/null | head -c 16777216 | sha256sum); y=$(tail -c "+$((off + 1))" -- "$FS_P" 2>/dev/null | head -c 16777216 | sha256sum)
		[ "$x" = "$y" ] || { printf '{"ok":true,"same":false,"how":"content"}\n'; return; }
	done
	printf '{"ok":true,"same":true,"how":"%s"}\n' "$( [ "$sa" -le 16777216 ] && echo content || echo samples)"
}
fs_put_abort() { fs_part "$1" "$2"; rm -f -- "$FS_PART"; reply true "aborted"; }

# ---- machine configuration backups ----
# One archive: server settings (.env, install.conf), the newest database backup, the panel's own files
# on the machine (helper config, timers, watchdog), system settings to read back by hand (SSH, lid,
# network, fstab, hosts) and lists (packages, enabled services, timers) with a sha256 manifest.
# WireGuard keys are left out. Archives are root-only (0600) and never sent to the browser.
UNIT_DIR=/etc/systemd/system
[ "$(id -u)" != 0 ] && [ -n "${LISEK_UNIT_DIR:-}" ] && UNIT_DIR=$LISEK_UNIT_DIR
MACHINE_DIR="$BACKUP_DIR/machine"
TMPS=()
trap '[ ${#TMPS[@]} -eq 0 ] || rm -rf -- "${TMPS[@]}"' EXIT
DEST_FILE=/etc/lisek-panel/backup-dest
mb_dest_ok() { # an existing folder on a mounted disk, under /mnt, /media, /srv or the backup folder
	local d; d=$(realpath -e -- "$1" 2>/dev/null) || return 1
	[ -d "$d" ] || return 1
	case "$d/" in /mnt/*|/media/*|/srv/*|"$BACKUP_DIR"/*) ;; *) return 1 ;; esac
	[[ "$d" =~ ^/[A-Za-z0-9._/@+-]+$ ]] || return 1
	printf '%s' "$d"
}
mb_dirs() { echo "$MACHINE_DIR"; [ -r "$DEST_FILE" ] && { local d; d=$(mb_dest_ok "$(head -n1 "$DEST_FILE")") && [ "$d" != "$MACHINE_DIR" ] && echo "$d"; }; }
mb_backup() {
	local dest="$MACHINE_DIR" tmp ts out f
	if [ -n "${1:-}" ]; then dest=$(mb_dest_ok "$1") || die "folder must exist on a disk under /mnt, /media or /srv"; fi
	install -d -m 0700 "$MACHINE_DIR"
	ts=$(date +%Y%m%d-%H%M%S)
	tmp=$(mktemp -d /tmp/lisek-mb.XXXXXX) || die "no temp folder"
	TMPS+=("$tmp")
	echo "== database"
	db_backup machine 2>&1 | tail -n 2
	f=$(find "$BACKUP_DIR" -maxdepth 1 -name 'lisekmovie-db-*.sql.gz' -printf '%T@ %p\n' 2>/dev/null | sort -rn | head -n1 | cut -d' ' -f2-)
	install -d "$tmp/server" "$tmp/panel" "$tmp/system" "$tmp/lists"
	[ -n "$f" ] && cp -p -- "$f" "$tmp/server/"
	echo "== server settings"
	[ -f "$ENV_FILE" ] && cp -p -- "$ENV_FILE" "$tmp/server/env"
	[ -f "$PREFIX/install.conf" ] && cp -p -- "$PREFIX/install.conf" "$tmp/server/install.conf"
	[ -n "$SERVICE" ] && systemctl cat -- "$SERVICE" > "$tmp/server/$SERVICE.txt" 2>/dev/null
	echo "== panel files on the machine"
	cp -rp /etc/lisek-panel "$tmp/panel/etc-lisek-panel" 2>/dev/null
	for u in "$UNIT_DIR"/lisek-panel-*; do [ -e "$u" ] && cp -p -- "$u" "$tmp/panel/"; done
	[ -n "$SERVICE" ] && [ -d "$UNIT_DIR/$SERVICE.d" ] && cp -rp "$UNIT_DIR/$SERVICE.d" "$tmp/panel/"
	echo "== system settings (to read back by hand)"
	for x in /etc/ssh/sshd_config /etc/ssh/sshd_config.d /etc/systemd/logind.conf.d /etc/netplan /etc/fstab /etc/hosts /etc/hostname /etc/crontab /etc/cron.d /var/spool/cron/crontabs; do
		[ -e "$x" ] && { install -d "$tmp/system$(dirname "$x")"; cp -rp -- "$x" "$tmp/system$x"; }
	done
	echo "== lists"
	dpkg --get-selections > "$tmp/lists/packages.txt" 2>/dev/null
	systemctl list-unit-files --state=enabled --no-legend > "$tmp/lists/enabled-services.txt" 2>/dev/null
	systemctl list-timers --all --no-legend > "$tmp/lists/timers.txt" 2>/dev/null
	command -v docker >/dev/null && docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}' > "$tmp/lists/containers.txt" 2>/dev/null
	{ echo "LisekMovie machine backup $ts"; echo "host $(hostname)"; echo "server $(cat "$PREFIX/app/VERSION" 2>/dev/null)"; } > "$tmp/README.txt"
	(cd "$tmp" && find . -type f ! -name MANIFEST.sha256 -print0 | sort -z | xargs -0 sha256sum > MANIFEST.sha256)
	out="$dest/lisek-machine-$ts.tar.gz"
	echo "== archive $out"
	(umask 077 && tar -C "$tmp" -czf "$out.partial" .) && gzip -t "$out.partial" && mv -f "$out.partial" "$out" || { rm -f -- "$out.partial"; die "archive failed"; }
	chmod 0600 "$out"
	[ "$dest" != "$MACHINE_DIR" ] && printf '%s\n' "$dest" > "$DEST_FILE"
	# keep the newest 10 in that folder
	find "$dest" -maxdepth 1 -name 'lisek-machine-*.tar.gz' -printf '%T@ %p\n' | sort -rn | tail -n +11 | cut -d' ' -f2- | xargs -r rm -f --
	echo "== saved $(du -h "$out" | awk '{print $1}'): $out"
}
mb_list() {
	local d first=1
	printf '{"ok":true,"dest":%s,"files":[' "$(js "$(head -n1 "$DEST_FILE" 2>/dev/null)")"
	while read -r d; do
		while read -r t size f; do
			[ -n "$f" ] || continue
			[ $first = 1 ] || printf ','; first=0
			printf '{"name":%s,"dir":%s,"size":%s,"mtime":%s}' "$(js "${f##*/}")" "$(js "$d")" "$size" "${t%.*}"
		done < <(find "$d" -maxdepth 1 -type f -name 'lisek-machine-*.tar.gz' -printf '%T@ %s %p\n' 2>/dev/null | sort -rn)
	done < <(mb_dirs)
	printf '],"disks":'
	findmnt -rn -o TARGET,SIZE,AVAIL -t ext4,ext3,xfs,btrfs,vfat,exfat,ntfs,ntfs3,fuseblk 2>/dev/null | awk '$1 ~ /^\/(mnt|media|srv)\// {print $1 "\t" $2 "\t" $3}' | jarr
	printf '}\n'
}
mb_find() { # NAME -> full path, only names this helper writes, only in its folders
	[[ "$1" =~ ^lisek-machine-[0-9]{8}-[0-9]{6}\.tar\.gz$ ]] || die "bad name"
	local d; while read -r d; do [ -f "$d/$1" ] && { printf '%s' "$d/$1"; return 0; }; done < <(mb_dirs)
	die "no such backup"
}
mb_verify() {
	local f tmp; f=$(mb_find "$1") || { printf '%s\n' "$f"; exit 2; }
	tmp=$(mktemp -d /tmp/lisek-mbv.XXXXXX); TMPS+=("$tmp")
	local ok=true msg="" n=0 db=false env=false
	if ! gzip -t "$f" 2>/dev/null || ! tar -C "$tmp" -xzf "$f" 2>/dev/null; then ok=false; msg="archive is damaged"
	elif ! (cd "$tmp" && sha256sum --quiet -c MANIFEST.sha256 >/dev/null 2>&1); then ok=false; msg="files do not match the manifest"
	else
		n=$(grep -c . "$tmp/MANIFEST.sha256")
		# a real dump, not an empty one
		local dump; dump=$(ls "$tmp"/server/lisekmovie-db-*.sql.gz 2>/dev/null | head -n1)
		[ -n "$dump" ] && gzip -t "$dump" 2>/dev/null && gzip -dc "$dump" | head -c 4000 | grep -q 'PostgreSQL database dump' && db=true
		[ -f "$tmp/server/env" ] && env=true
	fi
	printf '{"ok":true,"valid":%s,"message":%s,"files":%s,"database":%s,"settings":%s}\n' "$ok" "$(js "$msg")" "$n" "$db" "$env"
}
# Restore the server's and the panel's own settings (not the database, not system files): a copy of the
# current ones first, then .env, install.conf, the panel's timers and watchdog, then the server restarts.
mb_restore() {
	local f tmp; f=$(mb_find "$1") || { printf '%s\n' "$f"; exit 2; }
	tmp=$(mktemp -d /tmp/lisek-mbr.XXXXXX); TMPS+=("$tmp")
	tar -C "$tmp" -xzf "$f" && (cd "$tmp" && sha256sum --quiet -c MANIFEST.sha256) || die "backup is damaged, nothing changed"
	echo "== safety copy of the current settings"
	mb_backup >/dev/null 2>&1 && echo "   done" || echo "   (could not make it)"
	if [ -f "$tmp/server/env" ]; then install -d -m 0700 "$BACKUP_DIR/env"; [ -f "$ENV_FILE" ] && cp -p -- "$ENV_FILE" "$BACKUP_DIR/env/env-$(date +%Y%m%d-%H%M%S)"; install -m 0600 -o "$(stat -c %u "$ENV_FILE" 2>/dev/null || echo 0)" -g "$(stat -c %g "$ENV_FILE" 2>/dev/null || echo 0)" "$tmp/server/env" "$ENV_FILE"; echo "== server .env restored"; fi
	[ -f "$tmp/server/install.conf" ] && install -m 0644 -o root -g root "$tmp/server/install.conf" "$PREFIX/install.conf" && echo "== install.conf restored"
	local u; for u in "$tmp"/panel/lisek-panel-*; do [ -f "$u" ] && install -m 0644 "$u" "$UNIT_DIR/" && echo "== ${u##*/} restored"; done
	[ -n "$SERVICE" ] && [ -d "$tmp/panel/$SERVICE.d" ] && { install -d "$UNIT_DIR/$SERVICE.d"; cp -p "$tmp/panel/$SERVICE.d"/50-lisek-panel-* "$UNIT_DIR/$SERVICE.d/" 2>/dev/null; echo "== watchdog restored"; }
	systemctl daemon-reload
	for u in "$tmp"/panel/lisek-panel-*.timer; do [ -f "$u" ] && systemctl enable --now "${u##*/}" >/dev/null 2>&1; done
	[ -n "$SERVICE" ] && { echo "== restarting $SERVICE"; systemctl restart -- "$SERVICE"; }
	echo "== done. The database was not changed: restore it in Maszyna → Serwer if needed. System files (SSH, network) are in the archive under system/ to copy back by hand."
}

# ---- schedules (systemd timers) and the server watchdog ----
# Fixed task names; each becomes lisek-panel-NAME.service + .timer that run "sched-run NAME" here.
SELF=/usr/local/libexec/lisek-panel-root
SCHED_TASKS="db-backup machine-backup apt-security cleanup server-restart server-update"
SCHED_LOG=/var/log/lisek-panel/sched.log
sched_ok() { case " $SCHED_TASKS " in *" $1 "*) ;; *) die "unknown task" ;; esac; }
# "mon+thu@03:30" or "daily@04:00" -> systemd OnCalendar ("Mon,Thu *-*-* 03:30:00")
sched_calendar() {
	[[ "$1" =~ ^(daily|((mon|tue|wed|thu|fri|sat|sun)(\+(mon|tue|wed|thu|fri|sat|sun)){0,6}))@([01][0-9]|2[0-3]):([0-5][0-9])$ ]] || return 1
	local days=${1%@*} time=${1#*@}
	if [ "$days" = daily ]; then printf '*-*-* %s:00' "$time"; else printf '%s *-*-* %s:00' "${days//+/,}" "$time"; fi
}
sched_list() {
	local n f spec next last
	printf '{"ok":true,"tasks":['
	local first=1
	for n in $SCHED_TASKS; do
		f="$UNIT_DIR/lisek-panel-$n.timer"
		spec=""; next=""
		[ -f "$f" ] && spec=$(sed -n 's/^# spec: //p' "$f")
		[ -f "$f" ] && next=$(systemctl show -p NextElapseUSecRealtime --value "lisek-panel-$n.timer" 2>/dev/null)
		last=$(grep " $n " "$SCHED_LOG" 2>/dev/null | tail -n1)
		[ $first = 1 ] || printf ','; first=0
		printf '{"name":%s,"spec":%s,"next":%s,"last":%s}' "$(js "$n")" "$(js "$spec")" "$(js "$next")" "$(js "$last")"
	done
	printf '],"history":'; tail -n 60 "$SCHED_LOG" 2>/dev/null | jarr
	printf ',"watchdog":%s}\n' "$(watchdog_json)"
}
sched_set() {
	sched_ok "$1"
	local cal; cal=$(sched_calendar "$2") || die "bad time"
	install -d "$UNIT_DIR"
	printf '# Written by LisekMovie Panel (Maszyna → Harmonogram). Remove from the panel.\n[Unit]\nDescription=LisekMovie Panel task %s\n\n[Service]\nType=oneshot\nExecStart=%s sched-run %s\nNice=10\n' "$1" "$SELF" "$1" > "$UNIT_DIR/lisek-panel-$1.service"
	printf '# Written by LisekMovie Panel (Maszyna → Harmonogram). Remove from the panel.\n# spec: %s\n[Unit]\nDescription=LisekMovie Panel task %s (timer)\n\n[Timer]\nOnCalendar=%s\nPersistent=false\nRandomizedDelaySec=60\n\n[Install]\nWantedBy=timers.target\n' "$2" "$1" "$cal" > "$UNIT_DIR/lisek-panel-$1.timer"
	systemctl daemon-reload && systemctl enable --now "lisek-panel-$1.timer" >/dev/null 2>&1 || die "systemctl failed"
	reply true "$1 $2"
}
sched_del() {
	sched_ok "$1"
	systemctl disable --now "lisek-panel-$1.timer" >/dev/null 2>&1
	rm -f "$UNIT_DIR/lisek-panel-$1.timer" "$UNIT_DIR/lisek-panel-$1.service"
	systemctl daemon-reload
	reply true "removed $1"
}
# Someone is watching: established connections to the server port.
watching() { local port; port=$(env_value LISEK_HTTP_PORT); [ "$(ss -Htn state established "( sport = :${port:-8096} )" 2>/dev/null | wc -l)" -gt 0 ]; }
sched_run() {
	sched_ok "$1"
	install -d -m 0750 "$(dirname "$SCHED_LOG")"
	local start rc=0 note="" tries=0
	start=$(date -Is)
	case "$1" in
		server-restart|server-update)
			# Maintenance window: wait while someone watches, up to 2 hours from the planned time.
			while watching && [ $tries -lt 12 ]; do tries=$((tries + 1)); sleep 600; done
			if watching; then echo "$start $1 skipped someone-watching" >> "$SCHED_LOG"; return 0; fi ;;
	esac
	case "$1" in
		db-backup) note=$(db_backup scheduled 2>&1 | tail -n1); rc=${PIPESTATUS[0]} ;;
		machine-backup) local dst=""; [ -r "$DEST_FILE" ] && dst=$(head -n1 "$DEST_FILE"); note=$( (mb_backup $dst) 2>&1 | tail -n1); rc=$? ;;
		apt-security) env $APT_ENV apt-get "${APT_OPTS[@]}" update >/dev/null 2>&1; note=$(apt_upgrade security 2>&1 | tail -n1); rc=$? ;;
		cleanup) clean journal >/dev/null 2>&1; clean apt >/dev/null 2>&1; note="journal+apt" ;;
		server-restart) [ -n "$SERVICE" ] && note=$(systemctl restart -- "$SERVICE" 2>&1); rc=$? ;;
		server-update)
			if updating; then echo "$start $1 skipped update-running" >> "$SCHED_LOG"; return 0; fi
			local chk; chk=$(server_check 2>/dev/null)
			if printf '%s' "$chk" | grep -q '"available":true'; then
				install -d /var/log/lisek-panel
				( server_update ) > /var/log/lisek-panel/sched-update.log 2>&1; rc=$?; note="updated, log /var/log/lisek-panel/sched-update.log"
			else note="up to date"; fi ;;
	esac
	printf '%s\n' "$(printf '%s' "$start $1 exit=$rc ${note//$'\n'/ }" | head -c 400)" >> "$SCHED_LOG"
	return $rc
}

# Watchdog: systemd restarts the server when it dies; after N failed starts in 10 minutes it stops trying.
WD_FILE() { printf '%s/%s.d/50-lisek-panel-watchdog.conf' "$UNIT_DIR" "$SERVICE"; }
watchdog_json() {
	local f; f=$(WD_FILE)
	local on=false tries="" nr result
	[ -n "$SERVICE" ] && [ -f "$f" ] && { on=true; tries=$(sed -n 's/^StartLimitBurst=//p' "$f"); }
	nr=$(systemctl show -p NRestarts --value "$SERVICE" 2>/dev/null)
	result=$(systemctl show -p Result --value "$SERVICE" 2>/dev/null)
	printf '{"on":%s,"tries":%s,"restarts":%s,"result":%s}' "$on" "$(num "$tries")" "$(num "$nr")" "$(js "$result")"
}
watchdog_set() {
	[ -n "$SERVICE" ] || die "SERVICE not set in $CONF"
	local f; f=$(WD_FILE)
	case "$1" in
		on)
			[[ "${2:-5}" =~ ^([1-9]|10)$ ]] || die "bad count"
			install -d "$(dirname "$f")"
			printf '# Written by LisekMovie Panel (Maszyna → Harmonogram → Strażnik). Delete this file to undo.\n[Unit]\nStartLimitIntervalSec=600\nStartLimitBurst=%s\n\n[Service]\nRestart=on-failure\nRestartSec=15\n' "${2:-5}" > "$f" ;;
		off) rm -f "$f" ;;
		*) die "bad option" ;;
	esac
	systemctl daemon-reload || die "daemon-reload failed"
	reply true "watchdog $1"
}

# ---- stage 3: network, security, power settings, containers (read-only unless said otherwise) ----

# JSON array from lines of text. @stdin lines
jarr() { local first=1 l; printf '['; while IFS= read -r l; do [ $first = 1 ] || printf ','; first=0; js "$l"; done; printf ']'; }

# Firewall, listening ports with their programs, Wake-on-LAN of wired cards.
net_root() {
	local fw="none" fwtext="" ifc wol
	if command -v ufw >/dev/null; then fwtext=$(ufw status 2>&1 | head -n 30); case "$fwtext" in *"Status: active"*) fw=ufw-on ;; *) fw=ufw-off ;; esac
	elif command -v nft >/dev/null; then fwtext=$(nft list ruleset 2>/dev/null | head -n 40); [ -n "$fwtext" ] && fw=nft || fw=none; fi
	printf '{"ok":true,"firewall":%s,"firewallText":%s,"ports":' "$(js "$fw")" "$(js "$fwtext")"
	ss -Hltnup 2>/dev/null | awk '{ p=$7; sub(/^users:\(\("/, "", p); sub(/".*/, "", p); print $1 "\t" $5 "\t" p }' | jarr
	printf ',"wol":['
	local first=1
	for ifc in /sys/class/net/*; do
		ifc=${ifc##*/}
		[ -d "/sys/class/net/$ifc/device" ] && [ ! -d "/sys/class/net/$ifc/wireless" ] || continue
		wol=$(ethtool "$ifc" 2>/dev/null | sed -n 's/^\s*Wake-on: //p' | tail -n1)
		[ $first = 1 ] || printf ','; first=0
		printf '{"iface":%s,"mac":%s,"wol":%s}' "$(js "$ifc")" "$(js "$(cat "/sys/class/net/$ifc/address" 2>/dev/null)")" "$(js "$wol")"
	done
	printf ']}\n'
}

# Logins, failed logins, SSH settings, automatic updates (read-only).
security_info() {
	local sshd fails top
	sshd=$(sshd -T 2>/dev/null | grep -E '^(port|passwordauthentication|permitrootlogin|pubkeyauthentication|kbdinteractiveauthentication) ')
	fails=$(journalctl -u ssh -u sshd --since "7 days ago" --no-pager -o cat 2>/dev/null | grep -E "Failed password|Invalid user|authentication failure")
	top=$(printf '%s\n' "$fails" | grep -oE 'from [0-9a-fA-F.:]+' | awk '{print $2}' | sort | uniq -c | sort -rn | head -n 5 | awk '{print $2 " " $1}')
	printf '{"ok":true,"sshd":'; printf '%s\n' "$sshd" | grep . | jarr
	printf ',"logins":'; last -n 15 -F -w -i 2>/dev/null | grep -vE '^(wtmp|$)' | jarr
	printf ',"failedLogins":'; lastb -n 10 -F -w -i 2>/dev/null | grep -vE '^(btmp|$)' | jarr
	printf ',"sshFails7d":%s,"sshFailTop":' "$(printf '%s\n' "$fails" | grep -c .)"; printf '%s\n' "$top" | grep . | jarr
	printf ',"autoUpdates":%s,"sshdPanelConf":%s}\n' "$(dpkg-query -W -f '${Status}' unattended-upgrades 2>/dev/null | grep -q 'install ok installed' && echo true || echo false)" \
		"$(js "$(cat /etc/ssh/sshd_config.d/01-lisek-panel.conf 2>/dev/null)")"
}

# SSH password logins on/off through one drop-in file; checked with sshd -t before the reload.
# sshd keeps the FIRST value it reads, so the file sorts first (01-) to win over e.g. 50-cloud-init.conf.
ssh_password() {
	case "$1" in on|off) ;; *) die "bad option" ;; esac
	local f=/etc/ssh/sshd_config.d/01-lisek-panel.conf v=no
	[ "$1" = on ] && v=yes
	[ -d /etc/ssh/sshd_config.d ] || die "no sshd_config.d"
	# The panel's own key keeps working; only passwords change.
	printf '# Set by LisekMovie Panel (Maszyna → Bezpieczeństwo). Delete this file to undo.\nPasswordAuthentication %s\nKbdInteractiveAuthentication %s\n' "$v" "$v" > "$f.new"
	mv -f "$f.new" "$f"
	if ! sshd -t 2>/dev/null; then rm -f "$f"; die "sshd config check failed, nothing changed"; fi
	systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null
	if ! sshd -T 2>/dev/null | grep -qx "passwordauthentication $v"; then
		rm -f "$f"; systemctl reload ssh 2>/dev/null || systemctl reload sshd 2>/dev/null
		die "sshd_config does not read sshd_config.d or sets the value itself, nothing changed"
	fi
	reply true "PasswordAuthentication $v"
}

# Lid switch and power profile.
power_settings() {
	local lid prof="" profs=""
	lid=$(systemd-analyze cat-config systemd/logind.conf 2>/dev/null | sed -n 's/^HandleLidSwitch=//p' | tail -n1)
	if command -v powerprofilesctl >/dev/null; then prof=$(powerprofilesctl get 2>/dev/null); profs=$(powerprofilesctl list 2>/dev/null | sed -n 's/^[* ] *\([a-z-]*\):$/\1/p' | tr '\n' ' '); fi
	# A desktop PC has no lid: then the page hides the switch.
	local haslid=false; compgen -G '/proc/acpi/button/lid/*/state' >/dev/null && haslid=true
	printf '{"ok":true,"hasLid":%s,"lid":%s,"profile":%s,"profiles":%s,"governor":%s}\n' "$haslid" "$(js "${lid:-suspend}")" "$(js "$prof")" "$(js "$profs")" "$(js "$(cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_governor 2>/dev/null)")"
}
power_set() {
	case "$1" in
		lid)
			case "$2" in ignore|suspend|poweroff|lock) ;; *) die "bad option" ;; esac
			install -d /etc/systemd/logind.conf.d
			printf '# Set by LisekMovie Panel (Maszyna → Zasilanie). Delete this file to undo.\n[Login]\nHandleLidSwitch=%s\nHandleLidSwitchExternalPower=%s\nHandleLidSwitchDocked=ignore\n' "$2" "$2" > /etc/systemd/logind.conf.d/90-lisek-panel.conf
			systemctl kill -s HUP systemd-logind 2>/dev/null
			reply true "lid $2" ;;
		profile)
			command -v powerprofilesctl >/dev/null || die "no power profiles"
			case "$2" in performance|balanced|power-saver) ;; *) die "bad option" ;; esac
			out=$(powerprofilesctl set "$2" 2>&1) && reply true "profile $2" || reply false "$out" ;;
		*) die "bad option" ;;
	esac
}

# Containers: list with resource use, logs, restart. Nothing is removed here.
docker_list() {
	command -v docker >/dev/null && docker info >/dev/null 2>&1 || { printf '{"ok":true,"present":false}\n'; return; }
	printf '{"ok":true,"present":true,"containers":'
	docker ps -a --format '{{json .}}' 2>/dev/null | jarr
	printf ',"stats":'
	timeout 20 docker stats --no-stream --format '{{json .}}' 2>/dev/null | jarr
	printf ',"df":%s}\n' "$(js "$(docker system df 2>/dev/null)")"
}
# Unused images (no container, running or stopped, uses them): what "docker-prune" would remove.
docker_unused() {
	local used; used=$(docker ps -a --format '{{.Image}}' 2>/dev/null | xargs -r docker image inspect --format '{{.Id}}' 2>/dev/null | sort -u)
	docker image ls --no-trunc --format '{{.ID}}\t{{.Repository}}:{{.Tag}}\t{{.Size}}\t{{.CreatedSince}}' 2>/dev/null | while IFS=$'\t' read -r id name size since; do
		printf '%s\n' "$used" | grep -qx "$id" || printf '%s\t%s\t%s\n' "$name" "$size" "$since"
	done
}
# A compose-managed container's project: folder, files and service, only when root owns them
# (the files say what runs as root, so nobody else may change them).
compose_of() {
	local dir files svc f
	dir=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' -- "$1" 2>/dev/null)
	files=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}' -- "$1" 2>/dev/null)
	svc=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.service"}}' -- "$1" 2>/dev/null)
	[ -n "$dir" ] && [ -n "$svc" ] && [ -d "$dir" ] || return 1
	for f in "$dir" ${files//,/ }; do
		[ -e "$f" ] && [ "$(stat -c %u "$f")" = 0 ] && ! [ -n "$(find "$f" -maxdepth 0 -perm /022)" ] || return 2
	done
	printf '%s\t%s\t%s\n' "$dir" "$files" "$svc"
}
docker_update() { # pull the image again and recreate the container (compose projects only)
	local c rc dir files svc args=()
	c=$(compose_of "$1"); rc=$?
	[ $rc = 1 ] && die "not compose"
	[ $rc = 2 ] && die "compose files not root-owned"
	IFS=$'\t' read -r dir files svc <<<"$c"
	for f in ${files//,/ }; do args+=(-f "$f"); done
	cd "$dir" || die "no folder"
	echo "== docker compose pull $svc ($dir)"
	docker compose "${args[@]}" pull "$svc" 2>&1 || die "pull failed"
	echo "== docker compose up -d $svc"
	docker compose "${args[@]}" up -d --no-deps "$svc" 2>&1 || die "up failed"
	echo "== done"
}
container_ok() { [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$ ]] && docker inspect -- "$1" >/dev/null 2>&1 || die "no such container"; }

# ---- library refresh: queue a scan the way the server's own "Scan" button does ----
# The server's worker picks up queued jobs within a minute (scan_jobs, the same table and
# "one pending scan per library" rule as POST /api/admin/libraries/{id}/scan). No server change needed.
pg_sql() { # SQL on stdin, psql variables as NAME=VALUE arguments; one line of output
	local v=()
	for a in "$@"; do v+=(-v "$a"); done
	PGPASSWORD=$PG_PASS psql -X -q -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d "$PG_DB" -At -v ON_ERROR_STOP=1 "${v[@]}" -f - 2>&1
}
lib_scan() {
	local out
	pdec "$1"; fs_inside "$PDEC"
	[ "$FS_KIND" = media ] || die "not a library folder"
	pg_from_env >/dev/null || die "no database settings"
	out=$(pg_sql "dir=$PDEC" <<'SQL'
WITH lib AS (
  SELECT l.id, l.name FROM libraries l, unnest(l.root_paths) p
  WHERE :'dir' = p OR starts_with(:'dir', rtrim(p, '/') || '/')
  ORDER BY length(p) DESC LIMIT 1
), ins AS (
  INSERT INTO scan_jobs (library_id) SELECT id FROM lib
  ON CONFLICT (library_id) WHERE status IN ('queued', 'running') DO NOTHING RETURNING id
)
SELECT jsonb_build_object('ok', EXISTS (SELECT 1 FROM lib), 'library', (SELECT name FROM lib), 'created', EXISTS (SELECT 1 FROM ins));
SQL
) || die "database: ${out:0:200}"
	[[ "$out" == '{"ok": true'* ]] || die "no library for this folder"
	printf '%s\n' "$out"
}
# What the server already knows about a file or folder: its films and episodes (read-only).
lib_has() {
	local out
	fs_path "$1"; [ "$FS_KIND" = media ] || die "not a library folder"
	pg_from_env >/dev/null || die "no database settings"
	out=$(pg_sql "a=$PDEC" "b=$FS_P" <<'SQL'
SELECT coalesce(jsonb_agg(x), '[]'::jsonb) FROM (
  SELECT m.file_path AS path, m.title, m.item_type AS type FROM media_items m
  WHERE m.file_path IN (:'a', :'b') OR starts_with(m.file_path, :'a' || '/') OR starts_with(m.file_path, :'b' || '/')
  ORDER BY m.file_path LIMIT 200
) x;
SQL
) || die "database: ${out:0:200}"
	printf '{"ok":true,"items":%s}\n' "$out"
}
# Libraries with their type (movies, tv_shows, concerts, music...), so an upload can go to the right one.
lib_types() {
	local out
	pg_from_env >/dev/null || die "no database settings"
	out=$(pg_sql <<<"SELECT coalesce(jsonb_agg(jsonb_build_object('name', name, 'type', library_type, 'paths', root_paths) ORDER BY sort_order), '[]'::jsonb) FROM libraries;") || die "database: ${out:0:200}"
	printf '{"ok":true,"libraries":%s}\n' "$out"
}
lib_scans() {
	local out
	pg_from_env >/dev/null || die "no database settings"
	out=$(pg_sql <<'SQL'
SELECT coalesce(jsonb_agg(x ORDER BY x.created DESC), '[]'::jsonb) FROM (
  SELECT l.name AS library, j.status, j.phase, j.phase_done, j.phase_total, j.files_found, j.movies_found,
         j.episodes_found, j.unrecognized, left(j.error, 300) AS error,
         extract(epoch FROM j.created_at)::bigint AS created, extract(epoch FROM j.finished_at)::bigint AS finished
  FROM scan_jobs j JOIN libraries l ON l.id = j.library_id
  ORDER BY j.created_at DESC LIMIT 8
) x;
SQL
) || die "database: ${out:0:200}"
	printf '{"ok":true,"jobs":%s}\n' "$out"
}

# One JSON value out of the database, or die. @stdin SQL
pg_json() {
	local out
	pg_from_env >/dev/null || die "no database settings"
	out=$(PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=30000' pg_sql "$@") || die "database: ${out:0:200}"
	printf '%s' "$out"
}
# What the server itself found wrong in its libraries (its "Library health"), newest first.
lib_issues() {
	local out; out=$(pg_json <<'SQL'
SELECT coalesce(jsonb_agg(x), '[]'::jsonb) FROM (
  SELECT i.kind, i.confidence, i.title, i.status, l.name AS library, m.file_path AS path, m.item_type AS type,
         left(i.details::text, 1500) AS details, extract(epoch FROM i.first_seen_at)::bigint AS since, extract(epoch FROM i.last_seen_at)::bigint AS seen
  FROM library_issues i JOIN libraries l ON l.id = i.library_id LEFT JOIN media_items m ON m.id = i.item_id
  WHERE i.status = 'open' ORDER BY i.kind, i.last_seen_at DESC LIMIT 2000
) x;
SQL
) || { printf '%s\n' "$out"; exit 2; }
	printf '{"ok":true,"issues":%s}\n' "$out"
}
# Films and episodes with what is inside them, as the server read it: 1000 at a time from OFFSET.
lib_media() {
	[[ "${1:-0}" =~ ^[0-9]{1,7}$ ]] || die "bad offset"
	local out; out=$(pg_json "off=${1:-0}" <<'SQL'
SELECT coalesce(jsonb_agg(x), '[]'::jsonb) FROM (
  SELECT m.id, m.title, m.item_type AS type, m.year, m.season_number AS season, m.episode_number AS episode, m.series_folder AS series, l.name AS library,
         m.file_path AS path, m.file_size AS size, m.container, m.duration_seconds AS duration, m.bitrate_kbps AS bitrate, m.file_state AS state,
         m.version_of AS "versionOf", m.probed_at IS NOT NULL AS probed, m.probe_error AS "probeError",
         (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('t', s.stream_type, 'c', s.codec, 'p', s.profile, 'l', s.language, 'n', s.title, 'w', s.width, 'h', s.height,
            'b', s.bit_depth, 'x', s.color_transfer, 'dv', s.dovi_profile, 'ch', s.channels, 'f', s.frame_rate, 'd', nullif(s.is_default, false), 'fc', nullif(s.is_forced, false), 'i', s.field_order)) ORDER BY s.stream_index)
          FROM media_streams s WHERE s.media_item_id = m.id) AS streams
  FROM media_items m JOIN libraries l ON l.id = m.library_id
  WHERE l.library_type IN ('movies', 'tv_shows', 'concerts') AND m.file_path IS NOT NULL ORDER BY m.id LIMIT 1000 OFFSET :'off'::int
) x;
SQL
) || { printf '%s\n' "$out"; exit 2; }
	printf '{"ok":true,"media":%s}\n' "$out"
}
# How much room each library takes and what is left on every disk that holds one.
lib_sizes() {
	local out label kind root real first=1; out=$(pg_json <<'SQL'
SELECT coalesce(jsonb_agg(x), '[]'::jsonb) FROM (
  SELECT l.name, l.library_type AS type, count(m.id) AS items, coalesce(sum(m.file_size), 0)::bigint AS bytes, count(m.id) FILTER (WHERE m.file_size IS NULL) AS unknown,
         coalesce(sum(m.file_size) FILTER (WHERE m.discovered_at > now() - interval '30 days'), 0)::bigint AS month
  FROM libraries l LEFT JOIN media_items m ON m.library_id = l.id AND m.file_path IS NOT NULL AND m.file_state IS DISTINCT FROM 'missing'
  GROUP BY l.id ORDER BY l.sort_order
) x;
SQL
) || { printf '%s\n' "$out"; exit 2; }
	printf '{"ok":true,"libraries":%s,"disks":[' "$out"
	while IFS=$'\t' read -r label kind root; do
		real=$(realpath -e -- "$root" 2>/dev/null) || continue
		[ $first = 1 ] || printf ','; first=0
		printf '{"label":%s,"kind":%s,"path":%s,%s}' "$(js "$label")" "$(js "$kind")" "$(js "$real")" "$(df -PB1 -- "$real" 2>/dev/null | awk 'NR==2{printf "\"dev\":\"%s\",\"size\":%s,\"free\":%s", $1, $2, $4}')"
	done < <(fs_roots_raw)
	printf ']}\n'
}
# How films were really played in the last 90 days, without who watched: per film, application and way of playing.
lib_plays() {
	local out; out=$(pg_json <<'SQL'
SELECT jsonb_build_object(
  'now', (SELECT count(*) FROM playback_sessions WHERE ended_at IS NULL AND last_heartbeat_at > now() - interval '3 minutes'),
  'plays', (SELECT coalesce(jsonb_agg(x), '[]'::jsonb) FROM (
    SELECT p.item_id AS id, m.title, m.file_path AS path, coalesce(p.app, p.client_name) AS app, p.platform, p.device_type AS device, p.play_method AS method, p.transcode_reasons AS reasons,
           count(*) AS n, sum(p.stall_count) AS stalls, sum(p.dropped_frames) AS dropped, round(sum(p.watched_seconds))::bigint AS seconds, extract(epoch FROM max(p.started_at))::bigint AS last
    FROM playback_sessions p JOIN media_items m ON m.id = p.item_id WHERE p.started_at > now() - interval '90 days'
    GROUP BY 1, 2, 3, 4, 5, 6, 7, 8 ORDER BY max(p.started_at) DESC LIMIT 3000) x),
  'days', (SELECT coalesce(jsonb_agg(d), '[]'::jsonb) FROM (
    SELECT to_char(started_at, 'YYYY-MM-DD') AS day, count(*) AS n, count(*) FILTER (WHERE play_method = 'transcode') AS transcoded, round(sum(watched_seconds))::bigint AS seconds
    FROM playback_sessions WHERE started_at > now() - interval '30 days' GROUP BY 1 ORDER BY 1) d));
SQL
) || { printf '%s\n' "$out"; exit 2; }
	printf '{"ok":true,"data":%s}\n' "$out"
}
# Is a backup really worth something? Restore it into a new, empty database, count what is in it, drop that database.
# The server's own database is only read, and only for comparing the numbers.
db_test() {
	local name=$1 file t rc rows
	[[ "$name" =~ ^lisekmovie-db-[A-Za-z0-9._+-]{1,120}\.sql\.gz$ ]] || { echo "bad backup name"; return 2; }
	file="$BACKUP_DIR/$name"; [ -f "$file" ] || { echo "no such backup: $name"; return 2; }
	command -v psql >/dev/null || { echo "psql was not found."; return 1; }
	pg_from_env || return 1
	case "$PG_HOST" in localhost|127.0.0.1|::1|'') ;; *) echo "The database is not on this machine ($PG_HOST)."; return 1 ;; esac
	updating && { echo "An update is running. Try again when it has finished."; return 1; }
	echo "== checking $name"; gzip -t "$file" || { echo "the backup file is damaged"; return 1; }
	local need free; need=$(( $(gzip -dc "$file" | wc -c) * 3 )); free=$(df -PB1 "$(runuser -u postgres -- psql -X -At -p "$PG_PORT" -c 'SHOW data_directory' 2>/dev/null || echo /)" 2>/dev/null | awk 'NR==2{print $4}')
	[ "${free:-0}" -gt $((need + 1073741824)) ] || { echo "Not enough free space for the test."; return 1; }
	t="lisek_panel_test_$(date +%s)"
	local su=(runuser -u postgres -- psql -X -q -At -p "$PG_PORT" -v ON_ERROR_STOP=1)
	echo "== restoring into a temporary database $t (the server keeps running)"
	"${su[@]}" -d postgres -c "CREATE DATABASE $t OWNER $PG_USER" || return 1
	trap '"${su[@]}" -d postgres -c "DROP DATABASE IF EXISTS '"$t"'" >/dev/null 2>&1' EXIT
	{ printf 'SET ROLE %s;\n' "$PG_USER"; gzip -dc "$file"; } | PGOPTIONS='-c client_min_messages=warning' nice -n 15 "${su[@]}" -o /dev/null --single-transaction -d "$t" -f - 2>&1 | tail -n 10
	rc=${PIPESTATUS[1]}
	if [ "$rc" = 0 ]; then
		local q="SELECT 'users ' || (SELECT count(*) FROM users) || ' libraries ' || (SELECT count(*) FROM libraries) || ' items ' || (SELECT count(*) FROM media_items)"
		if rows=$("${su[@]}" -d "$t" -c "$q" 2>&1); then echo "== in the backup: $rows"; echo "== on the server now: $("${su[@]}" -d "$PG_DB" -c "$q" 2>&1)"; else echo "$rows"; rc=1; fi
	fi
	"${su[@]}" -d postgres -c "DROP DATABASE IF EXISTS $t" && echo "== temporary database removed"
	trap - EXIT
	[ "$rc" = 0 ] && echo "== test passed" || echo "== test failed (exit $rc)"
	return "$rc"
}

read -r verb a1 a2 a3 a4 rest <<<"$*"
[ -z "${rest:-}" ] || die "too many arguments"
[ "$verb" = fs-put ] || [ -z "${a4:-}" ] || die "too many arguments"
case "$verb" in fs-put|fs-put-done|fs-read|fs-place) ;; *) [ -z "${a3:-}" ] || die "too many arguments" ;; esac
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
	db-backups) db_backups ;;
	db-backup) db_backup panel ;;
	db-restore) db_restore "$a1" ;;
	env-get) env_get ;;
	env-set) env_set "$a1" "${a2:-}" ;;
	env-undo) env_undo ;;
	apt-list) apt_list ;;
	apt-refresh) apt_refresh ;;
	apt-upgrade) apt_upgrade "$a1" ;;
	power) power "$a1" "${a2:-}" ;;
	power-cancel) out=$(shutdown -c 2>&1) && reply true "cancelled" || reply false "$out" ;;
	power-status) power_status ;;
	server-check) server_check ;;
	install-info) install_info ;;
	sched-list) sched_list ;;
	mb-list) mb_list ;;
	lib-scan) lib_scan "$a1" ;;
	lib-scans) lib_scans ;;
	lib-has) lib_has "$a1" ;;
	lib-types) lib_types ;;
	lib-issues) lib_issues ;;
	lib-media) lib_media "${a1:-0}" ;;
	lib-sizes) lib_sizes ;;
	lib-plays) lib_plays ;;
	db-test) db_test "$a1" ;;
	fs-tree) fs_tree "$a1" ;;
	fs-same) fs_same "$a1" "$a2" ;;
	fs-place) fs_place "$a1" "$a2" "$a3" ;;
	fs-roots) install -d -m 0755 "$UPLOAD_DIR" 2>/dev/null && { su=$(server_user); [ "$su" != root ] && chown "$su:" "$UPLOAD_DIR" 2>/dev/null; }; fs_roots ;;
	fs-ls) fs_ls "$a1" ;;
	fs-mkdir) fs_mkdir "$a1" ;;
	fs-rename) fs_rename "$a1" "$a2" ;;
	fs-move) fs_move "$a1" "$a2" ;;
	fs-trash) fs_trash "$a1" "${a2:-panel}" ;;
	fs-trash-list) fs_trash_list ;;
	fs-untrash) fs_untrash "$a1" "$a2" ;;
	fs-purge) fs_purge "$a1" "$a2" ;;
	fs-perm) fs_perm "$a1" "$a2" ;;
	fs-get) fs_get "$a1" ;;
	fs-read) fs_read "$a1" "$a2" "${a3:-}" ;;
	fs-probe) fs_probe "$a1" ;;
	fs-seek) fs_seek "$a1" "${a2:-}" ;;
	fs-play) fs_play "$a1" "${a2:-}" ;;
	fs-put) fs_put "$a1" "$a2" "${a3:-}" "${a4:-}" ;;
	fs-put-done) fs_put_done "$a1" "$a2" "${a3:-}" ;;
	fs-put-abort) fs_put_abort "$a1" "$a2" ;;
	mb-backup) mb_backup "${a1:-}" ;;
	mb-verify) mb_verify "$a1" ;;
	mb-restore) mb_restore "$a1" ;;
	sched-set) sched_set "$a1" "${a2:-}" ;;
	sched-del) sched_del "$a1" ;;
	sched-run) sched_run "$a1" ;;
	watchdog) watchdog_set "$a1" "${a2:-}" ;;
	net-root) net_root ;;
	security-info) security_info ;;
	ssh-password) ssh_password "$a1" ;;
	power-settings) power_settings ;;
	power-set) power_set "$a1" "${a2:-}" ;;
	docker-list) docker_list ;;
	docker-logs) container_ok "$a1"; printf '{"ok":true,"text":%s}\n' "$(js "$(docker logs --tail 200 --timestamps -- "$a1" 2>&1)")" ;;
	docker-unused)
		command -v docker >/dev/null || die "no docker"
		printf '{"ok":true,"images":'; docker_unused | jarr; printf ',"compose":'
		docker ps -a --format '{{.Names}}' 2>/dev/null | while read -r n; do compose_of "$n" >/dev/null 2>&1 && echo "$n ok" || { [ $? = 2 ] && echo "$n notroot" || echo "$n none"; }; done | jarr; printf '}\n' ;;
	docker-prune) command -v docker >/dev/null || die "no docker"; echo "== docker image prune -a -f"; docker image prune -a -f 2>&1; echo "== done" ;;
	docker-update) container_ok "$a1"; docker_update "$a1" ;;
	docker-restart) container_ok "$a1"; out=$(docker restart -- "$a1" 2>&1) && reply true "restarted $a1" || reply false "$out" ;;
	*) die "unknown command" ;;
esac
