// The machine that runs the LisekMovie server: CPU, RAM, disk, temperatures, the service, updates.
// The panel connects with SSH and a key that may run only deploy/host-agent/lisek-host-agent.sh
// (authorized_keys "command=...,restrict"), so the key can't open a shell on that machine.
// Set up once with `npm run host-setup`. Nothing here stores or asks for a password.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { getSetting, setSetting } from './db.js';

const EVERY_MS = 60 * 1000;
const HISTORY = 24 * 60; // one point a minute, 24 hours
/** Agent version this panel ships (deploy/host-agent/lisek-host-agent.sh). */
export const AGENT_VERSION = 3;
export const VERBS = ['status', 'logs', 'update-log', 'restart', 'update', 'version', 'live', 'follow-logs', 'follow-update'];

/** Limits for warnings. */
export const LIMITS = { cpu: 90, mem: 90, disk: 90, temp: 85, tempBad: 95 };

/** What each action does, in plain words (confirmation and audit log). */
export const HOST_ACTIONS = {
	restart: { label: 'Uruchom serwer ponownie', confirm: 'Serwer LisekMovie wyłączy się i włączy od nowa. Trwa to kilka sekund; kto teraz ogląda, zobaczy krótką przerwę.' },
	update: { label: 'Zaktualizuj serwer', confirm: 'Maszyna pobierze najnowszy kod serwera i zbuduje go od nowa (skrypt update.sh). Na tym laptopie to może trwać kilkanaście minut i mocno go obciąży. Postęp widać niżej.' }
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
	if (/REMOTE HOST IDENTIFICATION HAS CHANGED|Host key verification failed/i.test(e)) return 'Maszyna przedstawia się innym kluczem niż wcześniej. To może być przeinstalowany system albo ktoś podszywający się pod nią. Panel się nie połączy, dopóki nie usuniesz pliku data/host_known_hosts (zrób to tylko, gdy wiesz, że maszynę przeinstalowano).';
	if (/Permission denied/i.test(e)) return 'Maszyna nie wpuściła klucza panelu. Uruchom jeszcze raz „npm run host-setup” (zapyta raz o hasło do maszyny).';
	if (/(Identity file|no such identity|Load key).*(No such file|not accessible|invalid format)|No such file or directory/i.test(e)) return 'Brak klucza panelu (data/host_key). Uruchom „npm run host-setup”.';
	if (/timed out|No route to host|Network is unreachable|Could not resolve|Connection refused|Connection closed|Connection reset/i.test(e)) return 'Brak połączenia z maszyną: jest wyłączona, nie ma sieci albo na tym komputerze nie działa WireGuard.';
	if (code === 2 || /unknown command/.test(e)) return 'Agent na maszynie nie zna tego polecenia. Zaktualizuj go: „npm run host-setup”.';
	return e.trim().split('\n').pop()?.slice(0, 300) || `ssh zakończył się kodem ${code}`;
}

/**
 * Run one verb through ssh. Resolves with parsed JSON or rejects with a readable Error.
 * @param {ReturnType<typeof hostConfig>} c @param {string} verb
 * @returns {Promise<any>}
 */
