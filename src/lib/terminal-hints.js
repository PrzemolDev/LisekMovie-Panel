// Command hints for the terminal's command bar, the way game chats do it: while you type, a list of what
// can come next (with a short description) shows above the line, the first one appears greyed after the
// cursor, Tab puts it in and pressing Tab again moves to the next one. Arrows pick, Enter sends.
// Pure functions: the page and the tests use the same code.

/** Command templates. {unit} {container} {dir} {file} {host} {pkg}… are filled from VALUES / the machine. */
export const COMMANDS = /** @type {const} */ ([
	['systemctl status {unit}', 'stan usługi: działa czy nie, od kiedy, ostatnie linie logu'],
	['sudo systemctl restart {unit}', 'uruchom usługę ponownie'],
	['sudo systemctl stop {unit}', 'zatrzymaj usługę'],
	['sudo systemctl start {unit}', 'włącz zatrzymaną usługę'],
	['systemctl --failed', 'usługi, które się wysypały'],
	['systemctl list-timers', 'zadania o stałej porze (harmonogram)'],
	['journalctl -u {unit} -n 100 --no-pager', 'ostatnie 100 linii logu usługi'],
	['journalctl -u {unit} -f', 'log usługi na żywo (Ctrl+C kończy)'],
	['journalctl -p err -b --no-pager', 'błędy od ostatniego uruchomienia maszyny'],
	['df -h', 'wolne miejsce na dyskach'],
	['du -sh * | sort -h', 'co zajmuje miejsce w tym folderze (największe na końcu)'],
	['lsblk', 'dyski i partycje'],
	['free -h', 'pamięć RAM i swap'],
	['uptime', 'jak długo maszyna działa i jak bardzo jest zajęta'],
	['htop', 'procesy na żywo (q kończy)'],
	['top', 'procesy na żywo (q kończy)'],
	['ps aux --sort=-%cpu | head -15', 'procesy, które najbardziej obciążają procesor'],
	['sensors', 'temperatury'],
	['ls -la', 'pliki w tym folderze, także ukryte'],
	['ls -la {dir}', 'pliki w folderze'],
	['cd {dir}', 'przejdź do folderu'],
	['pwd', 'w jakim folderze jesteś'],
	['cat {file}', 'pokaż zawartość pliku'],
	['less {file}', 'przeglądaj plik (q kończy)'],
	['tail -n 100 {file}', 'koniec pliku'],
	['tail -f {file}', 'koniec pliku na żywo (Ctrl+C kończy)'],
	['nano {file}', 'edytor tekstu (Ctrl+O zapisuje, Ctrl+X kończy)'],
	['ip -br a', 'adresy sieciowe maszyny'],
	['ping -c 4 {host}', 'czy jest połączenie z adresem'],
	['ss -tlnp', 'otwarte porty'],
	['sudo ufw status verbose', 'zapora sieciowa'],
	['last -n 10', 'kto ostatnio logował się na maszynę'],
	['sudo apt update', 'odśwież listę aktualizacji'],
	['apt list --upgradable', 'co można zaktualizować'],
	['sudo apt upgrade', 'zainstaluj aktualizacje'],
	['sudo apt install {pkg}', 'zainstaluj program'],
	['docker ps', 'działające kontenery'],
	['docker logs --tail 100 -f {container}', 'log kontenera na żywo'],
	['docker compose ps', 'kontenery z pliku compose w tym folderze'],
	['bash ~/update.sh', 'aktualizacja serwera LisekMovie skryptem'],
	['systemctl list-units --type=service --state=running', 'usługi, które teraz działają'],
	['sudo systemctl enable --now {unit}', 'włącz usługę teraz i przy każdym starcie maszyny'],
	['systemctl is-active {unit}', 'jednym słowem: działa czy nie'],
	['journalctl -u {unit} --since today --no-pager', 'dzisiejszy log usługi'],
	['journalctl --disk-usage', 'ile miejsca zajmują logi systemu'],
	['sudo dmesg -T | tail -50', 'ostatnie komunikaty systemu i sprzętu (dyski, USB)'],
	['du -sh {dir}', 'ile miejsca zajmuje folder'],
	['ncdu {dir}', 'przeglądarka zajętego miejsca (q kończy)'],
	['df -i', 'czy nie skończyły się numery plików (rzadkie)'],
	['head -n 20 {file}', 'początek pliku'],
	['grep -i error {file}', 'linie z błędami w pliku'],
	['wc -l {file}', 'ile linii ma plik'],
	['find ~ -iname "*.log"', 'znajdź pliki po nazwie w twoim folderze'],
	['mkdir -p {dir}', 'zrób nowy folder'],
	['cp -i {file} {dir}', 'skopiuj plik (zapyta przed nadpisaniem)'],
	['mv -i {file} {dir}', 'przenieś plik albo zmień nazwę (zapyta przed nadpisaniem)'],
	['man {cmd}', 'instrukcja polecenia (q kończy)'],
	['which {cmd}', 'czy program jest zainstalowany i gdzie'],
	['whoami', 'jako kto działasz na maszynie'],
	['w', 'kto jest teraz zalogowany'],
	['date', 'data i godzina maszyny'],
	['cat /etc/os-release', 'wersja systemu'],
	['uname -a', 'wersja jądra systemu i rodzaj procesora'],
	['lscpu', 'dokładne dane procesora'],
	['nvidia-smi', 'karta graficzna NVIDIA: zajętość i temperatura'],
	['vainfo', 'czy działa sprzętowe przetwarzanie filmów (Intel, AMD)'],
	['ip route', 'przez co maszyna łączy się z internetem'],
	['curl -I http://localhost:8096', 'czy serwer LisekMovie odpowiada na tej maszynie'],
	['wget {url}', 'pobierz plik z internetu'],
	['sudo ufw allow {port}', 'otwórz port w zaporze'],
	['apt search {pkg}', 'szukaj programu'],
	['sudo apt autoremove', 'usuń niepotrzebne resztki po aktualizacjach'],
	['docker ps -a', 'wszystkie kontenery, także zatrzymane'],
	['docker restart {container}', 'uruchom kontener ponownie'],
	['docker stop {container}', 'zatrzymaj kontener'],
	['docker start {container}', 'włącz zatrzymany kontener'],
	['docker stats --no-stream', 'zużycie procesora i pamięci przez kontenery'],
	['docker compose up -d', 'włącz kontenery z pliku compose w tym folderze'],
	['docker compose pull', 'pobierz nowsze wersje kontenerów'],
	['sudo shutdown -h now', 'wyłącz maszynę (włączysz ją tylko przyciskiem albo przez sieć)'],
	['sudo shutdown -c', 'odwołaj zaplanowane wyłączenie'],
	['fg', 'wróć do programu wstrzymanego przez Ctrl+Z'],
	['timedatectl', 'czas i strefa czasowa'],
	['hostnamectl', 'nazwa i system maszyny'],
	['sudo reboot', 'uruchom maszynę ponownie (terminal się rozłączy)'],
	['clear', 'wyczyść ekran'],
	['history', 'ostatnio wpisane polecenia'],
	['exit', 'zamknij terminal']
]);

