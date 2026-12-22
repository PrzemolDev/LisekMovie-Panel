// Terminal for people who never used one: a list of things to do in plain words, what a command does, what is
// happening on the screen right now, what an error means, and which commands deserve a second question.
// Pure functions and data: the page and the tests use the same code. Texts are Polish keys for tr().
import { matches } from './search.js';
import { COMMANDS, words } from './terminal-hints.js';

/** What a command does to the machine. read: only looks; change: changes something; stop: interrupts watching or work. */
export const RISK = {
	read: { level: 'ok', text: 'tylko sprawdza' },
	change: { level: 'warn', text: 'coś zmienia' },
	stop: { level: 'bad', text: 'przerywa oglądanie' }
};

/**
 * Things to do. [title, command, risk, what you will see or what happens]. A {gap} is asked for before running.
 * Only commands that end by themselves or say how to end them; nothing here deletes files.
 * @type {{ id: string, icon: string, title: string, items: [string, string, keyof typeof RISK, string][] }[]}
 */
export const TASKS = [
	{ id: 'check', icon: 'activity', title: 'Czy wszystko działa', items: [
		['Czy serwer LisekMovie działa?', 'systemctl status {unit} --no-pager', 'read', 'Zielone „active (running)” znaczy, że działa. „failed” albo „inactive” znaczy, że nie.'],
		['Jak długo maszyna jest włączona i czy się męczy?', 'uptime', 'read', 'Po „up” jest czas od włączenia. Trzy liczby na końcu to obciążenie: im mniejsze, tym lepiej.'],
		['Czy coś się zepsuło?', 'systemctl --failed --no-pager', 'read', '„0 loaded units” znaczy, że nic się nie zepsuło.'],
		['Ile jest wolnej pamięci?', 'free -h', 'read', 'Patrz na kolumnę „available” w wierszu „Mem”. Tyle pamięci jest do wzięcia.'],
		['Jakie są temperatury?', 'sensors', 'read', 'Do około 80°C pod obciążeniem to norma.'],
		['Co najbardziej obciąża procesor?', 'ps aux --sort=-%cpu | head -15', 'read', 'Programy od najbardziej zajętego. Kolumna %CPU to zużycie procesora.'],
		['Co zajmuje najwięcej pamięci?', 'ps aux --sort=-%mem | head -15', 'read', 'Programy od największego. Kolumna %MEM to zużycie pamięci.']
	] },
	{ id: 'server', icon: 'server', title: 'Serwer LisekMovie', items: [
		['Pokaż ostatnie zapiski serwera', 'journalctl -u {unit} -n 100 --no-pager', 'read', 'Najnowsze są na dole. Szukaj słów „error” i „failed”.'],
		['Patrz na zapiski na żywo', 'journalctl -u {unit} -f', 'read', 'Nowe linie pojawiają się same. Zakończ przyciskiem „Przerwij”.'],
		['Uruchom serwer ponownie', 'sudo systemctl restart {unit}', 'stop', 'Oglądanie przerwie się na kilkanaście sekund. Terminal zapyta o hasło do maszyny.'],
		['Włącz zatrzymany serwer', 'sudo systemctl start {unit}', 'change', 'Gdy serwer już działa, nic się nie stanie. Terminal zapyta o hasło do maszyny.'],
		['Zatrzymaj serwer', 'sudo systemctl stop {unit}', 'stop', 'Nikt nic nie obejrzy, dopóki nie włączysz serwera z powrotem.']
	] },
	{ id: 'disk', icon: 'disk', title: 'Dysk i pliki', items: [
		['Ile jest wolnego miejsca?', 'df -h', 'read', 'Kolumna „Use%” to zajęta część dysku, „Avail” to wolne miejsce. Główny dysk ma na końcu „/”.'],
		['Jakie są dyski?', 'lsblk', 'read', 'Lista dysków i ich części z rozmiarami.'],
		['Jakie pliki są w folderze?', 'ls -lah {dir}', 'read', 'Lista plików z rozmiarami i datami. Linie zaczynające się od „d” to foldery.'],
		['Co zajmuje miejsce w folderze?', 'du -sh {dir}/* 2>/dev/null | sort -h', 'read', 'Największe rzeczy są na dole. Przy dużym folderze trwa to kilka minut.'],
		['Przejdź do folderu', 'cd {dir}', 'read', 'Następne polecenia będą dotyczyć tego folderu. „~” to twój folder domowy.'],
		['W którym folderze jestem?', 'pwd', 'read', 'Pokaże pełną nazwę folderu.'],
		['Pokaż koniec pliku', 'tail -n 100 {file}', 'read', 'Ostatnie 100 linii pliku.'],
		['Znajdź plik po nazwie', 'find ~ -iname {find} 2>/dev/null', 'read', 'Szuka w twoim folderze domowym. Gwiazdka zastępuje dowolne znaki, np. *.log'],
		['Zrób nowy folder', 'mkdir -p {newdir}', 'change', 'Powstanie pusty folder. Gdy już jest, nic się nie stanie.']
	] },
	{ id: 'net', icon: 'network', title: 'Internet i sieć', items: [
		['Czy maszyna ma internet?', 'ping -c 4 {host}', 'read', '„0% packet loss” znaczy, że połączenie działa.'],
		['Jaki adres ma maszyna?', 'ip -br a', 'read', 'Adres w domowej sieci zaczyna się zwykle od 192.168 albo 10.'],
		['Kto ostatnio logował się na maszynę?', 'last -n 10', 'read', 'Nazwa, skąd i kiedy.'],
		['Jakie drzwi są otwarte w sieci? (porty)', 'ss -tln', 'read', 'Liczba po dwukropku w „Local Address” to port. LisekMovie zwykle używa 8096.']
	] },
	{ id: 'updates', icon: 'download', title: 'Aktualizacje i programy', items: [
		['Sprawdź, czy są aktualizacje systemu', 'sudo apt update', 'read', 'Tylko odświeża listę, niczego nie instaluje. Terminal zapyta o hasło do maszyny.'],
		['Pokaż, co można zaktualizować', 'apt list --upgradable', 'read', 'Pusta lista znaczy, że wszystko jest aktualne.'],
		['Zainstaluj aktualizacje systemu', 'sudo apt upgrade', 'change', 'Zapyta jeszcze raz przed instalacją. Trwa od minuty do kilkunastu minut, nie zamykaj terminala.'],
		['Zainstaluj program', 'sudo apt install {pkg}', 'change', 'Zapyta jeszcze raz przed instalacją.'],
		['Jaki system jest na maszynie?', 'hostnamectl', 'read', 'Nazwa maszyny i wersja systemu.']
	] },
	{ id: 'docker', icon: 'box', title: 'Kontenery (Docker)', items: [
		['Jakie kontenery działają?', 'docker ps', 'read', 'Jeden wiersz to jeden kontener. „Up” znaczy, że działa.'],
		['Pokaż zapiski kontenera', 'docker logs --tail 100 {container}', 'read', 'Ostatnie 100 linii.'],
		['Uruchom kontener ponownie', 'docker restart {container}', 'change', 'Program z tego kontenera przestanie działać na kilka sekund.'],
		['Ile zużywają kontenery?', 'docker stats --no-stream', 'read', 'Procesor i pamięć każdego kontenera.']
	] },
	{ id: 'machine', icon: 'power', title: 'Cała maszyna', items: [
		['Która jest godzina na maszynie?', 'timedatectl', 'read', '„synchronized: yes” znaczy, że zegar ustawia się sam.'],
		['Uruchom maszynę ponownie', 'sudo reboot', 'stop', 'Wszystko wyłączy się na kilka minut, terminal też. Niezapisana praca na maszynie przepadnie.']
	] }
];

