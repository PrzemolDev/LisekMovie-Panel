#!/usr/bin/env bash
# Installs LisekMovie Panel on a Linux server (Ubuntu, Debian and relatives with systemd) as a service that starts
# by itself, reachable only at the server's WireGuard address. Guide in Polish: docs/PANEL-NA-SERWERZE.md
#
#   sudo bash panel-install.sh --check      looks around and changes nothing
#   sudo bash panel-install.sh              installs, or repairs what is there (data and settings stay)
#   sudo bash panel-install.sh --remove     takes the panel off this machine, with its data
#
# Options: --port 3131, --address 10.8.0.1 (default: the machine's own WireGuard address)
#
# Everything lives in /opt/lisekmovie-panel and belongs to its own user without administrator rights. Node.js is
# the panel's private copy there, so the one the LisekMovie server uses is never touched.
set -euo pipefail

BASE=/opt/lisekmovie-panel
APP=$BASE/app
NODE=$BASE/node
PANEL_HOME=$BASE/home
RUN_AS=lisekpanel
UNIT=lisekmovie-panel.service
UNIT_FILE=/etc/systemd/system/$UNIT
REPO=${PANEL_REPO:-https://github.com/PrzemolDev/LisekMovie-Panel.git}
BRANCH=${PANEL_BRANCH:-main}
NODE_DIST=https://nodejs.org/dist/latest-v24.x

say() { printf '\n▶ %s\n' "$*"; }
ok() { printf '  ✔ %s\n' "$*"; }
note() { printf '  • %s\n' "$*"; }
stop() { printf '\n✖ %s\n' "$*" >&2; exit 1; }

# Everything is inside main(), so a file that was downloaded only in part runs nothing.
main() {
	local mode=install port='' addr=''
	while [ $# -gt 0 ]; do
		case "$1" in
			--check) mode=check ;;
			--remove) mode=remove ;;
			--port) port=${2:-}; shift ;;
			--address) addr=${2:-}; shift ;;
			*) stop "Nie znam opcji: $1" ;;
		esac
		shift || stop 'Po --port i --address wpisz wartość.'
	done
	[ "$(id -u)" = 0 ] || stop 'Uruchom to przez sudo: sudo bash panel-install.sh'
	[ -d /run/systemd/system ] || stop 'Ta maszyna nie używa systemd, więc instalator tu nie zadziała.'
	umask 022
	cd /

	if [ "$mode" = remove ]; then remove_panel; return; fi

	# A repair keeps the port and address chosen before.
	[ -n "$port" ] || port=$(from_env PORT)
	[ -n "$port" ] || port=3131
	[[ $port =~ ^[0-9]{4,5}$ ]] && [ "$port" -ge 1024 ] && [ "$port" -le 65535 ] || stop "Zły port: $port. Wybierz liczbę od 1024 do 65535."
	[ -n "$addr" ] || addr=$(from_env PANEL_HOST)
	[ -n "$addr" ] || addr=$(wireguard_address)
	[[ $addr =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || stop "Zły adres: $addr"
	is_private "$addr" || stop "Adres $addr jest publiczny. Panel ma być widoczny tylko przez WireGuard, więc podaj adres z WireGuarda."

	check_machine "$port" "$addr"
	if [ "$mode" = check ]; then
		printf '\n✔ Można instalować. Panel będzie pod adresem http://%s:%s\nNic nie zostało zmienione.\n' "$addr" "$port"
		return
	fi
	install_panel "$port" "$addr"
}

# A value from the installed panel's .env, or nothing.
from_env() {
	[ -f "$APP/.env" ] || return 0
	sed -n "s/^$1=//p" "$APP/.env" | tail -n 1 | tr -d "\r\"' "
}

is_private() { [[ $1 =~ ^10\. || $1 =~ ^192\.168\. || $1 =~ ^172\.(1[6-9]|2[0-9]|3[01])\. || $1 =~ ^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\. ]]; }

wireguard_address() {
	local all
	all=$(grep -ls '^DEVTYPE=wireguard' /sys/class/net/*/uevent | cut -d/ -f5 | while read -r i; do ip -4 -o addr show dev "$i"; done | awk '{ sub(/\/.*/, "", $4); print $4 }' || true)
	[ -n "$all" ] || stop 'Na tej maszynie nie widzę WireGuarda. Podaj adres, pod którym się z nią łączysz, np.: sudo bash panel-install.sh --address 10.8.0.1'
	[ "$(wc -l <<<"$all")" = 1 ] || stop "Maszyna ma kilka adresów WireGuard: $(tr '\n' ' ' <<<"$all"). Wybierz jeden: sudo bash panel-install.sh --address ADRES"
	echo "$all"
}

interface_of() { ip -4 -o addr show | awk -v a="$1" '{ split($4, x, "/"); if (x[1] == a) { print $2; exit } }'; }

ufw_on() { command -v ufw >/dev/null && [[ $(LC_ALL=C ufw status 2>/dev/null) == *'Status: active'* ]]; }

