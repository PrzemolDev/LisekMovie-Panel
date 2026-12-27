import { isBoot, machine, recordDevices, renameHost } from './devices.js';
// The machine that runs the LisekMovie server: CPU, RAM, disk, temperatures, the service, updates.
// The panel connects with SSH and a key that may run only deploy/host-agent/lisek-host-agent.sh
// (authorized_keys "command=...,restrict"), so the key can't open a shell on that machine.
// Set up once with `npm run host-setup`. Nothing here stores or asks for a password.
import { rollup } from './metrics.js';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { getSetting, setSetting } from './db.js';
import { span } from '../format.js';

const EVERY_MS = 60 * 1000;
const HISTORY = 24 * 60; // one point a minute, 24 hours
/** Agent version this panel ships (deploy/host-agent/lisek-host-agent.sh). */
export const AGENT_VERSION = 13;
export const VERBS = ['status', 'logs', 'update-log', 'restart', 'update', 'version', 'live', 'follow-logs', 'follow-update',
	'units', 'unit-logs', 'unit-follow', 'unit-restart', 'unit-reset', 'unit-disable', 'unit-enable', 'server-start', 'server-stop',
	'disk-usage', 'cleanup-scan', 'clean', 'git-stash', 'update-lowmem',
	'db-backups', 'db-backup', 'db-restore', 'env-get', 'env-set', 'env-undo', 'apt-list', 'apt-refresh', 'apt-upgrade',
	'power', 'power-cancel', 'power-status', 'server-check', 'job-log', 'follow-job',
	'net-info', 'net-test', 'net-root', 'security-info', 'ssh-password', 'power-settings', 'power-set', 'docker-list', 'docker-logs', 'docker-restart', 'docker-unused', 'docker-update', 'docker-prune', 'diag', 'install-info', 'sched-list', 'sched-set', 'sched-del', 'watchdog', 'mb-list', 'mb-verify', 'mb-backup', 'mb-restore',
	'fs-roots', 'fs-ls', 'fs-mkdir', 'fs-rename', 'fs-move', 'fs-trash', 'fs-trash-list', 'fs-untrash', 'fs-purge', 'fs-perm', 'fs-get', 'fs-put', 'fs-put-done', 'fs-put-abort', 'lib-scan', 'lib-scans', 'lib-has', 'lib-types', 'fs-read', 'fs-probe', 'fs-seek', 'fs-play',
	'fs-tree', 'fs-same', 'fs-place', 'lib-issues', 'lib-media', 'lib-sizes', 'lib-plays', 'db-test'];
/** Commands that take a second argument. */
const TWO_ARGS = ['env-set', 'power', 'power-set', 'sched-set', 'watchdog', 'fs-rename', 'fs-move', 'fs-trash', 'fs-untrash', 'fs-purge', 'fs-perm', 'fs-put-abort', 'fs-play', 'fs-seek', 'fs-same'];
/** Commands that take three (folder, name, byte count). */
const THREE_ARGS = ['fs-put', 'fs-put-done', 'fs-read'];

/** A file path for the agent: "p" + base64url (names may have spaces and Polish letters). @param {string} path */
export const pathArg = (path) => 'p' + Buffer.from(String(path), 'utf8').toString('base64url');
/** @param {string} a */
export const pathOf = (a) => (/^p[A-Za-z0-9_-]{1,1400}$/.test(a) ? Buffer.from(a.slice(1), 'base64url').toString('utf8') : null);

/** "verb" or "verb argument" (two for env-set and power); arguments are checked here and again by the agent. @param {string} cmd */
export function commandOk(cmd) {
	const parts = String(cmd).split(' ');
	if (!VERBS.includes(parts[0])) return false;
	// A piece of an upload may carry its checksum; a file put in its place has two paths and a name.
	if (parts[0] === 'fs-put' && parts.length === 5 && !/^[0-9a-f]{64}$/.test(parts.pop() ?? '')) return false;
	if (parts[0] === 'fs-place') return parts.length === 4 && parts.slice(1).every((a) => pathOf(a) !== null);
	if (parts.length > (THREE_ARGS.includes(parts[0]) ? 4 : TWO_ARGS.includes(parts[0]) ? 3 : 2)) return false;
	if (THREE_ARGS.includes(parts[0]) && !/^[0-9]{1,15}$/.test(parts[3] ?? '')) return false;
	return parts.slice(1).every((a) => (/^[A-Za-z0-9@._:/+-]{1,160}$/.test(a) && !a.includes('..')) || /^p[A-Za-z0-9_-]{1,1400}$/.test(a));
}

/** A value for "env-set KEY v<base64url>" (the "v" keeps an empty value a word). @param {string} value */
export const envArg = (value) => 'v' + Buffer.from(String(value), 'utf8').toString('base64url');

/**
 * The command that renews the agent (or with '--root' the helper), to paste as it is. A panel installed by
 * deploy/linux/install.sh belongs to its own user and has its own Node.js, so npm in its folder is no use there.
 * @param {'' | '--root'} [what] @param {string} [folder] where the panel runs
 */
export const setupCommand = (what = '', folder = process.cwd()) => folder === '/opt/lisekmovie-panel/app'
	? `cd /opt && sudo runuser -u lisekpanel -- env HOME=/opt/lisekmovie-panel/home /opt/lisekmovie-panel/node/bin/node ${folder}/scripts/host-setup.mjs${what && ' ' + what}`
	: `npm run host-setup${what && ' -- ' + what}`;

/** Limits for warnings. */
export const LIMITS = { cpu: 90, mem: 90, disk: 85, diskBad: 95, temp: 85, tempBad: 95 };
/** Percent of a full disk that starts a warning and an alarm, as an administrator may set them. @param {any} v */
export const diskLimitsOk = (v) => Number.isInteger(v?.disk) && Number.isInteger(v?.diskBad) && v.disk >= 50 && v.disk < v.diskBad && v.diskBad <= 99;
/** Use other disk limits everywhere in the panel; anything odd is left out. @param {any} v */
export const useDiskLimits = (v) => void (diskLimitsOk(v) && Object.assign(LIMITS, { disk: v.disk, diskBad: v.diskBad }));

/** What each action does, in plain words (confirmation and audit log). */
export const HOST_ACTIONS = {
	restart: { label: 'Uruchom serwer ponownie', icon: 'restart', confirm: 'Serwer LisekMovie wyłączy się i włączy od nowa. Trwa to kilka sekund.', interrupts: 'Kto teraz ogląda, zobaczy kilkusekundową przerwę; aplikacje same wznowią odtwarzanie.' },
	'server-stop': { label: 'Zatrzymaj serwer', icon: 'stop', confirm: 'Serwer LisekMovie wyłączy się i zostanie wyłączony, dopóki go nie uruchomisz.', interrupts: 'Oglądanie zatrzyma się u wszystkich, a aplikacje nie będą mogły nic odtwarzać, dopóki serwer nie wróci.' },
	'server-start': { label: 'Uruchom serwer', icon: 'play', confirm: 'Serwer LisekMovie włączy się. Po kilku sekundach aplikacje znowu się połączą.' },
	'update-lowmem': { label: 'Zaktualizuj oszczędnie', icon: 'download', confirm: 'Jak zwykła aktualizacja, ale kompilacja używa jednego rdzenia. Trwa dłużej, za to nie zabraknie pamięci RAM.', interrupts: 'Na koniec serwer zwykle uruchamia się ponownie: kilkusekundowa przerwa w oglądaniu.' },
	update: { label: 'Zaktualizuj serwer', icon: 'download', confirm: 'Maszyna pobierze najnowszy kod serwera i zbuduje go od nowa. Zależnie od maszyny trwa to od kilku do kilkudziesięciu minut i mocno ją obciąża. Postęp widać niżej.', interrupts: 'Na koniec serwer zwykle uruchamia się ponownie: kilkusekundowa przerwa w oglądaniu.' }
};

