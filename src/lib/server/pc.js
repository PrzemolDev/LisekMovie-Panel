// The "Komputer" pages: the owner's own computers next to the server machine. The computer the panel runs on
// needs nothing installed: the panel starts its agent (deploy/pc-agent/lisek-pc.ps1 on Windows, the server
// machine's agent on Linux) as an ordinary program with the rights of the person who started the panel.
// The answers have the same shape as the server machine's, so both use the same charts and tiles.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { getSetting, setSetting } from './db.js';
import { rollup } from './metrics.js';
import { recordDevices } from './devices.js';
import { LIMITS, pathArg } from './host.js';
import { bytes } from '../format.js';
import { cleanEnv } from './pc-access.js';

const EVERY_MS = 60 * 1000;
const HISTORY = 24 * 60;
/** Below this much free space Windows itself starts to have trouble, whatever the percentage says. */
const LOW_BYTES = 15e9;
export const PC_LIMITS = { ...LIMITS, diskBad: 95 };

/** @typedef {{ cmd: string, args: string[] }} Agent */

/**
 * How to start the agent on this computer, or null when there is none for this system.
 * @param {NodeJS.ProcessEnv} env @param {string} platform @param {string} root @returns {Agent|null}
 */
export function localAgent(env = process.env, platform = process.platform, root = process.cwd()) {
	// Only for tests: a stand-in that answers like a Windows computer.
	if (env.PANEL_PC_AGENT) return { cmd: process.execPath, args: [env.PANEL_PC_AGENT] };
	if (env.PANEL_DOCKER === '1') return null;
	if (platform === 'win32') {
		const f = join(root, 'deploy/pc-agent/lisek-pc.ps1');
		return existsSync(f) ? { cmd: 'powershell.exe', args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f] } : null;
	}
	if (platform === 'linux') {
		const f = join(root, 'deploy/host-agent/lisek-host-agent.sh');
		return existsSync(f) ? { cmd: 'bash', args: [f] } : null;
	}
	return null;
}

/** ssh could not reach the computer at all. */
const AWAY = /timed out|No route to host|Network is unreachable|Host is down|Could not resolve|Connection refused|Connection closed|Connection reset|not responding/i;

/** The agent's refusal in plain words. @param {string} m */
export function explainPc(m) {
	const t = String(m || '');
	if (t === 'protected program') return 'Tego programu panel nie zamyka: bez niego Windows albo sam panel przestałby działać.';
	if (t === 'no such program') return 'Ten program już nie działa.';
	if (t === 'no rights') return 'Windows nie pozwolił zamknąć tego programu. Działa pewnie z uprawnieniami administratora, więc zamknij go w Menedżerze zadań.';
	if (t === 'unknown command') return 'Ten komputer nie umie jeszcze tego zrobić. Zaktualizuj na nim program panelu.';
	if (t === 'already planned') return 'Wyłączenie albo restart jest już zaplanowany.';
	if (t === 'nothing planned') return 'Nic nie było zaplanowane, więc nie ma czego odwoływać.';
	if (t === 'no screen') return 'Nie da się teraz zrobić zrzutu. Ekran jest pewnie zablokowany albo nikt nie jest zalogowany w Windows.';
	if (AWAY.test(t)) return 'Komputer nie odpowiada: jest wyłączony, uśpiony albo nie ma go w tej sieci.';
	if (/HOST IDENTIFICATION HAS CHANGED|Host key verification failed|host key is known/i.test(t)) return 'Pod tym adresem jest inny komputer niż ten, który podłączono. Jeśli to ten sam komputer po ponownej instalacji Windows, podłącz go jeszcze raz.';
	if (/Permission denied/i.test(t)) return 'Komputer nie wpuścił panelu. Uruchom na nim jeszcze raz komendę podłączania.';
	if (/ENOENT/.test(t)) return 'Na tym komputerze brakuje programu, którego panel do tego potrzebuje (PowerShell albo Klient OpenSSH).';
	return t.slice(0, 300) || 'Komputer nie odpowiedział.';
}

