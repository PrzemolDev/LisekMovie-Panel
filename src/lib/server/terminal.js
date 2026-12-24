// Etap 4: terminal in the browser. Off unless PANEL_TERMINAL=1 and `npm run host-setup -- --terminal`
// put the terminal key (data/host_term_key) on the machine. Administrator only, opened with password + 2FA,
// one session per user, with an idle limit and a hard time limit. Every session is recorded in
// data/terminal/ (what was typed and what came back) and every typed line goes to the audit log.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { sshArgs } from './host.js';

/** @typedef {{ id: string, userId: number, user: string, started: number, ends: number, last: number, child: import('node:child_process').ChildProcess, out: Buffer[], outBytes: number, listeners: Set<(ev: string, data: any) => void>, log: import('node:fs').WriteStream, file: string, line: string, secret: boolean, closed: string|null, cols: number, rows: number, place: string, guess: boolean }} Session */

/** The end of the output looks like a password prompt (sudo, su, ssh): the next line is not recorded. */
export const PASSWORD_PROMPT = /(password|passphrase|hasło)[^\n]{0,80}:\s*$/i;

export const TERM_OUT_KEEP = 256 * 1024;

/** Recordings hold everything the screen showed, so they are not kept for ever. */
export const RECORDING_DAYS = 90;
const RECORDING = /^\d{8}-\d{6}-[A-Za-z0-9._-]+\.jsonl$/;

/** @param {NodeJS.ProcessEnv} env */
export function terminalSettings(env = process.env) {
	const n = (/** @type {string|undefined} */ v, /** @type {number} */ d, /** @type {number} */ lo, /** @type {number} */ hi) => Math.min(hi, Math.max(lo, Number(v) || d));
	return {
		enabled: env.PANEL_TERMINAL === '1',
		minutes: n(env.PANEL_TERMINAL_MINUTES, 15, 1, 120),
		idleMinutes: n(env.PANEL_TERMINAL_IDLE_MINUTES, 5, 1, 60)
	};
}

/**
 * What a typed line looks like after the keys that edit it (backspace, Ctrl+U, Ctrl+W) and with
 * escape sequences (arrows) dropped. Used for the audit log, so it is a good guess, not a recording:
 * the recording in data/terminal/ has every key.
 * @param {string} line @param {string} input @returns {{ line: string, done: string[] }}
 */
export function typeKeys(line, input) {
	const done = [];
	let s = line;
	for (let i = 0; i < input.length; i++) {
		const c = input[i];
		if (c === '\x1b') {
			// ESC [ ... final byte, or ESC O x, or ESC x
			if (input[i + 1] === '[') {
				i += 2;
				while (i < input.length && !/[@-~]/.test(input[i])) i++;
			} else i++;
			continue;
		}
		if (c === '\r' || c === '\n') {
			if (s.trim()) done.push(s.trim());
			s = '';
		} else if (c === '\x7f' || c === '\b') s = s.slice(0, -1);
		else if (c === '\x15') s = '';
		else if (c === '\x17') s = s.replace(/\S*\s*$/, '');
		else if (c === '\x03') {
			if (s.trim()) done.push(s.trim() + ' ^C');
			s = '';
		} else if (c === '\t') s += ' ';
		else if (c >= ' ') s += c;
	}
	return { line: s.slice(-2000), done };
}

/** Text of a recording without colours and cursor moves, for reading. @param {string} raw */
export const plainText = (raw) =>
	raw
		.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '')
		.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
		.replace(/\x1b[()][A-Za-z0-9]|\x1b[=>78NOMDEHc]/g, '')
		.replace(/\r\n/g, '\n')
		.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');

/**
 * On the server machine the shell comes over SSH; `local` opens one on the owner's computer instead.
 * @param {{ dataDir: string, config: ReturnType<typeof import('./host.js').hostConfig>, audit: (who: string, action: string, target: string, result: string) => void, spawnImpl?: typeof spawn, env?: NodeJS.ProcessEnv, now?: () => number,
 *   local?: { folder: string, minutes: number, idleMinutes: number, start: (cols: number, rows: number, what: string) => any } }} o
 */