export function sshRun(c, verb, timeoutMs = 25000) {
	return new Promise((resolve, reject) => {
		if (!VERBS.includes(verb)) return reject(new Error('Nieznane polecenie'));
		if (!existsSync(c.key)) return reject(new Error(explainSsh('No such file or directory', 255)));
		let out = '';
		let err = '';
		let done = false;
		const p = spawn('ssh', sshArgs(c, verb), { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
		const t = setTimeout(() => {
			if (done) return;
			done = true;
			p.kill();
			reject(new Error(explainSsh('timed out', null)));
		}, timeoutMs);
		p.stdout.on('data', (d) => (out += d).length > 1_000_000 && p.kill());
		p.stderr.on('data', (d) => (err += d).length > 100_000 && p.kill());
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
 * @param {any} s status from the agent @param {{ok: boolean, error: string|null}} conn
 */
export function hostReport(s, conn) {
	/** @type {{level: 'ok'|'warn'|'bad'|'info', title: string, text: string}[]} */
	const items = [];
	if (!conn.ok) {
		items.push({ level: 'bad', title: 'Brak połączenia z maszyną', text: conn.error || 'Jeszcze sprawdzam…' });
		return { level: /** @type {const} */ ('bad'), items, mem: null, disks: [], temp: null, gpu: null };
	}
	const mem = s.mem?.total ? Math.round(((s.mem.total - s.mem.available) / s.mem.total) * 100) : null;
	const swap = s.mem?.swapTotal ? Math.round(((s.mem.swapTotal - s.mem.swapFree) / s.mem.swapTotal) * 100) : 0;
	const disks = (s.disks || []).map((/** @type {any} */ d) => ({ ...d, pct: d.size ? Math.round((d.used / (d.used + d.avail)) * 100) : 0 }));
	const cpuTemps = (s.temps || []).filter((/** @type {any} */ t) => /coretemp|k10temp|zenpower|cpu|x86_pkg/i.test(t.chip + t.label));
	const temp = (cpuTemps.length ? cpuTemps : s.temps || []).reduce((/** @type {number|null} */ m, /** @type {any} */ t) => (t.c > 0 && t.c < 150 && (m == null || t.c > m) ? t.c : m), null);
	const sv = s.service || {};
	if (!sv.running) items.push({ level: 'bad', title: 'Serwer LisekMovie nie działa', text: sv.manager === 'none' && !sv.pid ? `Nie widać procesu ${sv.name}. Aplikacje nie połączą się z serwerem. Spróbuj „Uruchom serwer ponownie” albo zajrzyj w dziennik.` : `Usługa ${sv.name} ma stan „${sv.state || 'nieznany'}”. Aplikacje nie połączą się z serwerem.` });
	if (s.update?.state === 'running') items.push({ level: 'info', title: 'Trwa aktualizacja serwera', text: 'Maszyna buduje nową wersję. Do końca może być wolniejsza.' });
	else if (s.update?.state === 'done' && s.update.exit !== 0 && s.update.finished && Date.now() / 1000 - s.update.finished < 86400 * 3) items.push({ level: 'warn', title: 'Ostatnia aktualizacja się nie udała', text: `Skrypt zakończył się kodem ${s.update.exit}. Szczegóły w „Dzienniku aktualizacji” niżej.` });
	for (const d of disks) if (d.pct >= LIMITS.disk) items.push({ level: d.pct >= 97 ? 'bad' : 'warn', title: `Dysk ${d.mount} prawie pełny (${d.pct}%)`, text: 'Gdy miejsce się skończy, serwer nie zapisze postępu oglądania ani nowych plików. Usuń niepotrzebne pliki albo dołóż dysk.' });
	if (mem != null && mem >= LIMITS.mem) items.push({ level: 'warn', title: `Prawie cała pamięć RAM zajęta (${mem}%)`, text: swap > 50 ? 'Maszyna używa też pliku wymiany, więc zwalnia. Pomaga ponowne uruchomienie serwera albo więcej RAM.' : 'Jeśli to trwa długo, serwer może zwalniać.' });
	if (temp != null && temp >= LIMITS.temp) items.push({ level: temp >= LIMITS.tempBad ? 'bad' : 'warn', title: `Procesor gorący (${Math.round(temp)}°C)`, text: 'Laptop może zwalniać, żeby się nie przegrzać. Sprawdź, czy wentylator nie jest zakurzony i czy kratki nie są zasłonięte.' });
	if (s.cpu >= LIMITS.cpu) items.push({ level: 'info', title: `Procesor mocno obciążony (${Math.round(s.cpu)}%)`, text: 'Zwykle to transkodowanie filmu albo aktualizacja. Chwilowo to normalne.' });
	const sy = s.system || {};
	if (sy.failedUnits > 0) items.push({ level: 'warn', title: `Usługi systemowe z błędem: ${sy.failedUnits}`, text: 'Któraś usługa na maszynie się wyłączyła z błędem. Szczegóły: na maszynie polecenie systemctl --failed.' });
	if (sy.securityUpdates > 0) items.push({ level: 'warn', title: `Poprawki bezpieczeństwa systemu czekają: ${sy.securityUpdates}`, text: 'System maszyny ma do zainstalowania poprawki bezpieczeństwa (sudo apt upgrade).' });
	if (sy.rebootRequired) items.push({ level: 'info', title: 'System prosi o ponowne uruchomienie', text: 'Po aktualizacji systemu maszyna powinna zostać kiedyś uruchomiona ponownie. Najlepiej, gdy nikt nie ogląda.' });
	if (s.batteryHealth?.percent != null && s.batteryHealth.percent < 50) items.push({ level: 'info', title: `Bateria zużyta (${s.batteryHealth.percent}% pierwotnej pojemności)`, text: 'Przy zaniku prądu laptop wytrzyma krócej. Dla serwera to zwykle bez znaczenia.' });
	if ((s.agent ?? 0) < AGENT_VERSION) items.push({ level: 'info', title: 'Agent na maszynie jest starszy niż panel', text: 'Uruchom „npm run host-setup”, żeby panel widział wszystkie dane (np. kartę graficzną).' });
	const bat = s.power?.batteries?.[0];
	if (s.power?.ac === false) items.push({ level: 'warn', title: 'Laptop działa na baterii', text: `Ładowarka jest odłączona${bat ? `, bateria ma ${bat.percent}%` : ''}. Gdy bateria się wyczerpie, serwer się wyłączy.` });
	const level = items.some((i) => i.level === 'bad') ? 'bad' : items.some((i) => i.level === 'warn') ? 'warn' : 'ok';
	if (!items.length) items.push({ level: 'ok', title: 'Maszyna i serwer działają normalnie', text: 'Nic nie wymaga uwagi.' });
	const gpu = s.gpus?.[0] ?? null;
	return { level: /** @type {'ok'|'warn'|'bad'} */ (level), items, mem, swap, disks, temp, gpu };
}

/**
 * Background watcher: asks the machine once a minute, keeps 24 h of history, raises notifications.
 * @param {{ db: import('node:sqlite').DatabaseSync, dataDir: string, run?: typeof sshRun, notify?: (events: any[]) => void, log?: (m: string) => void, env?: NodeJS.ProcessEnv }} deps
 */
export function createHostMonitor({ db, dataDir, run = sshRun, notify = () => {}, log = console.log, env = process.env }) {
	const cfg = hostConfig(dataDir, env);
	/** @type {{ok: boolean, error: string|null, checkedAt: string|null, status: any, failures: number}} */
	const st = { ok: false, error: null, checkedAt: null, status: null, failures: 0 };
	/** @type {{t: number, cpu: number, mem: number|null, temp: number|null, rx: number|null, tx: number|null, load: number, gpu?: number|null}[]} */
	let history = getSetting(db, 'host_history', []);
	/** @type {Set<(s: any) => void>} */
	const subs = new Set();
	/** What was already announced, so one problem gives one message. */
	const alerted = getSetting(db, 'host_alerted', /** @type {Record<string, boolean>} */ ({}));
	/** @type {any} */
	let prevNet = null;
	/** @type {NodeJS.Timeout|undefined} */
	let timer;
	let saveCount = 0;

	/** @param {string} key @param {boolean} on @param {() => any} make @param {() => any} [fixed] */
	function edge(key, on, make, fixed) {
		if (on && !alerted[key]) {
			alerted[key] = true;
			return [make()];
		}
		if (!on && alerted[key]) {
			delete alerted[key];
			return fixed ? [fixed()] : [];
		}
		return [];
	}

	function events() {
		const name = cfg.name || st.status?.hostname || 'maszyna serwera';
		const ev = (/** @type {string} */ kind, /** @type {string} */ level, /** @type {string} */ title, /** @type {string} */ text) => ({ kind, repo: '', label: name, title, text, url: '', level });
		/** @type {any[]} */
		const out = [];
		out.push(...edge('down', st.failures >= 3, () => ev('host_down', 'bad', `🔌 ${name}: brak połączenia`, st.error || ''), () => ev('host_down', 'ok', `✅ ${name}: połączenie wróciło`, '')));
		if (st.ok) {
			const s = st.status;
			const r = hostReport(s, st);
			out.push(...edge('service', !s.service?.running, () => ev('host_service', 'bad', `❌ ${name}: serwer LisekMovie nie działa`, `Usługa ${s.service?.name}: ${s.service?.state || 'brak procesu'}.`), () => ev('host_service', 'ok', `✅ ${name}: serwer LisekMovie znowu działa`, '')));
			for (const d of r.disks) out.push(...edge('disk:' + d.mount, d.pct >= LIMITS.disk, () => ev('host_warn', 'warn', `💾 ${name}: dysk ${d.mount} zajęty w ${d.pct}%`, 'Zostało mało miejsca.')));
			out.push(...edge('temp', r.temp != null && r.temp >= LIMITS.tempBad, () => ev('host_warn', 'warn', `🔥 ${name}: procesor ma ${Math.round(/** @type {number} */ (r.temp))}°C`, 'Laptop się przegrzewa.')));
			out.push(...edge('battery', s.power?.ac === false, () => ev('host_warn', 'warn', `🔋 ${name}: działa na baterii`, 'Ładowarka odłączona.'), () => ev('host_warn', 'ok', `🔌 ${name}: ładowarka znowu podłączona`, '')));
			out.push(...edge('update', s.update?.state === 'done' && s.update.exit !== 0, () => ev('host_warn', 'warn', `⚠️ ${name}: aktualizacja serwera nie udała się`, `Kod wyjścia ${s.update.exit}.`)));
		}
		return out;
	}

	async function check() {
		if (!cfg.configured) return st;
		try {
			const s = await run(cfg, 'status');
			if (!s || typeof s !== 'object' || s.agent == null) throw new Error('Agent na maszynie odpowiedział czymś nieznanym.');
			st.status = s;
			st.ok = true;
			st.error = null;
			st.failures = 0;
			const r = hostReport(s, st);
			const now = Date.now();
			let rx = null;
			let tx = null;
			if (prevNet && s.net && s.time > prevNet.time && s.net.rx >= prevNet.rx) {
				rx = Math.round((s.net.rx - prevNet.rx) / (s.time - prevNet.time));
				tx = Math.round((s.net.tx - prevNet.tx) / (s.time - prevNet.time));
			}
			prevNet = s.net ? { ...s.net, time: s.time } : null;
			history.push({ t: now, cpu: s.cpu, mem: r.mem, temp: r.temp, rx, tx, load: s.load?.[0] ?? 0, gpu: r.gpu?.busy ?? null });
			history = history.filter((h) => h.t > now - HISTORY * 60000).slice(-HISTORY);
		} catch (e) {
			st.ok = false;
			st.failures++;
			st.error = /** @type {Error} */ (e).message;
			if (st.failures === 1) log('host: ' + st.error);
		}
		st.checkedAt = new Date().toISOString();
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
		update: createStream(cfg, 'follow-update', { keep: 400, log })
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
		get: () => ({ configured: cfg.configured, target: cfg.target, name: cfg.name, keyExists: existsSync(cfg.key), ...st }),
		history: () => history,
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
		/** @param {keyof typeof HOST_ACTIONS} action */
		async act(action) {
			if (!(action in HOST_ACTIONS)) throw new Error('Nieznana akcja');
			const r = await run(cfg, action, action === 'restart' ? 60000 : 25000);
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
			log(`host ${verb}: ${error}`);
			clearTimeout(retryTimer);
			retryTimer = setTimeout(start, retryMs);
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

/** Agent's refusal in plain words. @param {string} msg */
export function explainAgent(msg) {
	const m = String(msg || '');
	if (m.startsWith('no-sudo')) return 'Agent nie może zrestartować usługi systemowej bez hasła. Na maszynie trzeba raz zezwolić na to jedno polecenie (instrukcja: docs/HOST-MONITOR.md, „Restart”).';
	if (m.startsWith('no-service')) return 'Na maszynie nie ma usługi systemd dla serwera, więc agent nie wie, jak go zrestartować. Ustaw RESTART_CMD w ~/.lisek-panel/agent.conf (docs/HOST-MONITOR.md).';
	if (m === 'already-running') return 'Aktualizacja już trwa.';
	return m;
}
