// The PC terminal for people who never used one: what to do in plain words, the command it takes, and which
// typed commands deserve a second question. Pure data and functions, shared by the page and the tests.
// Texts are Polish keys for tr().

/** @typedef {[title: string, command: string, risk: 'read'|'change'|'stop', note: string]} PcTask */

/** @type {{ id: string, title: string, icon: string, items: PcTask[] }[]} */
export const PC_TASKS = [
	{ id: 'check', title: 'Sprawdź', icon: 'activity', items: [
		['Ile jest wolnego miejsca na dyskach?', "Get-Volume | Where-Object DriveLetter | Sort-Object DriveLetter | Format-Table DriveLetter, FileSystemLabel, @{n='Wolne GB';e={[math]::Round($_.SizeRemaining/1GB)}}, @{n='Wszystkie GB';e={[math]::Round($_.Size/1GB)}} -AutoSize", 'read', 'Porównaj kolumny „Wolne GB” i „Wszystkie GB”.'],
		['Które programy zajmują najwięcej pamięci?', "Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 12 Name, Id, @{n='Pamiec MB';e={[math]::Round($_.WorkingSet64/1MB)}}", 'read', 'Największe są na górze.'],
		['Jaki to Windows i od kiedy działa?', "Get-CimInstance Win32_OperatingSystem | Format-List Caption, Version, LastBootUpTime", 'read', '„LastBootUpTime” to data ostatniego uruchomienia.'],
		['Czy dyski są zdrowe?', 'Get-PhysicalDisk | Format-Table FriendlyName, MediaType, HealthStatus -AutoSize', 'read', '„Healthy” znaczy, że dysk nie zgłasza problemów.'],
		['Pokaż ostatnie błędy Windows', "Get-WinEvent -FilterHashtable @{LogName='System','Application';Level=1,2} -MaxEvents 15 | Format-Table TimeCreated, ProviderName, Message -Wrap", 'read', 'Pojedyncze błędy są normalne. Ważne są te, które się powtarzają.']
	] },
	{ id: 'net', title: 'Sieć', icon: 'network', items: [
		['Jaki mam adres IP?', "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | Format-Table InterfaceAlias, IPAddress -AutoSize", 'read', 'Adres w domowej sieci zaczyna się zwykle od 192.168 albo 10.'],
		['Czy działa internet?', 'Test-Connection -ComputerName 1.1.1.1 -Count 4', 'read', 'Cztery odpowiedzi znaczą, że internet działa.'],
		['Czy komputer widzi serwer?', 'Test-NetConnection {host} -Port {port}', 'read', '„TcpTestSucceeded : True” znaczy, że serwer odpowiada.'],
		['Wyczyść pamięć adresów stron (DNS)', 'Clear-DnsClientCache', 'change', 'Pomaga, gdy jedna strona się nie otwiera. Nic nie usuwa z komputera.']
	] },
	{ id: 'files', title: 'Pliki', icon: 'folder', items: [
		['Co jest w folderze?', 'Get-ChildItem {dir}', 'read', 'Lista plików i folderów z datą i rozmiarem.'],
		['Które pliki w folderze są największe?', "Get-ChildItem {dir} -Recurse -File -ErrorAction SilentlyContinue | Sort-Object Length -Descending | Select-Object -First 20 @{n='MB';e={[math]::Round($_.Length/1MB)}}, FullName", 'read', 'Przy dużym folderze trwa to kilka minut. Przerwiesz przyciskiem „Przerwij”.'],
		['Otwórz folder w terminalu', 'Set-Location {dir}', 'read', 'Następne komendy będą dotyczyć tego folderu.']
	] },
	{ id: 'system', title: 'Naprawa', icon: 'wrench', items: [
		['Jakie aktualizacje programów czekają?', 'winget upgrade', 'read', 'Tylko sprawdza, niczego nie instaluje. Za pierwszym razem zapyta o zgodę na warunki sklepu.'],
		['Zaktualizuj jeden program', 'winget upgrade --id {pkg}', 'change', 'Nazwę („Id”) weź z listy powyżej. Program może się na chwilę zamknąć.'],
		['Uruchom usługę ponownie', 'Restart-Service -Name {service}', 'change', 'Większość usług wymaga terminala administratora, a ten działa z twoimi zwykłymi prawami.'],
		['Uruchom ponownie pasek zadań i pulpit', 'Stop-Process -Name explorer', 'change', 'Pomaga, gdy pasek zadań się zawiesił. Ekran mignie, a otwarte foldery się zamkną.'],
		['Uruchom komputer ponownie za minutę', 'shutdown /r /t 60', 'stop', 'Zapisz pracę. Odwołasz to komendą „shutdown /a”. Panel też się wyłączy.']
	] }
];

