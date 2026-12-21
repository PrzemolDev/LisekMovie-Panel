#!/usr/bin/env bash
set -eu
source <(sed -n '/^unit_scope() {/,/^sc() {/ { /^sc() {/!p; }' deploy/host-agent/lisek-host-agent.sh)
PROCESS=lisek-server
pgrep() { return 1; }
systemctl() {
	local mode=system
	if [ "$1" = --user ]; then mode=user; shift; fi
	case "$1" in
		list-unit-files) if [ "$mode" = user ]; then echo "$users"; else echo "$units"; fi ;;
		is-active) [ "$mode:$3" = "$active" ] ;;
	esac
}
check() {
	SERVICE="$1"
	DETECTED_SCOPE=""
	find_service
	[ "$SERVICE" = "$2" ] && [ "$(unit_scope)" = "$3" ] || { echo "Unexpected: $SERVICE $(unit_scope)"; exit 1; }
}
users="lisek-panel-db-backup.service enabled"
units=$'lisek-smart.service static\nlisekmovie-web.service enabled'
active="system:lisek-smart.service"
check "" "" ""
units+=$'\nlisekmovie-server.service enabled'
check "" lisekmovie-server.service system
check lisek-smart.service lisekmovie-server.service system
users="lisekmovie-server.service enabled"
active="system:lisekmovie-server.service"
check "" lisekmovie-server.service system
active="user:lisekmovie-server.service"
check "" lisekmovie-server.service user
SERVICE=custom.service
find_service
[ "$SERVICE" = custom.service ]
echo "6 service detection checks passed"