/** Tasks that fit the words a person typed ("wolne miejsce"), best group order kept. @param {string} q @param {(s: string) => string} [tr] */
export function findTasks(q, tr = (s) => s) {
	if (q.trim().length < 3) return [];
	return TASKS.flatMap((g) => g.items).filter(([title, cmd, , note]) => matches(`${title} ${tr(title)} ${cmd} ${note} ${tr(note)}`, q));
}

/** Gaps a task asks for: label and example. unit, dir, file, host, pkg, container come with ready values. */
export const GAPS = {
	unit: ['Usługa', 'lisekmovie-server'],
	container: ['Kontener', 'jellyseerr'],
	dir: ['Folder', '/var/log'],
	newdir: ['Nowy folder', '~/notatki'],
	file: ['Plik', '/var/log/syslog'],
	find: ['Nazwa pliku', '*.log'],
	host: ['Adres', 'github.com'],
	pkg: ['Program', 'htop']
};

/** Names of the gaps in a command. @param {string} tpl @returns {(keyof typeof GAPS)[]} */
export const gaps = (tpl) => /** @type {any} */ ([...tpl.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));

/**
 * A value as one safe word for the shell: a plain name stays, anything else goes in quotes, so a space or
 * a semicolon can never start another command. "~" at the start still means the home folder.
 * @param {string} v
 */