export const PC_GAPS = /** @type {Record<string, [label: string, example: string]>} */ ({
	host: ['Adres', '192.168.1.20'], port: ['Port', '8096'], dir: ['Folder', 'C:\\Users'], pkg: ['Id programu', 'Mozilla.Firefox'], service: ['Nazwa usługi', 'Spooler']
});
export const PC_RISK = { read: { level: 'ok', text: 'tylko sprawdza' }, change: { level: 'warn', text: 'coś zmienia' }, stop: { level: 'bad', text: 'przerywa pracę' } };

/** @param {string} tpl */
export const pcGaps = (tpl) => [...tpl.matchAll(/\{(host|port|dir|pkg|service)\}/g)].map((m) => m[1]);
/** A value as one word for PowerShell: single quotes, inside which nothing is special. @param {string} v */
export const psWord = (v) => `'${v.replace(/[\x00-\x1f\x7f]/g, '').trim().replace(/['‘’‚‛]/g, (q) => q + q)}'`;
/** The command with its gaps filled, or null when one is empty. @param {string} tpl @param {Record<string, string>} vals */
export function pcFill(tpl, vals) {
	const need = pcGaps(tpl);
	if (need.some((g) => !vals[g]?.trim())) return null;
	return tpl.replace(/\{(host|port|dir|pkg|service)\}/g, (_, g) => psWord(vals[g]));
}
/** cmd knows few of these commands, so there they go through PowerShell. @param {string} cmd @param {string} shell */
export const forShell = (cmd, shell) => (shell === 'cmd' && !/^(winget|shutdown)\b/.test(cmd) ? `powershell -NoProfile -EncodedCommand ${encoded(cmd)}` : cmd);
/** @param {string} s */
function encoded(s) {
	let b = '';
	for (const c of s) for (const u of [...Array(c.length)].map((_, i) => c.charCodeAt(i))) b += String.fromCharCode(u & 255, u >> 8);
	return btoa(b);
}

/** Commands that can destroy data or lock people out. @type {[RegExp, string][]} */
const DANGER = [
	[/\b(format(\.com)?\s+[a-z]:|Format-Volume|Clear-Disk|Initialize-Disk|diskpart|Remove-Partition)/i, 'Może skasować cały dysk razem ze wszystkimi plikami.'],
	[/\b(Remove-Item|rm|ri|rmdir|rd|del|erase)\b/i, 'Usuwa pliki na zawsze. Nie trafiają do Kosza.'],
	[/\b(shutdown|Stop-Computer|Restart-Computer|logoff)\b(?!.*\/a\b)/i, 'Wyłącza komputer albo cię wylogowuje. Niezapisana praca przepadnie.'],
	[/\b(Stop-Process|kill|taskkill|spps)\b/i, 'Zamyka program od razu. Niezapisana praca w nim przepadnie.'],
	[/\b(reg(\.exe)?\s+(delete|add|import)|(Remove|Set|New)-ItemProperty|bcdedit)\b/i, 'Zmienia ustawienia w głębi Windows. Błąd może zepsuć uruchamianie systemu.'],
	[/\b(Set-ExecutionPolicy|Set-MpPreference|Disable-|netsh\s+advfirewall|Set-NetFirewallProfile)/i, 'Osłabia zabezpieczenia komputera.'],
	[/\b(iex|Invoke-Expression)\b|\b(irm|iwr|curl|Invoke-RestMethod|Invoke-WebRequest)\b.*\|/i, 'Uruchamia program prosto z internetu. Rób to tylko, gdy ufasz tej stronie.'],
	[/\bcipher\s+\/w|\bvssadmin\s+delete|\bwbadmin\s+delete/i, 'Usuwa kopie albo ślady plików, więc nie da się ich potem odzyskać.']
];
/** @param {string} cmd */
export const pcDanger = (cmd) => DANGER.find(([re]) => re.test(cmd))?.[1] ?? null;
/** Tasks that fit the typed words. @param {string} q @param {(s: string) => string} tr */
export function findPcTasks(q, tr = (s) => s) {
	const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
	if (!words.length) return [];
	return PC_TASKS.flatMap((g) => g.items).filter(([t, c, , n]) => words.every((w) => `${t} ${tr(t)} ${c} ${n} ${tr(n)}`.toLowerCase().includes(w)));
}
/**
 * What is typed after the prompt of PowerShell, cmd or bash, or null when this line is no prompt.
 * @param {string} text the line with the cursor
 */
export function promptLine(text) {
	const m = /^(?:\([^)]*\) ?)?(?:PS )?(?:[A-Za-z]:\\|\\\\|HK[A-Z]+:|Microsoft\.PowerShell)[^>]*>+ ?(.*)$/.exec(text) ?? /^[^\s#$]*[@:~\w/-][^#$]*[#$] ?(.*)$/.exec(text);
	return m ? m[1].trim() : null;
}
