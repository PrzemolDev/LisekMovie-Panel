#!/usr/bin/env bash
# LisekMovie Panel: gets the server's machine ready for the panel. Copied and started by scripts/connect.mjs, as the
# machine's ordinary user in a terminal: sudo asks for the password there and the panel never sees it.
#   prepare-machine.sh SLEEP(0|1)   1 = also turn the machine's sleep off
# Next to it: root-helper.new, root-install.sh (from host-install.mjs) and setup-smart.sh. Safe to run again.
# A step that fails does not stop the next ones; what is missing is checked at the end by connect.mjs.
set -u
DIR="$HOME/.lisek-panel"
say() { printf '\n▶ %s\n' "$*"; }
export PATH="$PATH:/usr/sbin:/sbin"

command -v sudo >/dev/null || { echo 'Na maszynie nie ma programu sudo.'; exit 21; }
say 'Teraz hasło administratora maszyny (sudo). Zwykle to samo hasło co przed chwilą. Podczas pisania nic nie widać, to normalne.'
sudo -v || exit 21
# Installing can take longer than sudo remembers the password.
while sleep 50; do sudo -nv 2>/dev/null || exit; done & keep=$!
trap 'kill $keep 2>/dev/null' EXIT

say 'Sprawdzam, których programów brakuje…'
need=()
while read -r cmd pkg; do command -v "$cmd" >/dev/null || need+=("$pkg"); done <<'LIST'
python3 python3
curl curl
ffmpeg ffmpeg
sensors lm-sensors
smartctl smartmontools
setfacl acl
pg_dump postgresql-client
lspci pciutils
LIST
if [ ${#need[@]} = 0 ]; then echo 'Wszystkie są.'
elif ! command -v apt-get >/dev/null; then echo "Ten system nie ma apt. Doinstaluj ręcznie: ${need[*]}"
else
	echo "Doinstaluję: ${need[*]}"
	apt() { sudo env DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get -y -q -o DPkg::Lock::Timeout=300 "$@" </dev/null; }
	apt update >/dev/null || echo 'Nie udało się odświeżyć listy programów (internet na maszynie?). Próbuję mimo to.'
	missing=0
	apt install --no-install-recommends --no-remove "${need[@]}" >"$DIR/packages.log" 2>&1 ||
		for p in "${need[@]}"; do apt install --no-install-recommends --no-remove "$p" >>"$DIR/packages.log" 2>&1 || { echo "  Nie udało się: $p"; missing=1; }; done
	if [ "$missing" = 0 ]; then echo 'Gotowe.'; else echo 'Nie wszystko się zainstalowało. Gdy maszyna będzie miała internet, uruchom ten program jeszcze raz.'; fi
fi

say 'Pozwalam panelowi czytać dziennik serwera…'
if getent group systemd-journal >/dev/null; then sudo usermod -aG systemd-journal "$(id -un)" && echo 'Gotowe.'; fi

say 'Instaluję pomocnika: jeden skrypt z listą dozwolonych czynności (restart, aktualizacja, kopie, sprzątanie)…'
bash "$DIR/root-install.sh" || echo 'Pomocnik się nie zainstalował.'

if ! systemd-detect-virt -q 2>/dev/null; then
	say 'Włączam odczyt stanu dysków…'
	bash "$DIR/setup-smart.sh" || echo 'Bez odczytu stanu dysków. Reszta panelu działa.'
fi

if [ "${1:-0}" = 1 ]; then
	say 'Wyłączam usypianie maszyny…'
	sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null 2>&1 && echo 'Gotowe.' || echo 'Nie udało się.'
fi
exit 0