export function shellWord(v) {
	const s = v.replace(/[\x00-\x1f\x7f]/g, '').trim();
	const home = /^~(?=\/|$)/.test(s) ? '~' : '';
	const rest = s.slice(home.length);
	return home + (/^[\w@%+=:,./-]*$/.test(rest) ? rest : home ? '/' + quote(rest.slice(1)) : quote(rest));
}
const quote = (/** @type {string} */ s) => `'${s.replaceAll("'", `'\\''`)}'`;

/** The command with its gaps filled, or null when one is empty or looks like an option. @param {string} tpl @param {Record<string, string>} vals */
export function fill(tpl, vals) {
	let ok = true;
	const cmd = tpl.replace(/\{(\w+)\}/g, (_, k) => {
		const w = shellWord(vals[k] ?? '');
		if (!w || w.startsWith('-')) ok = false;
		return w;
	});
	return ok ? cmd : null;
}

/** Commands that can destroy data or lock you out: asked about once more, with the reason. @type {[RegExp, string][]} */
const DANGER = [
	[/(^|[|;&("']\s*|\b(sudo|xargs|exec)\s+)(rm|shred|truncate)\b/, 'Usuwa pliki od razu i na zawsze. Nie trafiają do kosza i nie da się ich odzyskać.'],
	[/\bfind\b.*\s-(delete|exec\s+rm)\b/, 'Usuwa znalezione pliki od razu i na zawsze.'],
	[/\b(mkfs(\.\w+)?|wipefs|fdisk|parted|sgdisk)\b/, 'Zmienia albo kasuje cały dysk. Jeden zły znak i znikają wszystkie dane.'],
	[/\bdd\b.*\bof=/, 'Nadpisuje wskazany dysk albo plik. Danych nie da się odzyskać.'],
	[/>\s*\/dev\/(sd|nvme|hd|vd|mmcblk)/, 'Nadpisuje cały dysk. Danych nie da się odzyskać.'],
	[/\b(chmod|chown)\b.*\s(-\w*R\w*|--recursive)\b/, 'Zmienia prawa do wielu plików naraz. Serwer może stracić dostęp do filmów albo przestać działać.'],
	[/\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba|z|da)?sh\b/, 'Pobiera program z internetu i od razu go uruchamia. Zrób to tylko, gdy ufasz tej stronie.'],
	[/\b(DROP|TRUNCATE)\s+(DATABASE|TABLE|SCHEMA)\b|\bdropdb\b|\bDELETE\s+FROM\b/i, 'Usuwa dane z bazy. Najpierw zrób kopię bazy w zakładce Serwer.'],
	[/\bdocker\b.*\b(system|volume|image)\s+(prune|rm)\b|\bdocker\s+compose\s+down\b.*(-v|--volumes)\b/, 'Usuwa dane Dockera. Mogą zniknąć ustawienia programów w kontenerach.'],
	[/\bapt(-get)?\b.*\b(remove|purge|autoremove)\b/, 'Odinstalowuje programy. Sprawdź listę, zanim odpowiesz „tak”.'],
	[/\b(ufw|iptables|nft)\b.*\b(enable|deny|reset|flush|-F)\b/, 'Zmienia zaporę. Można sobie odciąć dostęp do maszyny.'],
	[/\bsystemctl\b.*\b(stop|disable|mask)\s+(ssh|sshd)\b/, 'Wyłącza ssh. Panel i ty stracicie dostęp do maszyny z daleka.'],
	[/\b(kill|pkill|killall)\b/, 'Zamyka program siłą. Niezapisane dane tego programu przepadną.'],
	[/:\(\)\s*\{/, 'To polecenie zawiesza maszynę.']
];
/** Commands that stop the machine or its services. @type {[RegExp, string][]} */
const STOPS = [
	[/\b(reboot|poweroff|halt)\b|\bshutdown\b(?!\s+-c)|\bsystemctl\s+(suspend|hibernate)\b/, 'Wyłącza albo uruchamia ponownie całą maszynę. Oglądanie i ten terminal się przerwą.'],
	[/\bsystemctl\b.*\b(stop|restart|disable|mask)\b/, 'Zatrzymuje usługę. Gdy to serwer LisekMovie, oglądanie się przerwie.']
];

/** Text inside quotes is data, not a command: `echo "rm -rf"` is harmless. SQL and sh -c are looked at with it. @param {string} line */
const bare = (line) => (/\b(psql|(ba|da|z)?sh\s+-\w*c|eval|ssh)\b/.test(line) ? line : line.replace(/"[^"]*"|'[^']*'/g, '""'));

/**
 * Should the panel ask before sending this line? @param {string} line @returns {{ level: 'bad'|'warn', why: string } | null}
 */
export function danger(line) {
	const l = bare(line);
	// "man rm", "grep kill log": the word is only mentioned.
	if (/^\s*(man|help|which|type|echo|grep|apropos|history)\b[^|;&]*$/.test(l)) return null;
	for (const [re, why] of DANGER) if (re.test(l)) return { level: 'bad', why };
	for (const [re, why] of STOPS) if (re.test(l)) return { level: 'warn', why };
	return null;
}

/** Single words, for commands the lists do not know in full. @type {Record<string, string>} */
const WORDS = {
	ls: 'pokazuje pliki w folderze', cd: 'przechodzi do folderu', cat: 'pokazuje zawartość pliku', less: 'przegląda plik (q kończy)', tail: 'pokazuje koniec pliku', head: 'pokazuje początek', nano: 'edytor tekstu', grep: 'szuka słowa w tekście', find: 'szuka plików', du: 'liczy, ile miejsca zajmują pliki', df: 'pokazuje wolne miejsce', cp: 'kopiuje pliki', mv: 'przenosi albo zmienia nazwę', rm: 'usuwa pliki na zawsze', mkdir: 'robi nowy folder', rmdir: 'usuwa pusty folder', touch: 'robi pusty plik', chmod: 'zmienia prawa do pliku', chown: 'zmienia właściciela pliku', systemctl: 'steruje usługami', journalctl: 'pokazuje zapiski systemu', apt: 'instaluje programy i aktualizacje', docker: 'steruje kontenerami', ping: 'sprawdza połączenie', curl: 'pobiera stronę albo plik', wget: 'pobiera plik', ssh: 'łączy z inną maszyną', git: 'historia i pobieranie kodu', bash: 'uruchamia skrypt', kill: 'zamyka program', ps: 'pokazuje działające programy', echo: 'wypisuje tekst', sort: 'układa linie po kolei', wc: 'liczy linie i słowa', man: 'instrukcja polecenia (q kończy)', tar: 'pakuje i rozpakowuje archiwa', sed: 'zmienia tekst', awk: 'przetwarza tekst', psql: 'baza danych PostgreSQL', sudo: 'jako administrator maszyny'
};

/**
 * What a line does, in plain words. @param {string} line
 * @returns {{ text: string, sudo: boolean, note?: string }[]} one entry for each command joined with | && || ;
 */
export function explain(line) {
	const parts = line.match(/(?:"[^"]*"?|'[^']*'?|[^"'|;&]|&(?!&))+/g) ?? [];
	return parts.map((p) => p.trim()).filter(Boolean).slice(0, 6).map((p) => {
		const sudo = /^sudo\s/.test(p);
		const w = words(p).filter((x) => !/^\d?>|^2>/.test(x));
		if (sudo) w.shift();
		const best = [...COMMANDS, ...TASKS.flatMap((g) => g.items.map(([t, tpl]) => /** @type {const} */ ([tpl, t])))]
			.map(([tpl, desc]) => ({ t: tpl.replace(/^sudo /, '').split(' '), desc }))
			.filter(({ t }) => !t.includes('|') && t.length === w.length && t.every((x, i) => /^\{\w+\}$/.test(x) || x === w[i]))[0];
		return { text: best?.desc ?? WORDS[w[0]] ?? '', sudo };
	});
}

/**
 * What the terminal is doing. @param {{ line: string, alt: boolean, screen: string }} s
 *   line: text before the cursor in its (possibly wrapped) line, alt: a full-screen program is open, screen: the visible text
 * @returns {{ id: 'ready'|'secret'|'yesno'|'nano'|'full'|'pager'|'typed'|'busy', level: string, text: string, todo: string }}
 */
export function screenState({ line, alt, screen }) {
	if (/(password|passphrase|hasło)[^\n]{0,80}:\s*$/i.test(line)) return { id: 'secret', level: 'warn', text: 'Czeka na hasło', todo: 'Wpisz niżej hasło użytkownika maszyny i naciśnij Enter. Na czarnym ekranie nic się nie pokaże, tak ma być.' };
	if (/GNU nano/.test(screen) && alt) return { id: 'nano', level: 'run', text: 'Otwarty edytor tekstu', todo: 'Kliknij czarny ekran, żeby pisać. Potem „Zapisz”, Enter i „Wyjdź”.' };
	if (/(\(END\)|--More--(\(\d+%\))?|lines \d+-\d+.*|^:)\s*$/.test(line)) return { id: 'pager', level: 'run', text: 'Przeglądasz długi tekst', todo: 'Przewijaj strzałkami. Zakończ przyciskiem „Wyjdź (q)”.' };
	if (alt) return { id: 'full', level: 'run', text: 'Otwarty program na cały ekran', todo: 'Zakończ przyciskiem „Wyjdź (q)”.' };
	if (/(\[[YyTt]\/[Nn]\]|\[[yt]\/N\]|\((yes|tak)\/(no|nie)[^)]*\)\??)\s*:?\s*$/i.test(line)) return { id: 'yesno', level: 'warn', text: 'Czeka na odpowiedź', todo: 'Przeczytaj pytanie nad kursorem i odpowiedz przyciskiem.' };
	if (/[$#]\s$/.test(line)) return { id: 'ready', level: 'ok', text: 'Gotowy na polecenie', todo: '' };
	if (/^[^\s@]+@[^\s:]+:.*?[$#] \s*\S/.test(line)) return { id: 'typed', level: 'run', text: 'Polecenie wpisane, nie uruchomione', todo: 'Enter je uruchamia, „Skasuj wpisane” je usuwa.' };
	return { id: 'busy', level: 'run', text: 'Polecenie działa', todo: 'Poczekaj na koniec albo zatrzymaj je przyciskiem „Przerwij”.' };
}

/** Errors in plain words: [pattern, what it means, what to do]. The first match wins. @type {[RegExp, string, string][]} */
const ERRORS = [
	[/Could not get lock|dpkg frontend lock|is held by process/i, 'Inny program właśnie instaluje aktualizacje.', 'Poczekaj kilka minut i spróbuj jeszcze raz. Niczego nie przerywaj.'],
	[/dpkg was interrupted/i, 'Poprzednia instalacja została przerwana.', 'Dokończ ją poleceniem: sudo dpkg --configure -a'],
	[/No space left on device|Brak miejsca na urządzeniu/i, 'Na dysku nie ma wolnego miejsca.', 'Zwolnij miejsce w zakładce Dysk: panel pokaże, co można bezpiecznie usunąć.'],
	[/is not in the sudoers file|nie występuje w pliku sudoers|may not run sudo/i, 'Ten użytkownik nie może działać jako administrator maszyny.', 'Poproś osobę, która zakładała system, o dodanie go do grupy sudo.'],
	[/Sorry, try again|incorrect password attempt|Proszę spróbować ponownie|Authentication failure/i, 'Hasło się nie zgadza.', 'Potrzebne jest hasło użytkownika maszyny, nie hasło do panelu. Sprawdź Caps Lock.'],
	[/Command '([^']+)' not found|: command not found|nie znaleziono polecenia/i, 'Maszyna nie zna tego polecenia.', 'Sprawdź, czy nie ma literówki. Jeśli jest dobrze, ten program nie jest zainstalowany.'],
	[/Unit \S+ could not be found|Unit \S+ not found/i, 'Nie ma usługi o takiej nazwie.', 'Wybierz nazwę z listy podpowiedzi.'],
	[/Unable to locate package|Nie udało się odnaleźć pakietu/i, 'Nie ma programu o takiej nazwie.', 'Sprawdź literówki, potem odśwież listę poleceniem: sudo apt update'],
	[/docker\.sock|docker daemon/i, 'Docker nie działa albo ten użytkownik nie ma do niego dostępu.', 'Spróbuj z „sudo ” na początku polecenia.'],
	[/Permission denied|Operation not permitted|Brak dostępu|are you root\?|Operacja niedozwolona/i, 'Ten użytkownik nie ma do tego prawa.', 'Jeśli wiesz, że to potrzebne, dopisz „sudo ” na początku polecenia. Terminal zapyta o hasło do maszyny.'],
	[/No such file or directory|Nie ma takiego pliku ani katalogu/i, 'Nie ma takiego pliku albo folderu.', 'Sprawdź nazwę. Wielkie i małe litery mają znaczenie.'],
	[/Temporary failure in name resolution|Name or service not known|Could not resolve/i, 'Maszyna nie może znaleźć tego adresu.', 'Sprawdź literówki, potem czy maszyna ma internet.'],
	[/Connection refused|Połączenie odrzucone/i, 'Po drugiej stronie nic nie odpowiada.', 'Program, z którym chcesz się połączyć, pewnie nie działa.'],
	[/Is a directory|jest katalogiem/i, 'To jest folder, nie plik.', 'Zawartość folderu pokaże polecenie ls.'],
	[/syntax error|unexpected EOF/i, 'Polecenie jest źle zapisane.', 'Zwykle brakuje cudzysłowu albo nawiasu. Wpisz je jeszcze raz.']
];

/** What went wrong in the output of the last command, or null. Logs that only mention errors are not a failure. @param {string} output @param {string} [cmd] @param {boolean} [waiting] still asking for the password @returns {{ what: string, todo: string } | null} */
export function explainError(output, cmd = '', waiting = false) {
	// A wrong password followed by the right one is not a failure.
	if (!waiting && !/incorrect password attempt/.test(output)) output = output.replace(/^.*(Sorry, try again|Proszę spróbować ponownie).*$/gim, '');
	if (/^\s*(sudo\s+)?(journalctl|tail|cat|less|docker\s+logs|grep|dmesg|last)\b/.test(cmd) && output.split('\n').length > 6) return null;
	for (const [re, what, todo] of ERRORS) if (re.test(output)) return { what, todo };
	return null;
}

/** Keys as buttons: [label, sequence, what it does, states it is for (empty: always)]. */
export const KEYS = /** @type {[string, string, string, string[]][]} */ ([
	['Przerwij', '\x03', 'Ctrl+C: zatrzymuje działające polecenie', []],
	['Wyjdź (q)', 'q', 'wyjście z podglądu tekstu, top i htop', ['pager', 'full']],
	['Tak', 'y\r', 'odpowiada „tak” i naciska Enter', ['yesno']],
	['Nie', 'n\r', 'odpowiada „nie” i naciska Enter', ['yesno']],
	['Zapisz', '\x0f', 'Ctrl+O: zapis w edytorze nano, potem Enter', ['nano']],
	['Wyjdź', '\x18', 'Ctrl+X: wyjście z edytora nano', ['nano']],
	['Skasuj wpisane', '\x15', 'Ctrl+U: usuwa wpisane polecenie', ['typed']],
	['Enter', '\r', 'zatwierdza', []]
]);
/** Less needed keys, shown under "Więcej klawiszy". */
export const MORE_KEYS = /** @type {[string, string, string][]} */ ([
	['Tab', '\t', 'dokańcza nazwę pliku albo polecenia na maszynie'],
	['Esc', '\x1b', 'anuluje w programach na cały ekran'],
	['↑', '\x1b[A', 'poprzednie polecenie albo wiersz wyżej'],
	['↓', '\x1b[B', 'następne polecenie albo wiersz niżej'],
	['←', '\x1b[D', 'kursor w lewo'],
	['→', '\x1b[C', 'kursor w prawo'],
	['Home', '\x01', 'Ctrl+A: początek wiersza'],
	['End', '\x05', 'Ctrl+E: koniec wiersza'],
	['PgUp', '\x1b[5~', 'strona wyżej w podglądzie tekstu'],
	['PgDn', '\x1b[6~', 'strona niżej w podglądzie tekstu'],
	['Spacja', ' ', 'następna strona w podglądzie tekstu'],
	['Ctrl+R', '\x12', 'szuka we wcześniej wpisanych poleceniach'],
	['Ctrl+U', '\x15', 'kasuje wpisany wiersz'],
	['Ctrl+W', '\x17', 'kasuje ostatnie słowo'],
	['Ctrl+Z', '\x1a', 'wstrzymuje program (polecenie fg go wznawia)'],
	['Ctrl+D', '\x04', 'zamyka terminal, gdy wiersz jest pusty'],
	['Ctrl+L', '\x0c', 'czyści ekran']
]);