/** Disks worth a warning: nearly full by percentage, or with little space left on a disk big enough for it to matter. @param {any} d */
export function diskState(d) {
	const total = d.used + d.avail;
	const pct = total ? Math.round((d.used / total) * 100) : 0;
	const small = total < 40e9;
	const level = (small ? pct >= PC_LIMITS.diskBad : d.avail < LOW_BYTES / 3) ? 'bad' : (pct >= PC_LIMITS.disk && d.avail < 100e9) || (!small && d.avail < LOW_BYTES) ? 'warn' : 'ok';
	return { ...d, pct, level };
}

/**
 * Plain-language verdict about a computer.
 * @param {any} s @param {{ ok: boolean, error: string|null, off?: boolean, away?: boolean }} conn away: a computer that is simply switched off @param {string} name
 */
export function pcReport(s, conn, name) {
	/** @type {{level: 'ok'|'warn'|'bad'|'info', title: string, text: string, href?: string}[]} */
	const items = [];
	const none = { mem: null, disks: /** @type {any[]} */ ([]), temp: null };
	if (conn.off) return { level: /** @type {const} */ ('info'), items: [{ level: /** @type {const} */ ('info'), title: `${name}: rozłączony`, text: 'Panel nie pyta teraz tego komputera o nic. Kliknij „Połącz”, żeby znowu widzieć jego stan.' }], ...none };
	if (conn.away) return { level: /** @type {const} */ ('info'), items: [{ level: /** @type {const} */ ('info'), title: `${name} jest offline`, text: conn.error ?? '' }], ...none };
	if (!conn.ok || !s) return { level: /** @type {const} */ ('bad'), items: [{ level: conn.error ? /** @type {const} */ ('bad') : /** @type {const} */ ('info'), title: conn.error ? `${name}: brak połączenia` : `${name}: jeszcze sprawdzam`, text: conn.error || 'Pierwszy odczyt trwa kilka sekund.' }], ...none };
	const mem = s.mem?.total ? Math.round(((s.mem.total - s.mem.available) / s.mem.total) * 100) : null;
	const disks = (s.disks ?? []).map(diskState);
	const temp = (s.temps ?? []).reduce((/** @type {number|null} */ m, /** @type {any} */ t) => (t.c > 0 && t.c < 150 && (m == null || t.c > m) ? t.c : m), null);
	for (const d of s.drives ?? []) if (d.smart === false) items.push({ level: 'bad', title: `Dysk ${d.model || d.name} zgłasza problem`, text: 'Windows ostrzega, że ten dysk może się zepsuć. Zrób kopię ważnych plików już teraz.' });
	for (const d of disks) if (d.level !== 'ok') items.push({ level: d.level, title: `Dysk ${d.mount} ma mało wolnego miejsca (${bytes(d.avail)})`, text: 'Gdy miejsce się skończy, programy przestaną zapisywać pliki, a system się nie zaktualizuje. Usuń albo przenieś duże pliki.' });
	if (mem != null && mem >= LIMITS.mem) items.push({ level: 'warn', title: `Prawie cała pamięć RAM zajęta (${mem}%)`, text: 'Komputer może zwalniać. Zamknij programy, których nie używasz. Listę największych widać niżej.' });
	if (temp != null && temp >= LIMITS.temp) items.push({ level: temp >= LIMITS.tempBad ? 'bad' : 'warn', title: `Komputer jest gorący (${Math.round(temp)}°C)`, text: 'Sprawdź, czy otwory wentylacyjne nie są zasłonięte. Laptop postaw na twardej powierzchni.' });
	const bat = s.power?.batteries?.[0];
	if (s.power?.ac === false && bat?.percent != null && bat.percent <= 20) items.push({ level: 'warn', title: `Bateria się kończy (${bat.percent}%)`, text: 'Podłącz ładowarkę.' });
	if (s.cpu >= LIMITS.cpu) items.push({ level: 'info', title: `Procesor mocno obciążony (${Math.round(s.cpu)}%)`, text: 'Chwilowo to normalne, np. przy grze albo instalowaniu programów.' });
	if (s.system?.rebootRequired) items.push({ level: 'info', title: 'System czeka na ponowne uruchomienie', text: 'Zainstalował aktualizacje i dokończy je po restarcie.' });
	const level = items.some((i) => i.level === 'bad') ? 'bad' : items.some((i) => i.level === 'warn') ? 'warn' : 'ok';
	if (level === 'ok') items.unshift({ level: 'ok', title: `${name} działa normalnie`, text: 'Miejsca na dyskach i pamięci wystarcza. Nic nie wymaga uwagi.' });
	return { level: /** @type {'ok'|'warn'|'bad'} */ (level), items: items.sort((a, b) => RANK[a.level] - RANK[b.level]), mem, disks, temp };
}
const RANK = { bad: 0, warn: 1, ok: 2, info: 3 };