export function createTerminals({ dataDir, config, audit, spawnImpl = spawn, env = process.env, now = Date.now, local }) {
	const dir = join(dataDir, local?.folder ?? 'terminal');
	const key = join(dataDir, 'host_term_key');
	/** @type {Map<string, Session>} */
	const sessions = new Map();
	const target = () => config.name || config.target;

	/** Deletes recordings last written to more than RECORDING_DAYS ago; other files in the folder stay. */
	function tidy() {
		if (!existsSync(dir)) return;
		for (const f of readdirSync(dir)) {
			if (!RECORDING.test(f)) continue;
			// One file that cannot be deleted must not stop the panel.
			try {
				if (now() - statSync(join(dir, f)).mtimeMs > RECORDING_DAYS * 864e5) rmSync(join(dir, f));
			} catch (e) {
				console.error('[terminal]', /** @type {Error} */ (e).message);
			}
		}
	}
	tidy();
	const daily = setInterval(tidy, 864e5);
	daily.unref?.();

	const timer = setInterval(() => {
		const st = local ?? terminalSettings(env);
		for (const s of sessions.values()) {
			if (now() >= s.ends) close(s, 'koniec czasu');
			else if (now() - s.last >= st.idleMinutes * 60000) close(s, 'bezczynność');
		}
	}, 5000);
	timer.unref?.();

	/** @param {Session} s @param {string} ev @param {any} data */
	function emit(s, ev, data) {
		for (const l of s.listeners) l(ev, data);
	}

	/** @param {Session} s @param {string} why */
	function close(s, why) {
		if (s.closed) return;
		s.closed = why;
		try {
			s.child.kill('SIGTERM');
		} catch {}
		setTimeout(() => {
			try {
				s.child.kill('SIGKILL');
			} catch {}
		}, 3000).unref?.();
		s.log.write(JSON.stringify({ t: now(), end: why }) + '\n');
		s.log.end();
		audit(s.user, 'Terminal: koniec', s.place, `${why}, ${Math.round((now() - s.started) / 60000)} min`);
		emit(s, 'end', { why });
		sessions.delete(s.id);
	}

	return {
		/** Ready on this computer? (the machine side is checked when a session opens) */
		ready() {
			const st = terminalSettings(env);
			return { enabled: st.enabled, key: existsSync(key), configured: config.configured, minutes: st.minutes, idleMinutes: st.idleMinutes };
		},
		/** @param {number} userId */
		forUser(userId) {
			return [...sessions.values()].find((s) => s.userId === userId) ?? null;
		},
		/** @param {string} id @param {number} userId */
		get(id, userId) {
			const s = sessions.get(id);
			return s && s.userId === userId ? s : null;
		},
		/** @param {{ id: number, name: string }} user @param {number} cols @param {number} rows @param {{ name: string, shell: string }} [where] */
		open(user, cols, rows, where) {
			const old = this.forUser(user.id);
			if (old) close(old, 'otwarto nową sesję');
			const st = local ?? terminalSettings(env);
			mkdirSync(dir, { recursive: true, mode: 0o700 });
			const id = randomBytes(16).toString('hex');
			const started = now();
			const stamp = new Date(started).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
			const file = `${stamp}-${user.name.replace(/[^A-Za-z0-9._-]/g, '_')}.jsonl`;
			const c = Math.min(400, Math.max(20, cols | 0)), r = Math.min(200, Math.max(5, rows | 0));
			const args = () => sshArgs({ ...config, key }, `term ${c} ${r}`).map((a) => (a === '-T' ? '-tt' : a));
			const child = /** @type {import('node:child_process').ChildProcess} */ (local ? local.start(c, r, where?.shell ?? '') : spawnImpl('ssh', args(), { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }));
			const log = createWriteStream(join(dir, file), { flags: 'a', mode: 0o600 });
			/** @type {Session} */
			const s = { id, userId: user.id, user: user.name, started, ends: started + st.minutes * 60000, last: started, child, out: [], outBytes: 0, listeners: new Set(), log, file, line: '', secret: false, closed: null, cols: c, rows: r, place: where?.name ?? target(), guess: false };
			let tail = '';
			sessions.set(id, s);
			log.write(JSON.stringify({ t: started, start: user.name, machine: s.place, cols: c, rows: r }) + '\n');
			audit(user.name, 'Terminal: start', s.place, `ok (limit ${st.minutes} min)`);
			const onOut = (/** @type {Buffer} */ b) => {
				if (s.closed) return; // the last words of a shell that is being closed
				s.out.push(b);
				s.outBytes += b.length;
				while (s.outBytes > TERM_OUT_KEEP && s.out.length > 1) s.outBytes -= /** @type {Buffer} */ (s.out.shift()).length;
				const text = b.toString('utf8');
				tail = plainText(tail + text).slice(-200);
				if (PASSWORD_PROMPT.test(tail)) s.secret = true;
				log.write(JSON.stringify({ t: now(), o: text }) + '\n');
				// On the owner's computer a long download is work, not an open terminal somebody forgot.
				if (local) s.last = now();
				emit(s, 'out', b.toString('base64'));
			};
			child.stdout?.on('data', onOut);
			child.stderr?.on('data', onOut);
			child.on('error', (e) => onOut(Buffer.from(`\r\n${e.message}\r\n`)));
			child.on('close', (code) => close(s, code === 0 ? 'zamknięto powłokę' : `połączenie przerwane (kod ${code})`));
			return s;
		},
		/** @param {Session} s @param {string} data */
		input(s, data) {
			if (s.closed) return false;
			s.last = now();
			if (s.secret) {
				// A password: sent to the machine, never written down. Enter or Ctrl+C ends it.
				s.log.write(JSON.stringify({ t: s.last, i: '(ukryte)' }) + '\n');
				if (/[\r\n\x03]/.test(data)) {
					s.secret = false;
					s.line = '';
					audit(s.user, 'Terminal: wpisano', s.place, '(hasło, nie zapisane)');
				}
			} else {
				s.log.write(JSON.stringify({ t: s.last, i: data }) + '\n');
				const k = typeKeys(s.line, data);
				s.line = k.line;
				// Arrow up brings back an older command and Tab completes a name: the shell knows the rest, the panel does not.
				if (/\x1b(\[|O)[ABCD]|\t/.test(data)) s.guess = true;
				const more = s.guess ? ' (z historii albo dokończone Tabem; dokładnie w zapisie sesji)' : '';
				for (const l of k.done) audit(s.user, 'Terminal: wpisano', s.place, l.slice(0, 500) + more);
				if (/[\r\n]/.test(data)) {
					if (more && !k.done.length) audit(s.user, 'Terminal: wpisano', s.place, more.trim());
					s.guess = false;
				}
			}
			s.child.stdin?.write(data);
			return true;
		},
		/** A new window size, where the shell can take one. @param {Session} s @param {number} cols @param {number} rows */
		resize(s, cols, rows) {
			s.cols = Math.min(400, Math.max(20, cols | 0));
			s.rows = Math.min(200, Math.max(5, rows | 0));
			/** @type {any} */ (s.child).resize?.(s.cols, s.rows);
		},
		/** @param {Session} s */
		history(s) {
			return Buffer.concat(s.out).toString('base64');
		},
		close,
		/** @param {string} why */
		closeAll(why) {
			for (const s of sessions.values()) close(s, why);
		},
		/** Recorded sessions, newest first. */
		recordings() {
			if (!existsSync(dir)) return [];
			return readdirSync(dir)
				.filter((f) => RECORDING.test(f))
				.sort()
				.reverse()
				.slice(0, 30)
				.map((f) => ({ file: f, size: statSync(join(dir, f)).size }));
		},
		/** A recording as plain text (what the screen showed; typed text appears through the shell's echo). @param {string} file */
		recording(file) {
			if (!RECORDING.test(file) || !existsSync(join(dir, file))) return null;
			let out = '';
			for (const ln of readFileSync(join(dir, file), 'utf8').split('\n')) {
				if (!ln) continue;
				try {
					const e = JSON.parse(ln);
					if (e.start) out += `# ${new Date(e.t).toISOString()} start: ${e.start} na ${e.machine}\n`;
					else if (e.end) out += `\n# ${new Date(e.t).toISOString()} koniec: ${e.end}\n`;
					else if (e.o != null) out += plainText(e.o);
				} catch {}
			}
			return out;
		},
		stop() {
			clearInterval(timer);
			clearInterval(daily);
			this.closeAll('panel zatrzymany');
		}
	};
}