check_machine() {
	local port=$1 addr=$2 iface free who
	say 'Sprawdzam maszynę…'
	case "$(uname -m)" in x86_64 | aarch64) ;; *) stop "Procesor $(uname -m) nie jest obsługiwany (potrzebny 64-bitowy Intel/AMD albo ARM)." ;; esac
	command -v apt-get >/dev/null || stop 'Instalator zna tylko systemy z apt (Ubuntu, Xubuntu, Debian).'
	# shellcheck source=/dev/null
	ok "$(. /etc/os-release && echo "$PRETTY_NAME"), $(uname -m)"

	iface=$(interface_of "$addr")
	[ -n "$iface" ] || stop "Ta maszyna nie ma adresu $addr. Jej adresy: $(ip -4 -o addr show | awk '{ print $4 }' | tr '\n' ' ')"
	ok "Adres $addr (sieć $iface)"

	# The panel itself may be running already: that is a repair, not a conflict.
	who=$(ss -Hltnp "sport = :$port" 2>/dev/null | head -n 1)
	if [ -n "$who" ] && ! systemctl is-active --quiet "$UNIT"; then stop "Port $port jest już zajęty: $who. Wybierz inny, np. --port 3132."; fi
	ok "Port $port"

	free=$(df -Pm /opt | awk 'NR == 2 { print $4 }')
	[ "$free" -ge 2000 ] || stop "Za mało miejsca na dysku: wolne ${free} MB, potrzeba 2000 MB."
	ok "Wolne miejsce: $((free / 1024)) GB"

	if ufw_on; then note "Zapora ufw jest włączona: instalator otworzy port $port tylko dla sieci $iface."
	else note 'Zapora ufw jest wyłączona. Panel i tak będzie słuchał tylko pod adresem z góry.'; fi
}

as_panel() { runuser -u "$RUN_AS" -- env HOME="$PANEL_HOME" PATH="$NODE/bin:/usr/local/bin:/usr/bin:/bin" GIT_TERMINAL_PROMPT=0 "$@"; }

# Replaces the line or adds it, as the panel's user: root should not write into a folder someone else owns.
set_env() { as_panel sh -c 'if grep -q "^$1=" "$3"; then sed -i "s|^$1=.*|$1=$2|" "$3"; else printf "%s=%s\n" "$1" "$2" >>"$3"; fi' sh "$1" "$2" "$APP/.env"; }

install_node() {
	local arch file sum tmp
	arch=x64
	[ "$(uname -m)" = x86_64 ] || arch=arm64
	tmp=$(mktemp -d)
	# shellcheck disable=SC2064
	trap "rm -rf '$tmp'" EXIT
	curl -fsS --retry 3 -o "$tmp/sums" "$NODE_DIST/SHASUMS256.txt" || stop 'Nie udało się połączyć z nodejs.org. Sprawdź internet na maszynie.'
	read -r sum file < <(grep -E " node-v24\.[0-9.]+-linux-$arch\.tar\.gz\$" "$tmp/sums") || stop 'Nie znalazłem Node.js dla tej maszyny.'
	if [ "$(cat "$NODE/.version" 2>/dev/null)" = "$file" ]; then ok "Node.js: ${file%.tar.gz}"; return; fi
	curl -fsS --retry 3 -o "$tmp/$file" "$NODE_DIST/$file"
	(cd "$tmp" && echo "$sum  $file" | sha256sum -c --quiet) || stop 'Pobrany Node.js jest uszkodzony. Uruchom instalator jeszcze raz.'
	mkdir "$tmp/node"
	tar -xzf "$tmp/$file" -C "$tmp/node" --strip-components=1 --no-same-owner
	echo "$file" >"$tmp/node/.version"
	chmod 755 "$tmp/node"
	rm -rf "$NODE"
	mv "$tmp/node" "$NODE"
	ok "Node.js: ${file%.tar.gz}"
}

write_unit() {
	local addr=$1
	cat >"$UNIT_FILE" <<UNITEND
# Written by deploy/linux/install.sh of LisekMovie Panel; running it again replaces this file.
[Unit]
Description=LisekMovie Panel
After=network-online.target wg-quick.target
Wants=network-online.target
StartLimitIntervalSec=1h
StartLimitBurst=20

[Service]
User=$RUN_AS
WorkingDirectory=$APP
Environment=HOME=$PANEL_HOME
Environment=PATH=$NODE/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
Environment=PANEL_NO_BROWSER=1
# After a restart of the machine WireGuard may get its address a moment later.
ExecStartPre=/bin/sh -c 'for i in \$\$(seq 60); do ip -4 -o addr | grep -qF " $addr/" && exit 0; sleep 1; done; exit 1'
ExecStart=$NODE/bin/node scripts/panel.mjs
Restart=always
RestartSec=20
TimeoutStartSec=90
TimeoutStopSec=20
KillMode=mixed

# Films come first: the panel gives way when the machine is busy or short of memory.
Nice=10
CPUWeight=20
IOWeight=20
OOMScoreAdjust=500

# The panel may write only to its own folder and can never become root.
NoNewPrivileges=yes
ProtectSystem=strict
ReadWritePaths=$BASE
ProtectHome=yes
PrivateTmp=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
UMask=0077

[Install]
WantedBy=multi-user.target
UNITEND
}