/** Run one command of an agent and read its one-line answer. @param {Agent} a @param {string[]} cmd @param {number} [timeoutMs] @param {string} [input] one line for the agent to read @returns {Promise<any>} */
export function askAgent(a, cmd, timeoutMs = 30000, input, spawnImpl = spawn) {
	return new Promise((resolve, reject) => {
		const p = spawnImpl(a.cmd, [...a.args, ...cmd], { stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'], windowsHide: true, env: cleanEnv() });
		p.stdin?.on('error', () => {}).end(input + '\n');
		/** @type {Buffer[]} */
		const out = [];
		let size = 0;
		let err = '';
		const t = setTimeout(() => {
			p.kill();
			reject(new Error('Komputer nie odpowiedział na czas.'));
		}, timeoutMs);
		p.stdout?.on('data', (/** @type {Buffer} */ d) => ((size += d.length) > 60e6 ? p.kill() : out.push(d)));
		p.stderr?.on('data', (d) => (err = (err + d).slice(-4000)));
		p.on('error', (e) => { clearTimeout(t); reject(new Error(explainPc(/** @type {any} */ (e).code ?? e.message))); });
		p.on('close', () => {
			clearTimeout(t);
			try {
				resolve(JSON.parse(Buffer.concat(out).toString('utf8').trim().split('\n').pop() ?? ''));
			} catch {
				reject(new Error(explainPc(err.trim().split('\n')[0])));
			}
		});
	});
}

/** The changing numbers, read only while a page shows them. @param {() => Agent|null} agent */
function createLive(agent) {
	/** @type {Set<(e: { type: 'sample'|'error', data: any }) => void>} */
	const subs = new Set();
	/** @type {import('node:child_process').ChildProcess|null} */
	let child = null;
	/** @type {NodeJS.Timeout|undefined} */
	let timer;
	const emit = (/** @type {any} */ e) => subs.forEach((f) => f(e));
	function start() {
		const a = agent();
		if (child || !a || !subs.size) return;
		let buf = '';
		const p = (child = spawn(a.cmd, [...a.args, 'live'], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, env: cleanEnv() }));
		p.stdout?.setEncoding('utf8').on('data', (d) => {
			buf += d;
			const lines = buf.split('\n');
			buf = lines.pop() ?? '';
			for (const l of lines) {
				try {
					const j = JSON.parse(l);
					emit(j.ok === false ? { type: 'error', data: explainPc(j.message) } : { type: 'sample', data: j });
				} catch {}
			}
		});
		p.on('error', () => {});
		p.on('close', () => {
			if (child !== p) return;
			child = null;
			if (!subs.size) return;
			emit({ type: 'error', data: 'Podgląd na żywo się przerwał. Łączę ponownie…' });
			timer = setTimeout(start, 5000);
			timer.unref?.();
		});
	}
	function stop() {
		clearTimeout(timer);
		const p = child;
		child = null;
		p?.kill();
	}
	return {
		/** @param {(e: { type: 'sample'|'error', data: any }) => void} f */
		subscribe(f) {
			subs.add(f);
			clearTimeout(timer);
			start();
			return () => {
				subs.delete(f);
				if (!subs.size) {
					clearTimeout(timer);
					// A reload of the page must not start a new PowerShell each time.
					timer = setTimeout(stop, 8000);
					timer.unref?.();
				}
			};
		},
		stop
	};
}

/**
 * Watches the computers once a minute, keeps their history and says when something needs attention.
 * @param {{ db: import('node:sqlite').DatabaseSync, notify?: (ev: any[]) => void, log?: (m: string) => void, env?: NodeJS.ProcessEnv, ask?: typeof askAgent, remotes?: ReturnType<typeof import('./pc-remote.js').createRemotes> }} o
 */
export function createPcs({ db, remotes, notify = () => {}, log = console.log, env = process.env, ask = askAgent }) {
	const agent = localAgent(env);
	/** @type {Set<() => void>} */
	const subs = new Set();
	/** @type {NodeJS.Timeout|undefined} */
	let timer;

	/** @param {string} id @param {string} fallback @param {() => Agent|null} how @param {boolean} [far] another computer, not the one the panel runs on */
	function makePc(id, fallback, how, far = false) {
		const st = { ok: false, error: /** @type {string|null} */ (null), okAt: /** @type {string|null} */ (null), checkedAt: /** @type {string|null} */ (null), status: /** @type {any} */ (null), failures: 0, away: false };
		/** @type {any[]} */
		let history = getSetting(db, `pc_history:${id}`, []);
		if (history.length) st.okAt = new Date(history[history.length - 1].t).toISOString();
		/** @type {Record<string, boolean>} */
		const said = getSetting(db, `pc_said:${id}`, {});
		let saves = 0;
		/** @type {Promise<any>|null} */
		let running = null;
		const off = () => getSetting(db, `pc_off:${id}`, false) === true;
		const name = () => getSetting(db, `pc_name:${id}`, '') || st.status?.hostname || fallback;
		const conn = () => ({ ok: st.ok, error: st.error, off: off(), away: st.away });

		function events() {
			const out = [];
			const n = name();
			const ev = (/** @type {string} */ level, /** @type {string} */ title, /** @type {string} */ text) => ({ kind: 'pc_warn', repo: '', label: n, title, text, url: '', level });
			const r = pcReport(st.status, conn(), n);
			/** @type {[string, boolean, () => any][]} */
			const checks = st.ok ? [
				...r.disks.map((/** @type {any} */ d) => /** @type {[string, boolean, () => any]} */ (['disk:' + d.mount, d.level !== 'ok', () => ev('warn', `💾 ${n}: na dysku ${d.mount} zostało ${bytes(d.avail)}`, 'Zrób miejsce, zanim się skończy.')])),
				['temp', r.temp != null && r.temp >= LIMITS.tempBad, () => ev('warn', `🔥 ${n}: ${Math.round(r.temp ?? 0)}°C`, 'Komputer się przegrzewa.')],
				['smart', (st.status.drives ?? []).some((/** @type {any} */ d) => d.smart === false), () => ev('bad', `💽 ${n}: dysk zgłasza problem`, 'Zrób kopię ważnych plików.')]
			] : [];
			// A computer that went away and came back: said once each way, after a few minutes, not at every blink of the Wi-Fi.
			const gone = (/** @type {string} */ level, /** @type {string} */ title, /** @type {string} */ text) => ({ ...ev(level, title, text), kind: 'pc_gone' });
			if (far && !st.ok && st.failures === 3 && st.okAt && !said.gone) {
				said.gone = true;
				out.push(gone('warn', `💻 ${n} zniknął z sieci`, st.error ?? ''));
			} else if (st.ok && said.gone) {
				delete said.gone;
				out.push(gone('ok', `💻 ${n} jest znowu online`, ''));
			}
			for (const [key, on, make] of checks) {
				if (on && !said[key]) out.push(make());
				if (on) said[key] = true;
				else delete said[key];
			}
			setSetting(db, `pc_said:${id}`, said);
			return out;
		}

		async function look() {
			const a = how();
			if (!a || off()) return st;
			try {
				const s = await ask(a, ['status']).catch((/** @type {Error} */ e) => {
					// The very first sign-in to a Windows computer sets the account up and may end without a word.
					if (far && e.message === explainPc('')) return ask(a, ['status']);
					throw e;
				});
				if (s?.ok === false) throw new Error(explainPc(s.message));
				if (!s || s.agent == null) throw new Error('Komputer odpowiedział czymś nieznanym.');
				Object.assign(st, { ok: true, away: false, error: null, status: s, failures: 0, okAt: new Date().toISOString() });
				const now = Date.now();
				const r = pcReport(s, conn(), name());
				const prev = history.at(-1);
				const sec = prev?.net && s.net ? (now - prev.t) / 1000 : 0;
				const speed = (/** @type {'rx'|'tx'} */ k) => s.speed?.[k] ?? (sec > 0 && s.net[k] >= prev.net[k] ? Math.round((s.net[k] - prev.net[k]) / sec) : null);
				const full = [...r.disks].sort((x, y) => y.pct - x.pct)[0];
				history.push({ t: now, cpu: s.cpu, mem: r.mem, temp: r.temp, rx: speed('rx'), tx: speed('tx'), gpu: s.gpus?.[0]?.busy ?? null, disk: full?.pct ?? null, net: s.net });
				if (prev) delete prev.net;
				history = history.filter((h) => h.t > now - HISTORY * 60000).slice(-HISTORY);
				try {
					rollup(db, history, now, id);
					recordDevices(db, s, now);
				} catch (e) {
					log('pc metrics: ' + /** @type {Error} */ (e).message);
				}
			} catch (e) {
				st.ok = false;
				st.error = /** @type {Error} */ (e).message;
				st.away = far && (st.error === explainPc('timed out') || st.error === 'Komputer nie odpowiedział na czas.');
				if (++st.failures === 1) log(`${name()}: ${st.error}`);
			}
			st.checkedAt = new Date().toISOString();
			const ev = events();
			if (ev.length) notify(ev);
			if (++saves % 5 === 1) setSetting(db, `pc_history:${id}`, history);
			subs.forEach((f) => f());
			return st;
		}

		return {
			id,
			far,
			live: createLive(how),
			name,
			/** Two pages asking at once share one reading. */
			check: () => (running ??= look().finally(() => (running = null))),
			history: () => history,
			get: () => ({ id, name: name(), off: off(), ...st }),
			report: () => pcReport(st.status, conn(), name()),
			/** @param {boolean} on */
			connect(on) {
				setSetting(db, `pc_off:${id}`, !on);
				if (!on) {
					st.ok = false;
					st.away = false;
					st.error = null;
				}
			},
			/** @param {string[]} cmd @param {number} [timeoutMs] @param {string} [input] */
			async run(cmd, timeoutMs, input) {
				const a = how();
				if (!a) throw new Error('Tego komputera panel nie umie obsłużyć.');
				return ask(a, cmd, timeoutMs, input);
			},
			/** @param {string} program */
			kill(program) { return this.run(['kill', pathArg(program)]); },
			/** One of the agent's jobs; its refusal comes back as an error in plain words. @param {string} verb @param {string} [what] @param {number} [timeoutMs] */
			async job(verb, what, timeoutMs = 60000) {
				const r = await this.run(what ? [verb, pathArg(what)] : [verb], timeoutMs);
				if (!r?.ok) throw new Error(explainPc(r?.message));
				return r;
			}
		};
	}

	/** @type {ReturnType<typeof makePc>[]} */
	const list = agent ? [makePc('local', hostname() || 'Ten komputer', () => agent)] : [];
	const remote = (/** @type {{ id: string, name: string }} */ r) => makePc(r.id, r.name, () => remotes?.agent(r.id) ?? null, true);
	for (const r of remotes?.list() ?? []) list.push(remote(r));
	const checkAll = () => list.forEach((p) => p.check().catch(() => {}));
	return {
		list: () => list,
		/** @param {string} id */
		find: (id) => list.find((p) => p.id === id) ?? null,
		/** Another computer from now on (or the same one at a new address). @param {{ id: string, name: string }} r */
		add(r) {
			const old = list.findIndex((p) => p.id === r.id);
			if (old >= 0) list.splice(old, 1)[0].live.stop();
			const p = remote(r);
			list.push(p);
			return p;
		},
		/** @param {string} id */
		remove(id) {
			const at = list.findIndex((p) => p.id === id && p.far);
			if (at < 0) return;
			list.splice(at, 1)[0].live.stop();
			for (const k of ['history', 'said', 'off', 'name']) db.prepare('DELETE FROM settings WHERE key = ?').run(`pc_${k}:${id}`);
			db.prepare('DELETE FROM pc_metrics WHERE pc = ?').run(id);
		},
		/** The system of the computer the panel runs on, for what only Windows can do. */
		windows: env.PANEL_PC_AGENT ? true : process.platform === 'win32',
		start() {
			checkAll();
			timer = setInterval(checkAll, EVERY_MS);
			timer.unref?.();
		},
		stop() {
			clearInterval(timer);
			list.forEach((p) => p.live.stop());
		},
		/** @param {() => void} f */
		subscribe(f) {
			subs.add(f);
			return () => void subs.delete(f);
		}
	};
}