/**
 * Settings from .env. LISEK_HOST_SSH=user@address is required, the rest is optional.
 * @param {string} dataDir
 */
export function hostConfig(dataDir, env = process.env) {
	const target = env.LISEK_HOST_SSH?.trim() || '';
	return {
		configured: /^[A-Za-z0-9._-]+@[A-Za-z0-9.:_-]+$/.test(target),
		target,
		port: Number(env.LISEK_HOST_SSH_PORT) || 22,
		key: env.LISEK_HOST_SSH_KEY?.trim() || join(dataDir, 'host_key'),
		knownHosts: join(dataDir, 'host_known_hosts'),
		name: env.LISEK_HOST_NAME?.trim() || ''
	};
}

/** ssh arguments: key only, no password prompts, no agent, only this machine's host key. @param {ReturnType<typeof hostConfig>} c @param {string} verb */
export function sshArgs(c, verb) {
	return [
		'-i', c.key,
		'-p', String(c.port),
		'-o', 'BatchMode=yes',
		'-o', 'IdentitiesOnly=yes',
		'-o', 'IdentityAgent=none',
		'-o', 'ConnectTimeout=8',
		'-o', 'ServerAliveInterval=5',
		'-o', 'ServerAliveCountMax=2',
		'-o', 'StrictHostKeyChecking=accept-new',
		'-o', `UserKnownHostsFile=${c.knownHosts}`,
		'-o', 'LogLevel=ERROR',
		'-T',
		c.target,
		verb
	];
}

/** Turn ssh's error text into a sentence for a non-technical reader. @param {string} err @param {number|null} code */
export function explainSsh(err, code) {
	const e = String(err || '');
	if (/ENOENT/.test(e)) return 'Na tym komputerze nie ma programu ssh. W Windows 10/11: Ustawienia → Aplikacje → Funkcje opcjonalne → Klient OpenSSH.';
	if (/REMOTE HOST IDENTIFICATION HAS CHANGED|Host key verification failed/i.test(e)) return 'Maszyna przedstawia się innym kluczem niż wcześniej. To może być przeinstalowany system albo ktoś podszywający się pod nią. Jeśli to nowa albo przeinstalowana maszyna, uruchom w folderze panelu „npm run host-setup -- --new-machine”. Jeśli nic się nie zmieniało, zapytaj osobę, która się nią opiekuje.';
	if (/Permission denied/i.test(e)) return 'Maszyna nie wpuściła klucza panelu. Uruchom jeszcze raz „npm run host-setup” (zapyta raz o hasło do maszyny).';
	if (/(Identity file|no such identity|Load key).*(No such file|not accessible|invalid format)|No such file or directory/i.test(e)) return 'Brak klucza panelu (data/host_key). Uruchom „npm run host-setup”.';
	if (/timed out|No route to host|Network is unreachable|Could not resolve|Connection refused|Connection closed|Connection reset/i.test(e)) return 'Brak połączenia z maszyną: jest wyłączona, nie ma sieci albo na tym komputerze nie działa WireGuard.';
	if (code === 2 || /unknown command/.test(e)) return 'Agent na maszynie nie zna tego polecenia. Zaktualizuj go: „npm run host-setup”.';
	return e.trim().split('\n').pop()?.slice(0, 300) || `ssh zakończył się kodem ${code}`;
}

/**
 * Run one verb through ssh. Resolves with parsed JSON or rejects with a readable Error.
 * @param {ReturnType<typeof hostConfig>} c @param {string} verb @param {number} [timeoutMs]
 * @param {Buffer|null} [input] bytes for the command's stdin (an upload chunk)
 * @returns {Promise<any>}
 */