install_panel() {
	local port=$1 addr=$2 iface missing=() p old_port code i
	iface=$(interface_of "$addr")
	old_port=$(from_env PORT)

	say 'Instaluję potrzebne programy…'
	for p in git:git curl:curl ssh:openssh-client; do command -v "${p%%:*}" >/dev/null || missing+=("${p#*:}"); done
	[ -e /etc/ssl/certs/ca-certificates.crt ] || missing+=(ca-certificates)
	if [ ${#missing[@]} -gt 0 ]; then
		apt-get update -qq
		DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends "${missing[@]}" >/dev/null
		ok "Doinstalowane: ${missing[*]}"
	else ok 'Wszystko już jest'; fi

	id "$RUN_AS" >/dev/null 2>&1 || useradd --system --user-group --home-dir "$PANEL_HOME" --no-create-home --shell /usr/sbin/nologin "$RUN_AS"
	# The folder itself belongs to root, so the panel cannot swap its own Node.js.
	install -d -o root -g "$RUN_AS" -m 750 "$BASE"
	install -d -o "$RUN_AS" -g "$RUN_AS" -m 700 "$PANEL_HOME"
	systemctl stop "$UNIT" 2>/dev/null || true
	install_node

	say 'Pobieram panel…'
	if [ ! -d "$APP/.git" ]; then
		[ ! -e "$APP" ] || [ -z "$(ls -A "$APP")" ] || stop "Folder $APP istnieje, ale nie ma w nim panelu z Gita. Zmień jego nazwę i spróbuj jeszcze raz."
		install -d -o "$RUN_AS" -g "$RUN_AS" -m 700 "$APP"
		as_panel git clone --quiet --branch "$BRANCH" "$REPO" "$APP" || stop 'Nie udało się pobrać panelu z GitHuba.'
	fi
	ok "$APP"
	[ -f "$APP/.env" ] || as_panel install -m 600 "$APP/.env.example" "$APP/.env"
	set_env PORT "$port"
	set_env PANEL_HOST "$addr"

	write_unit "$addr"
	systemctl daemon-reload
	if ufw_on; then
		if [ -n "$old_port" ] && [ "$old_port" != "$port" ]; then close_ufw; fi
		ufw allow in on "$iface" to "$addr" port "$port" proto tcp comment 'LisekMovie Panel' >/dev/null
		ok "Zapora: port $port otwarty tylko dla sieci $iface"
	fi

	say 'Uruchamiam panel. Za pierwszym razem się buduje, to trwa kilka minut…'
	systemctl reset-failed "$UNIT" 2>/dev/null || true
	systemctl enable --quiet "$UNIT"
	systemctl restart "$UNIT"
	for ((i = 0; i < 300; i++)); do
		if curl -fsSL --noproxy '*' --max-time 5 -o /dev/null "http://$addr:$port/login" 2>/dev/null; then break; fi
		if [ "$i" -ge 10 ] && ! systemctl is-active --quiet "$UNIT" && [ "$(systemctl show -p SubState --value "$UNIT")" != start-pre ]; then i=300; break; fi
		sleep 2
	done
	if [ "$i" -ge 300 ]; then
		journalctl -u "$UNIT" -n 40 --no-pager -o cat || true
		stop 'Panel się nie uruchomił. Skopiuj tekst powyżej i pokaż go w czacie z Claude.'
	fi

	printf '\n✔ PANEL DZIAŁA: http://%s:%s\n' "$addr" "$port"
	code=$(sed -n 's/^Kod pierwszego uruchomienia panelu: //p' "$APP/data/KOD-PIERWSZEGO-URUCHOMIENIA.txt" 2>/dev/null || true)
	if [ -n "$code" ]; then
		printf '\n  Kod pierwszego uruchomienia: %s\n\nOtwórz ten adres na laptopie z włączonym WireGuardem.\nMasz plik .lmpanel? Wybierz „Mam plik z panelu na innym komputerze”.\n' "$code"
	fi
}

# The rules this program added, by their comment. From the last one, because the numbers move up.
close_ufw() {
	local n
	for n in $(LC_ALL=C ufw status numbered | sed -n 's/^\[ *\([0-9]*\)\].*# LisekMovie Panel$/\1/p' | sort -rn); do ufw --force delete "$n" >/dev/null; done
}

remove_panel() {
	local a
	printf 'To usunie panel z tej maszyny razem z kontami, ustawieniami i historią panelu.\nSerwer LisekMovie i filmy zostają bez zmian.\nWpisz „usun”, żeby potwierdzić: '
	read -r a || a=''
	[ "$a" = usun ] || stop 'Przerwane, nic nie zostało usunięte.'
	systemctl disable --now --quiet "$UNIT" 2>/dev/null || true
	rm -f "$UNIT_FILE"
	systemctl daemon-reload
	if ufw_on; then close_ufw; fi
	rm -rf "$BASE"
	if id "$RUN_AS" >/dev/null 2>&1; then userdel "$RUN_AS"; fi
	printf '\n✔ Panel usunięty z tej maszyny.\n'
}

main "$@"