/** Values for placeholders that do not come from the machine. */
export const VALUES = {
	unit: ['lisekmovie-server', 'postgresql', 'ssh', 'docker', 'cron'],
	container: [],
	dir: ['~', '/opt/lisekmovie', '/var/log', '/var/backups/lisekmovie', '~/.lisek-panel', '/srv'],
	file: ['~/update.sh', '/opt/lisekmovie/install.conf', '/var/log/syslog', '~/.lisek-panel/update.log'],
	host: ['1.1.1.1', 'github.com'],
	pkg: ['htop', 'lm-sensors', 'ncdu'],
	cmd: ['systemctl', 'journalctl', 'ls', 'df', 'docker'],
	url: ['https://'],
	port: ['8096/tcp', '22/tcp']
};

/** Names shown for a placeholder in the grey hint. */
export const PLACEHOLDER = { unit: '<usługa>', container: '<kontener>', dir: '<folder>', file: '<plik>', host: '<adres>', pkg: '<program>', cmd: '<polecenie>', url: '<adres strony>', port: '<port>' };

/** Words of a line; quotes keep spaces. @param {string} s */
export function words(s) {
	return s.match(/"[^"]*"?|'[^']*'?|\S+/g) ?? [];
}

/**
 * Hints for what comes next.
 * @param {string} line what is typed so far
 * @param {{ values?: Partial<Record<keyof typeof VALUES, string[]>>, history?: string[] }} [o]
 * @returns {{ word: string, desc: string, rest: string, history?: boolean }[]}
 *   word: what Tab puts in place of the word being typed; rest: the grey hint after it
 */
