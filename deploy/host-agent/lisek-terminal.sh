#!/usr/bin/env bash
# LisekMovie Panel terminal (Etap 4, optional, off until `npm run host-setup -- --terminal`).
#
# A separate SSH key of the panel (data/host_term_key) may run only this script
# (authorized_keys "command=...,restrict,pty"). It opens a login shell as this user, never as root,
# with a time limit. sudo inside it asks for this user's password as usual: the panel has no extra rights.
# The panel asks for "term COLS ROWS" in SSH_ORIGINAL_COMMAND. Anything else is refused.
# `npm run host-setup -- --terminal-off` removes the key and this script.
set -u

DIR="$HOME/.lisek-panel"
# longest session in minutes, whatever the panel asks (override in ~/.lisek-panel/terminal.conf)
MAX_MINUTES=60
# shellcheck disable=SC1091
[ -f "$DIR/terminal.conf" ] && . "$DIR/terminal.conf"
[[ "$MAX_MINUTES" =~ ^[0-9]{1,4}$ ]] && [ "$MAX_MINUTES" -ge 1 ] || MAX_MINUTES=60

read -r verb cols rows rest <<<"${SSH_ORIGINAL_COMMAND:-}"
if [ "${verb:-}" = version ] && [ -z "${cols:-}" ]; then echo '{"ok":true,"terminal":1}'; exit 0; fi
if [ "${verb:-}" != term ] || [ -n "${rest:-}" ] || ! [[ "${cols:-}" =~ ^[0-9]{2,3}$ && "${rows:-}" =~ ^[0-9]{1,3}$ ]]; then
	echo 'lisek-terminal: refused (expected "term COLS ROWS")' >&2
	exit 2
fi
if ! [ -t 0 ]; then
	echo 'lisek-terminal: no terminal (the panel must ask ssh for one)' >&2
	exit 2
fi
[ "$cols" -ge 20 ] && [ "$cols" -le 400 ] || cols=100
[ "$rows" -ge 5 ] && [ "$rows" -le 200 ] || rows=30

mkdir -p "$DIR" 2>/dev/null
# The machine keeps its own short record of terminal sessions, besides the panel's audit log.
printf '%s start from %s\n' "$(date '+%F %T')" "${SSH_CLIENT%% *}" >>"$DIR/terminal.log" 2>/dev/null
trap 'printf "%s end\n" "$(date "+%F %T")" >>"$DIR/terminal.log" 2>/dev/null' EXIT

stty cols "$cols" rows "$rows" 2>/dev/null
export TERM=xterm-256color LISEK_PANEL_TERMINAL=1
cd "$HOME" || exit 1
echo "Terminal LisekMovie Panel: $(id -un)@$(hostname), najdłużej $MAX_MINUTES min. Wszystko, co tu wpiszesz, trafia do dziennika panelu."
if command -v timeout >/dev/null 2>&1; then
	timeout --foreground -s HUP "${MAX_MINUTES}m" bash -l
else
	bash -l
fi