export function sshRun(c, verb, timeoutMs = 25000, input = null) {
	return new Promise((resolve, reject) => {
		if (!commandOk(verb)) return reject(new Error('Nieznane polecenie'));
		if (!existsSync(c.key)) return reject(new Error(explainSsh('No such file or directory', 255)));
		let out = '';
		let err = '';
		let done = false;
		const p = spawn('ssh', sshArgs(c, verb), { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'], windowsHide: true });
		if (input) {
			p.stdin?.on('error', () => {});
			p.stdin?.end(input);
		}
		const t = setTimeout(() => {
			if (done) return;
			done = true;
			p.kill();
			reject(new Error(explainSsh('timed out', null)));
		}, timeoutMs);
		p.stdout?.setEncoding('utf8'); // a Polish letter cut between two pieces stays a letter
		p.stdout?.on('data', (d) => (out += d).length > 12_000_000 && p.kill());
		p.stderr?.on('data', (d) => (err += d).length > 100_000 && p.kill());
		p.on('error', (e) => {
			if (done) return;
			done = true;
			clearTimeout(t);
			reject(new Error(explainSsh(/** @type {any} */ (e).code === 'ENOENT' ? 'ENOENT' : e.message, null)));
		});
		p.on('close', (code) => {
			if (done) return;
			done = true;
			clearTimeout(t);
			const line = out.trim().split('\n').pop() ?? '';
			try {
				const j = JSON.parse(line);
				if (code === 0 || j.ok === false) return resolve(j);
			} catch {}
			reject(new Error(explainSsh(err || out, code)));
		});
	});
}

/**
 * Summary for the page: numbers in percent and a plain-language verdict.
 * @param {any} s status from the agent @param {{ok: boolean, error: string|null, off?: boolean}} conn
 */
export function hostReport(s, conn) {
	/** @type {{level: 'ok'|'warn'|'bad'|'info', title: string, text: string, href?: string, fixLabel?: string}[]} */
	const items = [];
	if (conn.off) return { level: /** @type {const} */ ('info'), items: [{ level: /** @type {const} */ ('info'), title: 'Maszyna serwera jest rozłączona w panelu', text: 'Panel nie pyta jej o stan i nie ostrzega o problemach. Połączysz ją znowu w zakładce Komputer.', href: '/komputer', fixLabel: 'Połącz' }], mem: null, disks: [], bootDisks: [], temp: null, gpu: null };
	if (!conn.ok) {
		items.push({ level: 'bad', title: 'Brak połączenia z maszyną', text: conn.error || 'Jeszcze sprawdzam…' });
		return { level: /** @type {const} */ ('bad'), items, mem: null, disks: [], bootDisks: [], temp: null, gpu: null };
	}
	const mem = s.mem?.total ? Math.round(((s.mem.total - s.mem.available) / s.mem.total) * 100) : null;
	const swap = s.mem?.swapTotal ? Math.round(((s.mem.swapTotal - s.mem.swapFree) / s.mem.swapTotal) * 100) : 0;
	const mounts = (s.disks || []).map((/** @type {any} */ d) => ({ ...d, pct: d.size ? Math.round((d.used / (d.used + d.avail)) * 100) : 0 }));
	// Boot partitions hold only kernels: they get their own message and never count as the server's disk.
	const disks = mounts.filter((/** @type {any} */ d) => !isBoot(d.mount));
	const bootDisks = mounts.filter((/** @type {any} */ d) => isBoot(d.mount));
	const cpuTemps = (s.temps || []).filter((/** @type {any} */ t) => /coretemp|k10temp|zenpower|cpu|x86_pkg/i.test(t.chip + t.label));
	const temp = (cpuTemps.length ? cpuTemps : s.temps || []).reduce((/** @type {number|null} */ m, /** @type {any} */ t) => (t.c > 0 && t.c < 150 && (m == null || t.c > m) ? t.c : m), null);
	const sv = s.service || {};
	if (!sv.running) items.push({ level: 'bad', title: 'Serwer LisekMovie nie działa', text: sv.manager === 'none' && !sv.pid ? `Nie widać procesu ${sv.name}. Aplikacje nie połączą się z serwerem. Spróbuj „Uruchom serwer ponownie” albo zajrzyj w dziennik.` : `Usługa ${sv.name} ma stan „${sv.state || 'nieznany'}”. Aplikacje nie połączą się z serwerem.`, href: '/maszyna/diagnostyka', fixLabel: 'Napraw' });
	if (s.update?.state === 'running') items.push({ level: 'info', title: 'Trwa aktualizacja serwera', text: 'Maszyna buduje nową wersję. Do końca może być wolniejsza.' });
	else if (s.update?.state === 'done' && s.update.exit !== 0 && s.update.finished && Date.now() / 1000 - s.update.finished < 86400 * 3) items.push({ level: 'warn', title: 'Ostatnia aktualizacja się nie udała', text: `Skrypt zakończył się kodem ${s.update.exit}. Panel sprawdził log i podpowie, co zrobić.`, href: '/maszyna#aktualizacja', fixLabel: 'Pokaż przyczynę i napraw' });
	for (const d of s.drives ?? []) {
		if (d.smart === false) items.push({level:'bad',title:`Dysk ${d.name} zgłasza awarię (SMART)`,text:'Dysk zgłasza awarię. Sprawdź kopię danych.',href:'/maszyna/dysk'});
	}
	for (const d of disks) if (d.pct >= LIMITS.disk) items.push({ level: d.pct >= LIMITS.diskBad ? 'bad' : 'warn', title: `Dysk ${d.mount} prawie pełny (${d.pct}%)`, text: 'Gdy miejsce się skończy, serwer nie zapisze postępu oglądania ani nowych plików, a aktualizacja się nie zbuduje.', href: '/maszyna/dysk', fixLabel: 'Zwolnij miejsce' });
	for (const d of bootDisks) if (d.pct >= LIMITS.disk) items.push({ level: 'warn', title: `Partycja startowa ${d.mount} prawie pełna (${d.pct}%)`, text: 'Mogą się nie udać aktualizacje jądra systemu. Filmy, baza i postęp oglądania są na innym dysku.' });
	if (mem != null && mem >= LIMITS.mem) items.push({ level: 'warn', title: `Prawie cała pamięć RAM zajęta (${mem}%)`, text: swap > 50 ? 'Maszyna używa też pliku wymiany, więc zwalnia. Pomaga ponowne uruchomienie serwera albo więcej RAM.' : 'Jeśli to trwa długo, serwer może zwalniać.' });
	if (temp != null && temp >= LIMITS.temp) items.push({ level: temp >= LIMITS.tempBad ? 'bad' : 'warn', title: `Procesor gorący (${Math.round(temp)}°C)`, text: 'Maszyna może zwalniać, żeby się nie przegrzać. Sprawdź, czy wentylator nie jest zakurzony i czy kratki nie są zasłonięte.' });
	if (s.cpu >= LIMITS.cpu) items.push({ level: 'info', title: `Procesor mocno obciążony (${Math.round(s.cpu)}%)`, text: 'Zwykle to transkodowanie filmu albo aktualizacja. Chwilowo to normalne.' });
	const sy = s.system || {};
	if (sy.failedUnits > 0) items.push({ level: 'warn', title: `Usługi systemowe z błędem: ${sy.failedUnits}`, text: 'Któraś usługa na maszynie wyłączyła się z błędem. Panel pokaże, która, dlaczego i co z nią zrobić.', href: '/maszyna/uslugi', fixLabel: 'Pokaż i napraw' });
	if (sy.securityUpdates > 0) items.push({ level: 'warn', title: `Poprawki bezpieczeństwa systemu czekają: ${sy.securityUpdates}`, text: 'System maszyny ma do zainstalowania poprawki bezpieczeństwa. Zainstalujesz je w Maszyna → System.' });
	if (sy.rebootRequired) items.push({ level: 'info', title: 'System prosi o ponowne uruchomienie', text: 'Po aktualizacji systemu maszyna powinna zostać kiedyś uruchomiona ponownie. Najlepiej, gdy nikt nie ogląda.' });
	if (s.batteryHealth?.percent != null && s.batteryHealth.percent < 50) items.push({ level: 'info', title: `Bateria zużyta (${s.batteryHealth.percent}% pierwotnej pojemności)`, text: 'Przy zaniku prądu laptop wytrzyma krócej. Dla serwera to zwykle bez znaczenia.' });
	if ((s.agent ?? 0) < AGENT_VERSION) items.push({ level: 'info', title: 'Agent na maszynie jest starszy niż panel', text: `Na maszynie jest agent w wersji ${s.agent ?? '?'}, panel potrzebuje ${AGENT_VERSION}. Zaktualizuj agenta w folderze panelu przez „npm run host-setup”.` });
	const bat = s.power?.batteries?.[0];
	if (s.power?.ac === false) items.push({ level: 'warn', title: 'Laptop działa na baterii', text: `Ładowarka jest odłączona${bat ? `, bateria ma ${bat.percent}%` : ''}. Gdy bateria się wyczerpie, serwer się wyłączy.` });
	const level = items.some((i) => i.level === 'bad') ? 'bad' : items.some((i) => i.level === 'warn') ? 'warn' : 'ok';
	if (!items.length) items.push({ level: 'ok', title: 'Maszyna i serwer działają normalnie', text: 'Nic nie wymaga uwagi.' });
	const gpu = s.gpus?.[0] ?? null;
	return { level: /** @type {'ok'|'warn'|'bad'} */ (level), items, mem, swap, disks, bootDisks, temp, gpu };
}

/**
 * Background watcher: asks the machine once a minute, keeps 24 h of history, raises notifications.
 * @param {{ db: import('node:sqlite').DatabaseSync, dataDir: string, run?: typeof sshRun, notify?: (events: any[]) => void, onCheck?: (m: any) => void, log?: (m: string) => void, env?: NodeJS.ProcessEnv }} deps
 */
export function createHostMonitor({ db, dataDir, run = sshRun, notify = () => {}, onCheck = () => {}, log = console.log, env = process.env }) {
	const cfg = hostConfig(dataDir, env);
	/** okAt: when `status` was read, checkedAt: the last try. @type {{ok: boolean, error: string|null, checkedAt: string|null, okAt: string|null, status: any, failures: number}} */
	const st = { ok: false, error: null, checkedAt: null, okAt: null, status: null, failures: 0 };
	let hostKey = /** @type {string} */ (getSetting(db, 'device_host', ''));
	let hostName = /** @type {string} */ (getSetting(db, 'device_hostname', ''));
	let historyStart = Number(getSetting(db, 'device_history_start', 0));
	/** @type {{t: number, cpu: number, mem: number|null, temp: number|null, rx: number|null, tx: number|null, load: number, gpu?: number|null, diskUsed?: number|null, diskMount?: string|null, disk?: number|null}[]} */
	let history = getSetting(db, 'host_history', []);
	/** @type {Set<(s: any) => void>} */
	const subs = new Set();
	/** What was already announced and when (true: an older panel did not note the time), so one problem gives one message. */
	const alerted = getSetting(db, 'host_alerted', /** @type {Record<string, number|boolean>} */ ({}));
	/** @type {any} */
	let prevNet = null;
	/** @type {number|null} */
	let prevRestarts = null;
	/** @type {NodeJS.Timeout|undefined} */
	let timer;
	let saveCount = 0;
	/** When the connection was lost. @type {number|null} */
	let downSince = null;

	/** @param {string} key @param {boolean} on @param {() => any} make @param {(since: number|null) => any} [fixed] @param {number} [from] when it started, if before now */
	function edge(key, on, make, fixed, from) {
		if (on && !alerted[key]) {
			alerted[key] = from ?? Date.now();
			return [make()];
		}
		if (!on && alerted[key]) {
			const since = alerted[key];
			delete alerted[key];
			return fixed ? [fixed(typeof since === 'number' ? since : null)] : [];
		}
		return [];
	}

	function events() {
		const name = cfg.name || st.status?.hostname || 'maszyna serwera';
		const ev = (/** @type {string} */ kind, /** @type {string} */ level, /** @type {string} */ title, /** @type {string} */ text) => ({ kind, repo: '', label: name, title, text, url: '', level, page: '/maszyna', pageButton: 'Otwórz Maszynę' });
		const lasted = (/** @type {number|null} */ since) => (since ? `Przerwa trwała ${span(Date.now() - since)}.` : '');
		/** @type {any[]} */
		const out = [];
		out.push(...edge('down', st.failures >= 3, () => ({ ...ev('host_down', 'bad', `🔴 ${name}: brak połączenia`, `Panel nie może połączyć się z maszyną.${st.error ? ` ${st.error}` : ''}`), next: 'sprawdź, czy maszyna jest włączona i ma internet.' }), (t) => ev('host_down', 'ok', `🟢 ${name}: połączenie wróciło`, lasted(t)), downSince ?? undefined));
		if (st.ok) {
			const s = st.status;
			const r = hostReport(s, st);
			out.push(...edge('service', !s.service?.running, () => ({ ...ev('host_service', 'bad', `🔴 ${name}: serwer LisekMovie nie działa`, 'Maszyna odpowiada, ale program serwera się zatrzymał. Filmy teraz nie zadziałają.'), next: 'otwórz Maszynę i kliknij „Uruchom serwer”.', small: `Usługa ${s.service?.name}: ${s.service?.state || 'brak procesu'}` }), (t) => ev('host_service', 'ok', `🟢 ${name}: serwer LisekMovie znowu działa`, lasted(t))));
			for (const d of r.disks) out.push(...edge('disk:' + d.mount, d.pct >= LIMITS.disk, () => ev('host_warn', 'warn', `💾 ${name}: dysk ${d.mount} zajęty w ${d.pct}%`, 'Zostało mało miejsca.')));
			for (const d of r.bootDisks) out.push(...edge('disk:' + d.mount, d.pct >= LIMITS.disk, () => ev('host_warn', 'warn', `💾 ${name}: partycja startowa ${d.mount} zajęta w ${d.pct}%`, 'Mogą się nie udać aktualizacje jądra systemu.')));
			// No reading (null) changes nothing, so a missed sample does not repeat the alarm.
			for (const d of s.drives ?? []) if (d.smart != null) out.push(...edge('smart:' + (d.id || d.name), d.smart === false, () => ev('host_warn', 'bad', `💽 ${name}: dysk ${d.name} zgłasza awarię (SMART)`, 'Sprawdź kopię danych.')));
			out.push(...edge('temp', r.temp != null && r.temp >= LIMITS.tempBad, () => ev('host_warn', 'warn', `🔥 ${name}: procesor ma ${Math.round(/** @type {number} */ (r.temp))}°C`, 'Maszyna się przegrzewa.')));
			out.push(...edge('battery', s.power?.ac === false, () => ev('host_warn', 'warn', `🔋 ${name}: działa na baterii`, 'Ładowarka odłączona.'), () => ev('host_warn', 'ok', `🔌 ${name}: ładowarka znowu podłączona`, '')));
			// Watchdog (systemd Restart=on-failure): each restart is one message; giving up is an alarm until fixed.
			const nr = s.service?.restarts;
			if (nr != null && prevRestarts != null && nr > prevRestarts && s.service?.running) out.push(ev('host_warn', 'warn', `🐕 ${name}: serwer padł i strażnik uruchomił go ponownie`, `Liczba ponownych uruchomień od startu maszyny: ${nr}. Przyczynę widać w logu serwera.`));
			if (nr != null) prevRestarts = nr;
			out.push(...edge('gaveup', s.service?.result === 'start-limit-hit', () => ev('host_service', 'bad', `🚨 ${name}: strażnik przestał uruchamiać serwer`, 'Serwer padał raz za razem, więc system przestał próbować. Trzeba sprawdzić log i uruchomić go ręcznie.')));
			out.push(...edge('update', s.update?.state === 'done' && s.update.exit !== 0, () => ev('host_warn', 'warn', `⚠️ ${name}: aktualizacja serwera nie udała się`, `Kod wyjścia ${s.update.exit}.`)));
		}
		return out;
	}

	const off = () => getSetting(db, 'host_off', false) === true;

	async function check() {
		if (!cfg.configured || off()) return st;
		try {
			const s = await run(cfg, 'status');
			if (!s || typeof s !== 'object' || s.agent == null) throw new Error('Agent na maszynie odpowiedział czymś nieznanym.');
			st.status = s;
			st.okAt = new Date().toISOString();
			st.ok = true;
			st.error = null;
			st.failures = 0;
			downSince = null;
			const r = hostReport(s, st);
			const now = Date.now();
			// An agent without machineKey (older, or one incomplete reading) is still the same machine
			// when its name matches, so its history must stay.
			if (!s.machineKey && hostKey && (!hostName || hostName === s.hostname)) s.machineKey = hostKey;
			const id = machine(s);
			if (hostKey && hostKey !== id && hostKey === s.hostname) {
				renameHost(db, hostKey, id); // the first reading with machineKey after an agent update
			} else if (hostKey && hostKey !== id) {
				history = [];
				prevNet = null;
				historyStart = now;
				setSetting(db,'device_history_start',now);
				setSetting(db,'host_history',[]);
			}
			if(id !== hostKey) {
				hostKey=id;
				setSetting(db,'device_host',id);
			}
			if (s.hostname && s.hostname !== hostName) {
				hostName = s.hostname;
				setSetting(db, 'device_hostname', hostName);
			}
			try { recordDevices(db,s,now); }
			catch(e) { log('device metrics: '+ /** @type {Error} */(e).message); }
			let rx = null;
			let tx = null;
			if (prevNet && s.net && s.time > prevNet.time && s.net.rx >= prevNet.rx) {
				rx = Math.round((s.net.rx - prevNet.rx) / (s.time - prevNet.time));
				tx = Math.round((s.net.tx - prevNet.tx) / (s.time - prevNet.time));
			}
			prevNet = s.net ? { ...s.net, time: s.time } : null;
			const full = [...r.disks].sort((a, b) => b.pct - a.pct)[0];
			history.push({ t: now, cpu: s.cpu, mem: r.mem, temp: r.temp, rx, tx, load: s.load?.[0] ?? 0, gpu: r.gpu?.busy ?? null, diskUsed: full?.used ?? null, diskMount: full?.mount ?? null, disk: full?.pct ?? null });
			history = history.filter((h) => h.t > now - HISTORY * 60000).slice(-HISTORY);
			try {
				rollup(db, history, now);
			} catch (e) {
				log('host metrics: ' + /** @type {Error} */ (e).message);
			}
		} catch (e) {
			st.ok = false;
			st.failures++;
			downSince ??= Date.now();
			st.error = /** @type {Error} */ (e).message;
			if (st.failures === 1) log('host: ' + st.error);
		}
		st.checkedAt = new Date().toISOString();
		const restarts = st.ok ? st.status?.service?.restarts : null;
		const watchdog = restarts != null && prevRestarts != null && restarts > prevRestarts;
		try {
			onCheck({ ok: st.ok, downSince: st.failures >= 3 ? downSince : null, status: st.status, report: st.ok ? hostReport(st.status, st) : null, watchdog });
		} catch (e) {
			log('incidents: ' + /** @type {Error} */ (e).message);
		}
		const ev = events();
		setSetting(db, 'host_alerted', alerted);
		if (ev.length) notify(ev);
		if (++saveCount % 5 === 0) setSetting(db, 'host_history', history);
		for (const f of subs) f(st);
		// While an update runs, look more often so the page shows its end soon after it happens.
		if (st.ok && st.status?.update?.state === 'running') setTimeout(() => check().catch(() => {}), 10000).unref?.();
		return st;
	}

	const live = createStream(cfg, 'live', { json: true, log });
	const logs = {
		server: createStream(cfg, 'follow-logs', { keep: 400, log }),
		update: createStream(cfg, 'follow-update', { keep: 400, log }),
		job: createStream(cfg, 'follow-job', { keep: 400, log })
	};

	return {
		config: cfg,
		live,
		logs,
		start() {
			if (!cfg.configured) return;
			check();
			timer = setInterval(check, EVERY_MS);
			timer.unref?.();
		},
		stop: () => clearInterval(timer),
		check,
		get: () => ({ configured: cfg.configured, target: cfg.target, name: cfg.name, keyExists: existsSync(cfg.key), off: off(), ...st }),
		/** "Rozłącz" in Komputer: the panel stops asking the machine by itself until it is connected again. @param {boolean} on */
		connect(on) {
			setSetting(db, 'host_off', !on);
			if (!on) Object.assign(st, { ok: false, error: null, failures: 0 });
			for (const f of subs) f(st);
		},
		history: () => history,
		historyStart: () => historyStart,
		/** @param {(s: any) => void} f */
		subscribe(f) {
			subs.add(f);
			return () => void subs.delete(f);
		},
		/** Read-only text: service log or update log. @param {'logs'|'update-log'} verb */
		async text(verb) {
			const r = await run(cfg, verb);
			return String(r?.text ?? '');
		},
		/** Any allowed agent command, e.g. "units" or "unit-restart foo.service". @param {string} cmd */
		call(cmd, timeoutMs = 30000) {
			return run(cfg, cmd, timeoutMs);
		},
		/** A command that reads bytes on stdin (an upload chunk). @param {string} cmd @param {Buffer} input */
		send(cmd, input, timeoutMs = 300000) {
			return sshRun(cfg, cmd, timeoutMs, input);
		},
		/** A command whose stdout is the answer itself (a file download). @param {string} cmd */
		stream(cmd) {
			if (!commandOk(cmd)) throw new Error('Nieznane polecenie');
			return spawn('ssh', sshArgs(cfg, cmd), { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
		},
		/** @param {keyof typeof HOST_ACTIONS} action */
		async act(action) {
			if (!(action in HOST_ACTIONS)) throw new Error('Nieznana akcja');
			const r = await run(cfg, action, /restart|stop|start/.test(action) ? 60000 : 25000);
			setTimeout(() => check().catch(() => {}), action === 'restart' ? 3000 : 1500).unref?.();
			return r;
		}
	};
}

/**
 * A long SSH connection that streams lines (live numbers once a second, or a log being followed),
 * open only while someone watches. It closes 15 s after the last viewer leaves and reconnects if it drops.
 * @param {ReturnType<typeof hostConfig>} c
 * @param {string} verb
 * @param {{ json?: boolean, keep?: number, spawnImpl?: typeof spawn, log?: (m: string) => void, graceMs?: number, retryMs?: number }} [o]
 */
export function createStream(c, verb, { json = false, keep = 0, spawnImpl = spawn, log = console.log, graceMs = 15000, retryMs = 5000 } = {}) {
	/** @type {Set<(ev: {type: 'sample'|'line'|'error'|'reset', data: any}) => void>} */
	const subs = new Set();
	/** @type {import('node:child_process').ChildProcess|null} */
	let child = null;
	/** @type {NodeJS.Timeout|undefined} */
	let stopTimer;
	/** @type {NodeJS.Timeout|undefined} */
	let retryTimer;
	/** @type {any} */
	let last = null;
	let lastAt = 0;
	/** The last error written to the panel window, so a retry loop does not repeat it. @type {string|null} */
	let lastLogged = null;
	/** Recent lines of a followed log, so a page that opens late sees them too. @type {string[]} */
	let lines = [];
	let error = /** @type {string|null} */ (null);

	const emit = (/** @type {any} */ ev) => subs.forEach((f) => f(ev));

	function start() {
		if (child || !c.configured || !existsSync(c.key)) return;
		let buf = '';
		let err = '';
		const p = spawnImpl('ssh', sshArgs(c, verb), { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
		child = p;
		lines = [];
		emit({ type: 'reset', data: null });
		p.stdout?.on('data', (d) => {
			buf += d;
			let i;
			while ((i = buf.indexOf('\n')) >= 0) {
				const line = buf.slice(0, i).replace(/\r$/, '');
				buf = buf.slice(i + 1);
				if (!json) {
					lastLogged = null;
					lines.push(line);
					if (lines.length > keep) lines = lines.slice(-keep);
					emit({ type: 'line', data: line });
					continue;
				}
				if (!line.trim()) continue;
				try {
					const j = JSON.parse(line);
					if (j.ok === false) throw new Error(j.message);
					last = j;
					lastAt = Date.now();
					error = null;
					lastLogged = null;
					emit({ type: 'sample', data: j });
				} catch (e) {
					if (/unknown command/.test(/** @type {Error} */ (e).message)) err += 'unknown command';
				}
			}
		});
		p.stderr?.on('data', (d) => (err += d).length > 20000 && (err = err.slice(-20000)));
		p.on('error', (e) => (err += /** @type {any} */ (e).code === 'ENOENT' ? 'ENOENT' : e.message));
		p.on('close', (code) => {
			if (child === p) child = null;
			if (!subs.size) return;
			error = /unknown command/.test(err) ? 'Agent na maszynie jest za stary na podgląd na żywo. Uruchom „npm run host-setup”.' : explainSsh(err, code);
			emit({ type: 'error', data: error });
			// Say it once in the panel window, not on every retry.
			if (error !== lastLogged) log(`host ${verb}: ${error}`);
			lastLogged = error;
			clearTimeout(retryTimer);
			// An old agent will not fix itself in 5 s: try again once a minute.
			retryTimer = setTimeout(start, /unknown command/.test(err) ? Math.max(retryMs, 60000) : retryMs);
			retryTimer.unref?.();
		});
	}

	function stop() {
		clearTimeout(retryTimer);
		const p = child;
		child = null;
		p?.kill();
	}

	return {
		/** @param {(ev: {type: 'sample'|'line'|'error'|'reset', data: any}) => void} f */
		subscribe(f) {
			subs.add(f);
			clearTimeout(stopTimer);
			if (json && last && Date.now() - lastAt < 3000) f({ type: 'sample', data: last });
			if (!json && child) for (const l of lines) f({ type: 'line', data: l });
			if (error && !child) f({ type: 'error', data: error });
			start();
			return () => {
				subs.delete(f);
				if (!subs.size) {
					clearTimeout(stopTimer);
					stopTimer = setTimeout(stop, graceMs);
					stopTimer.unref?.();
				}
			};
		},
		running: () => !!child,
		viewers: () => subs.size
	};
}

/** Short answers of the root helper (deploy/host-agent/lisek-panel-root.sh) in plain words. @type {Record<string, string>} */
const HELPER_ERRORS = {
	'less than 1 GB free': 'Na dysku maszyny jest mniej niż 1 GB wolnego miejsca, więc panel nic nie zapisał. Najpierw zwolnij miejsce (Maszyna → Dysk).',
	'no such backup': 'Nie ma już takiej kopii na maszynie. Odśwież stronę.',
	'backup is damaged, nothing changed': 'Ta kopia jest uszkodzona, więc panel niczego nie zmienił. Wybierz inną.',
	'no power profiles': 'Ta maszyna nie ma trybów zasilania do wyboru.',
	'no library for this folder': 'Żadna biblioteka serwera nie obejmuje tego folderu.',
	'no such folder': 'Nie ma już takiego folderu. Odśwież stronę.',
	'not a folder': 'To nie jest folder.',
	'not found': 'Tego pliku albo folderu już nie ma. Odśwież stronę.',
	'something already exists at the old place': 'W starym miejscu jest już coś o tej nazwie, więc panel niczego nie przywrócił.',
	'the old folder is gone': 'Folderu, w którym to było, już nie ma, więc nie da się tego przywrócić.',
	'cannot move a folder into itself': 'Folderu nie da się przenieść do niego samego.',
	checksum: 'Fragment pliku dotarł uszkodzony i nie został zapisany. Panel wyśle go jeszcze raz.',
	'write failed': 'Nie udało się zapisać pliku na dysku maszyny. Dysk może być pełny albo uszkodzony.',
	'move failed': 'Nie udało się przenieść. Dysk może być pełny albo tylko do odczytu.',
	'rename failed': 'Nie udało się zmienić nazwy. Dysk może być tylko do odczytu.',
	'delete failed': 'Nie udało się usunąć. Dysk może być tylko do odczytu.',
	'no such container': 'Nie ma już takiego kontenera. Odśwież stronę.',
	'no docker': 'Na maszynie nie ma Dockera.',
	'no apt': 'Ten system nie ma programu apt, więc panel nie zainstaluje aktualizacji.'
};

/** Agent's refusal in plain words. @param {string} msg */
export function explainAgent(msg) {
	const m = String(msg || '');
	if (m.startsWith('no-sudo')) return 'Agent nie może zrestartować usługi systemowej bez hasła. Na maszynie trzeba raz zezwolić na to jedno polecenie (instrukcja: docs/HOST-MONITOR.md, „Restart”).';
	if (m.startsWith('no-service')) return 'Na maszynie nie ma usługi systemd dla serwera, więc agent nie wie, jak go zrestartować. Ustaw RESTART_CMD w ~/.lisek-panel/agent.conf (docs/HOST-MONITOR.md).';
	if (m === 'already-running') return 'Aktualizacja już trwa. Poczekaj, aż się skończy.';
	if (m === 'job-running') return 'Inne zadanie (kopia bazy albo aktualizacja systemu) jeszcze trwa. Poczekaj, aż się skończy.';
	if (m === 'update running') return 'Trwa aktualizacja serwera. Poczekaj, aż się skończy.';
	if (m === 'unknown command') return 'Agent na maszynie jest za stary na tę funkcję. W folderze panelu: npm run host-setup oraz npm run host-setup -- --root.';
	if (m === 'nothing to undo') return 'Nie ma czego cofać: panel nie zmieniał jeszcze ustawień serwera.';
	if (m.startsWith('invalid value')) return 'Ta wartość jest niepoprawna dla tego ustawienia.';
	if (/^no \/\S*\.env$/.test(m)) return `Na maszynie nie ma pliku ustawień serwera (${m.slice(3)}). Serwer LisekMovie nie jest tam zainstalowany albo został zainstalowany po pomocniku. Gdy serwer już działa, uruchom jeszcze raz podlacz-serwer.`;
	if (m.startsWith('SERVICE not set')) return 'Pomocnik nie zna usługi serwera. Gdy serwer LisekMovie jest już zainstalowany, uruchom jeszcze raz podlacz-serwer.';
	if (m === 'no database settings' || m.startsWith('DATABASE_URL is not set')) return 'W ustawieniach serwera na maszynie nie ma adresu bazy danych, więc panel nie zrobi jej kopii.';
	if (m.startsWith('SRC_DIR not set')) return 'Pomocnik nie zna folderu serwera. W folderze panelu: npm run host-setup -- --root.';
	if (m === 'no-root-helper' || /sudo: a password is required|sudo: .*not allowed/.test(m)) return 'Na maszynie nie ma jeszcze pomocnika root, więc tego nie da się zrobić z panelu. Raz w folderze panelu: npm run host-setup -- --root (zapyta o hasło sudo).';
	if (m === 'no ffmpeg') return 'Na maszynie nie ma programu ffmpeg, a bez niego panel nie odtworzy filmu. Na maszynie: sudo apt install ffmpeg.';
	if (m === 'not a media file') return 'Tego pliku nie da się odtworzyć: jest uszkodzony albo to nie film.';
	if (m === 'server cannot read') return 'Serwer nie ma prawa czytać tego pliku. Użyj „Sprawdź uprawnienia” w tym folderze.';
	if (m === 'mkdir failed') return 'Nie udało się utworzyć folderu. Dysk może być pełny albo tylko do odczytu.';
	if (Object.hasOwn(HELPER_ERRORS, m)) return HELPER_ERRORS[m];
	if (m === 'already exists') return 'Taka nazwa już tu jest.';
	if (m === 'protected unit') return 'Tej usługi panel nie wyłącza: bez niej maszyna albo połączenie z nią przestałyby działać.';
	if (m === 'no such unit') return 'Na maszynie nie ma takiej usługi.';
	return m;
}

/**
 * Why did the server update fail? Reads the end of the update log.
 * @param {string} log
 * @returns {{cause: string, title: string, text: string, fix: null|'cleanup'|'git-stash'|'lowmem'|'retry', lines: string[]}}
 */
export function diagnoseUpdate(log) {
	const all = String(log || '').split('\n');
	const lines = all.filter((l) => /error|fatal|failed|denied|no space|killed|conflict|could not|cannot|not found|abort/i.test(l)).slice(-12);
	const t = String(log || '');
	const r = (/** @type {string} */ cause, /** @type {string} */ title, /** @type {string} */ text, /** @type {any} */ fix) => ({ cause, title, text, fix, lines });
	if (/No space left on device|ENOSPC|disk quota exceeded|not enough free space/i.test(t)) return r('disk', 'Zabrakło miejsca na dysku', 'Kompilacja serwera potrzebuje kilku GB wolnego miejsca, a dysk jest pełny. Zwolnij miejsce (najwięcej zwykle zajmują stare pliki kompilacji), potem uruchom aktualizację jeszcze raz.', 'cleanup');
	if (/would be overwritten by merge|Please commit your changes or stash|untracked working tree files would be overwritten|CONFLICT|Not possible to fast-forward|have diverged|unmerged files/i.test(t)) return r('git', 'Kod na maszynie ma lokalne zmiany', 'Ktoś zmienił pliki serwera bezpośrednio na maszynie, więc git nie może pobrać nowej wersji. Panel może odłożyć te zmiany na bok (git stash: nic nie ginie, da się je przywrócić) i spróbować jeszcze raz.', 'git-stash');
	if (/signal: 9|SIGKILL|Killed|out of memory|Cannot allocate memory|memory allocation of/i.test(t)) return r('memory', 'Zabrakło pamięci RAM podczas kompilacji', 'Kompilacja na kilku rdzeniach naraz zużyła całą pamięć i system ją przerwał. Spróbuj „Zaktualizuj oszczędnie”: jeden rdzeń, dłużej, ale bez braku pamięci.', 'lowmem');
	if (/Could not resolve host|Failed to connect|Connection timed out|unable to access|Temporary failure in name resolution|network is unreachable|failed to download|spurious network error/i.test(t)) return r('network', 'Maszyna nie mogła połączyć się z internetem', 'Nie udało się pobrać kodu albo bibliotek. Zwykle to chwilowy problem z internetem na maszynie. Spróbuj ponownie za kilka minut.', 'retry');
	if (/cargo: command not found|rustc: command not found|requires rustc|is not supported by the following package|feature .* is required|edition2024/i.test(t)) return r('toolchain', 'Za stara wersja Rusta na maszynie', 'Nowa wersja serwera wymaga nowszego kompilatora Rust. Na maszynie trzeba raz zaktualizować Rusta (rustup update). Pokaż to koledze albo Claude’owi.', null);
	if (/Node(\.js)?\b.*(za stary|too old|nie znaleziono|not found|missing|brak)/i.test(t)) return r('node', 'Brak nowego Node.js na maszynie', 'Skrypt aktualizacji nie znalazł na maszynie wystarczająco nowego Node.js (program potrzebny do zbudowania strony serwera). Serwer działa dalej na starej wersji. Uruchom na maszynie jeszcze raz instalator serwera LisekMovie: sam doinstaluje brakujące programy.', null);
	if (/sudo: .*password|sudo: a terminal is required/i.test(t)) return r('sudo', 'Skrypt aktualizacji prosi o hasło sudo', 'update.sh woła sudo (git pull i budowanie jako root), a z panelu nikt nie wpisze hasła. Raz w folderze panelu uruchom „npm run host-setup” i „npm run host-setup -- --root”: wtedy panel aktualizuje serwer przez pomocnika root, bez hasła.', null);
	if (/Kopia bazy danych nie powiodła się|Database backup failed|Nie znaleziono pg_dump|pg_dump was not found/i.test(t)) return r('backup', 'Nie udało się zrobić kopii bazy przed aktualizacją', 'Skrypt najpierw robi kopię bazy danych, a gdy się nie uda, przerywa aktualizację, żeby nic nie zginęło. Serwer działa dalej na starej wersji. Najczęstsza przyczyna to brak miejsca w /var/backups albo brak programu pg_dump. Zobacz linie niżej.', 'cleanup');
	if (/Poprzednia wersja znowu działa|previous version is running again/i.test(t)) return r('rollback', 'Nowa wersja nie wystartowała, wróciła poprzednia', 'Skrypt zbudował nową wersję, ale nie uruchomiła się, więc sam przywrócił poprzednią. Serwer działa, dane są całe. Jeśli coś w aplikacjach nie działa, przywróć kopię bazy sprzed aktualizacji w Maszyna → Serwer → Kopie bazy. Wyślij fragment logu Claude’owi albo koledze.', null);
	if (/Poprzednia wersja też nie wystartowała|previous version did not start either/i.test(t)) return r('rollback-failed', 'Serwer nie działa: ani nowa, ani stara wersja nie wystartowała', 'To poważny błąd. Zobacz logi serwera (Maszyna → Logi). Kopia bazy sprzed aktualizacji jest w Maszyna → Serwer → Kopie bazy. Wyślij fragment logu Claude’owi albo koledze.', null);
	if (/Permission denied/i.test(t)) return r('permission', 'Brak uprawnień do plików', 'Skrypt nie mógł zapisać jakiegoś pliku. Zwykle to pliki utworzone kiedyś jako root w folderze serwera. Pokaż fragment logu niżej koledze albo Claude’owi.', null);
	if (/error(\[E\d+\])?:|could not compile|error: aborting/i.test(t)) return r('compile', 'Błąd kompilacji kodu serwera', 'Nowa wersja kodu się nie kompiluje. To błąd w kodzie, nie na maszynie: serwer dalej działa na starej wersji. Skopiuj fragment logu i wyślij go Claude’owi albo koledze.', null);
	return r('unknown', 'Nieznana przyczyna', 'Panel nie rozpoznał błędu. Zobacz ostatnie linie logu niżej albo skopiuj je i wyślij Claude’owi.', 'retry');
}

/** Plain-language names of common system services. */
export const UNIT_INFO = /** @type {Record<string, string>} */ ({
	'apt-daily': 'sprawdzanie aktualizacji systemu (codziennie)',
	'apt-daily-upgrade': 'automatyczna instalacja aktualizacji systemu',
	'unattended-upgrades': 'automatyczne aktualizacje bezpieczeństwa',
	'snapd': 'sklep z aplikacjami Snap',
	'fwupd': 'aktualizacje firmware (BIOS, dyski)',
	'fwupd-refresh': 'sprawdzanie aktualizacji firmware',
	'motd-news': 'wiadomości na ekranie logowania (niepotrzebne)',
	'systemd-networkd-wait-online': 'czekanie na sieć przy starcie',
	'NetworkManager-wait-online': 'czekanie na sieć przy starcie',
	'NetworkManager': 'połączenia sieciowe (Wi‑Fi, kabel)',
	'ModemManager': 'obsługa modemów GSM (zwykle niepotrzebna)',
	'cups': 'drukarki',
	'cups-browsed': 'wyszukiwanie drukarek w sieci',
	'bluetooth': 'Bluetooth',
	'wpa_supplicant': 'logowanie do Wi‑Fi',
	'plymouth-quit-wait': 'ekran ładowania systemu',
	'ufw': 'zapora sieciowa',
	'docker': 'kontenery Docker',
	'containerd': 'kontenery (silnik dla Dockera)',
	'logrotate': 'porządkowanie starych logów',
	'man-db': 'odświeżanie podręcznika poleceń',
	'e2scrub_reap': 'sprawdzanie systemu plików',
	'e2scrub_all': 'sprawdzanie systemu plików',
	'smartd': 'pilnowanie zdrowia dysku (SMART)',
	'thermald': 'pilnowanie temperatury procesora',
	'tlp': 'oszczędzanie energii laptopa',
	'ssh': 'zdalne logowanie (SSH), przez nie działa panel',
	'sshd': 'zdalne logowanie (SSH), przez nie działa panel',
	'cron': 'zadania uruchamiane o stałych porach',
	'rsyslog': 'zapis logów systemowych',
	'systemd-resolved': 'tłumaczenie nazw stron na adresy (DNS)',
	'systemd-timesyncd': 'synchronizacja zegara',
	'wg-quick@wg0': 'VPN WireGuard, przez który łączy się panel',
	'nginx': 'serwer WWW (nginx)',
	'caddy': 'serwer WWW (Caddy)',
	'postgresql': 'baza danych PostgreSQL',
	'tailscaled': 'VPN Tailscale',
	'lisekmovie-server': 'serwer LisekMovie',
	'lisek-server': 'serwer LisekMovie',
	'secureboot-db': 'aktualizacja kluczy Secure Boot',
	'update-notifier-download': 'pobieranie aktualizacji w tle',
	'sysstat-collect': 'zbieranie statystyk systemu',
	'grub-common': 'menu startowe systemu',
	'grub-initrd-fallback': 'menu startowe systemu'
});
/** @param {string} unit e.g. "fwupd-refresh.service" */
export function unitInfo(unit) {
	const base = String(unit).replace(/\.(service|timer|socket|mount)$/, '');
	return UNIT_INFO[base] ?? UNIT_INFO[base.replace(/@.*$/, '')] ?? null;
}

/** Cleanup items: what they are, whether they come back by themselves, and what removing them costs. */
export function cleanupInfo(/** @type {string} */ id) {
	const [kind, rel] = id.includes(':') ? [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)] : [id, ''];
	const I = /** @type {Record<string, {label: string, text: string, safe: boolean, root?: boolean}>} */ ({
		'cargo-dev': { label: `Pliki pośrednie kompilacji (${rel})`, text: 'Tymczasowe pliki z kompilacji (incremental, debug). Serwer działa bez nich; następna aktualizacja potrwa trochę dłużej.', safe: true },
		cargo: { label: `Cały folder kompilacji (${rel})`, text: 'Wszystko, co zbudował kompilator Rusta. Działający serwer się nie zmienia, ale następna aktualizacja zbuduje go od zera (na słabszej maszynie nawet 20–40 minut). Zwykle najwięcej miejsca.', safe: false },
		'cargo-registry': { label: 'Pobrane biblioteki Rusta (cache)', text: 'Kopie bibliotek pobranych przy kompilacji. Przy następnej aktualizacji pobiorą się ponownie z internetu.', safe: true },
		'user-cache': { label: 'Pamięć podręczna programów (~/.cache)', text: 'Pliki tymczasowe programów. Odtworzą się same, gdy będą potrzebne.', safe: true },
		trash: { label: 'Kosz', text: 'Pliki usunięte wcześniej do kosza. Po wyczyszczeniu nie da się ich odzyskać.', safe: false },
		journal: { label: 'Stare logi systemowe (dziennik)', text: 'Zostanie ostatnie 200 MB logów, starsze znikną.', safe: true, root: true },
		apt: { label: 'Pobrane paczki aktualizacji systemu', text: 'Instalatory już zainstalowanych aktualizacji. Niepotrzebne.', safe: true, root: true },
		autoremove: { label: 'Niepotrzebne paczki i stare jądra systemu', text: 'Paczki, których nic już nie używa, w tym stare wersje jądra. System zostawia bieżące i jedno zapasowe.', safe: true, root: true },
		oldlogs: { label: 'Stare, spakowane pliki logów', text: 'Archiwalne logi (.gz, .1). Bieżące zostają.', safe: true, root: true },
		crash: { label: 'Raporty awarii programów', text: 'Zrzuty po awariach programów. Przydają się tylko przy szukaniu błędów.', safe: true, root: true },
		snap: { label: 'Stare wersje aplikacji Snap', text: 'Snap trzyma poprzednie wersje aplikacji. Bieżące zostają.', safe: true, root: true },
		docker: { label: 'Nieużywane dane Dockera', text: 'Zatrzymane kontenery, nieużywane obrazy i sieci. Działające kontenery zostają.', safe: true, root: true }
	});
	return I[kind] ?? { label: id, text: '', safe: false };
}

/** Kind of a folder, for "what takes the space". @param {string} p @param {string} home */
export function folderKind(p, home = '/home') {
	if (/\/target(\/|$)|\/\.cargo|\/\.rustup/.test(p)) return 'build';
	if (/^\/var\/log/.test(p)) return 'logs';
	if (/^\/var\/cache|\/\.cache(\/|$)|^\/var\/lib\/apt/.test(p)) return 'cache';
	if (/^\/var\/lib\/docker|^\/var\/lib\/containerd/.test(p)) return 'docker';
	if (/^\/(usr|lib|lib64|bin|sbin|boot|snap|opt|etc)(\/|$)|^\/var\/lib\/snapd/.test(p)) return 'system';
	if (/backup|kopi/i.test(p)) return 'backup';
	if (/\/Trash(\/|$)/.test(p)) return 'trash';
	if (/lisek-file|\/media(\/|$)|^\/mnt|^\/srv|movies|filmy|seriale|series|music|muzyka|library|biblioteka/i.test(p)) return 'media';
	return 'other';
}

/**
 * When will the fullest disk run out, at the pace of the last hours? Least squares over the history.
 * @param {{t: number, diskUsed?: number|null, diskMount?: string|null}[]} h @param {{mount: string, avail: number}} disk
 * @returns {{days: number|null, perDay: number}|null} null = not enough data
 */
export function diskForecast(h, disk) {
	const pts = h.filter((p) => p.diskUsed != null && p.diskMount === disk.mount);
	if (pts.length < 30 || pts[pts.length - 1].t - pts[0].t < 3 * 3600e3) return null;
	const n = pts.length;
	const mx = pts.reduce((s, p) => s + p.t, 0) / n;
	const my = pts.reduce((s, p) => s + /** @type {number} */ (p.diskUsed), 0) / n;
	let num = 0;
	let den = 0;
	for (const p of pts) {
		num += (p.t - mx) * (/** @type {number} */ (p.diskUsed) - my);
		den += (p.t - mx) ** 2;
	}
	const perMs = den ? num / den : 0;
	const perDay = perMs * 86400e3;
	if (perDay <= 1e6) return { days: null, perDay };
	return { days: disk.avail / perDay, perDay };
}