export function hints(line, o = {}) {
	if (line.length > 500) return [];
	const vals = { ...VALUES, ...(o.values ?? {}) };
	const done = words(line);
	const typing = /\s$/.test(line) || !line ? '' : (done.pop() ?? '');
	/** @type {Map<string, { word: string, desc: string, rest: string, history?: boolean }>} */
	const out = new Map();
	for (const [tpl, desc] of COMMANDS) {
		for (const t of [tpl, tpl.startsWith('sudo ') ? null : 'sudo ' + tpl]) {
			if (!t || (t !== tpl && done[0] !== 'sudo')) continue;
			const tw = t.split(' ');
			if (tw.length <= done.length) continue;
			if (!done.every((w, i) => same(tw[i], w))) continue;
			const next = tw[done.length];
			const ph = /^\{(\w+)\}$/.exec(next)?.[1];
			const cands = ph ? (/** @type {Record<string, string[]>} */ (vals)[ph] ?? []) : [next];
			const restWords = tw.slice(done.length + 1).map((w) => w.replace(/^\{(\w+)\}$/, (_, k) => /** @type {Record<string, string>} */ (PLACEHOLDER)[k] ?? w));
			for (const c of cands) {
				if (!c.toLowerCase().startsWith(typing.toLowerCase()) || c === typing && !restWords.length) continue;
				const key = c;
				const prev = out.get(key);
				const rest = restWords.join(' ');
				// One row per word; the shortest command it starts describes it.
				if (!prev || rest.length < prev.rest.length) out.set(key, { word: c, desc: ph ? `${PLACEHOLDER[/** @type {keyof typeof PLACEHOLDER} */ (ph)] ?? ph}: ${desc}` : restWords.length ? (prev && prev.rest.length <= rest.length ? prev.desc : desc) : desc, rest });
			}
		}
	}
	const list = [...out.values()].slice(0, 30);
	// Whole lines from this person's history that start with what is typed come first.
	/** @type {{ full: string }[]} */
	const hist = [];
	if (line.trim()) {
		for (const h of o.history ?? []) {
			if (h.length > line.length && h.startsWith(line) && !hist.some((x) => x.full === h)) hist.push({ full: h });
			if (hist.length >= 3) break;
		}
	}
	return [
		...hist.map((h) => ({ word: typing + h.full.slice(line.length), desc: 'wpisane wcześniej', rest: '', history: true })),
		...list
	];
}

/** A template word matches a typed word: same word, or any value for a placeholder. @param {string} t @param {string} w */
function same(t, w) {
	return /^\{\w+\}$/.test(t) ? w.length > 0 : t === w;
}

/** The line after taking a hint: the word being typed is replaced, a space follows when more can come. @param {string} line @param {{ word: string, rest: string, history?: boolean }} h */
export function accept(line, h) {
	const cut = /\s$/.test(line) || !line ? line : line.replace(/\S+$/, '');
	if (h.history) return line + h.word.slice(line.length - cut.length);
	return cut + h.word + (h.rest ? ' ' : '');
}
