// Copies of the panel itself: accounts, settings and history (panel.db). Made once a day while the panel runs,
// before anything that replaces the database, and by hand. A copy can be brought back from the panel, and one
// file protected with a password moves the whole panel to another computer.
//
// The running panel never replaces its own open database. It prepares data/restore/ and asks to be started
// again; applyPending() puts the new database in place before the next start opens it.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { accessSync, chmodSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { userInfo } from 'node:os';
import { gunzipSync, gzipSync } from 'node:zlib';
import { audit, openDb } from './db.js';
import { settleCopy } from './deliveries.js';
import { setEnvValue } from '../../../scripts/env-file.mjs';

/** How many copies of each kind are kept. "update" ones are made and thinned out by scripts/panel-update.mjs. */
const KEEP = /** @type {Record<string, number>} */ ({ auto: 14, manual: 10, safety: 5 });
export const KIND_TEXT = /** @type {Record<string, string>} */ ({
	auto: 'automatyczna, codziennie',
	manual: 'zrobiona ręcznie',
	safety: 'przed przywróceniem albo wczytaniem',
	update: 'przed aktualizacją panelu'
});
const NAME = /^panel-(\d{4})-(\d\d)-(\d\d)-(\d\d)-(\d\d)-(\d\d)(?:-(auto|manual|safety)|-[0-9a-f]{7})\.db$/;

/** Files next to the database that belong to the panel: its keys to the server machine. */
const KEY_FILES = ['host_key', 'host_key.pub', 'host_known_hosts', 'host_term_key', 'host_term_key.pub', 'pc_key', 'pc_key.pub', 'pc_known_hosts'];
/**
 * Settings from .env that move to another computer. Only these are ever written from a file: a name like
 * NODE_OPTIONS could run a program. What belongs to one computer (port, address, folders) stays out.
 */
export const PORTABLE = [
	'GITHUB_TOKEN', 'GITHUB_WRITE_TOKEN', 'TMDB_API_KEY', 'PANEL_ACTIONS', 'PANEL_TERMINAL', 'PANEL_TERMINAL_MINUTES', 'PANEL_TERMINAL_IDLE_MINUTES',
	'PANEL_PUBLIC_STATUS', 'PANEL_STATUS_TITLE', 'LISEK_SERVER_URL', 'LISEK_STATS_KEY', 'LISEK_HOST_SSH', 'LISEK_HOST_SSH_PORT', 'LISEK_HOST_NAME',
	'SMTP_URL', 'SMTP_FROM', 'DISCORD_AVATAR_URL', 'GITHUB_OAUTH_CLIENT_ID', 'GITHUB_OAUTH_CLIENT_SECRET'
];

/** An error whose message is written for the person at the panel. */
export class BackupError extends Error {}

/** Only this user of the computer may read it. Windows' ssh refuses a key that others can read too. @param {string} file */
export function onlyMine(file) {
	try {
		if (process.platform === 'win32') execFileSync('icacls', [file, '/inheritance:r', '/grant:r', `${userInfo().username}:F`], { stdio: 'ignore', windowsHide: true });
		else chmodSync(file, 0o600);
	} catch {}
}

/**
 * On Windows a folder takes over the rights of the one it stands in, and on a second disk that often means every
 * account of the computer. Leave the panel's data to this user, the system and administrators. The new rights are
 * given before the inherited ones go, and those come back if the panel could not get in: it must never lock itself out.
 * @param {string} path a file, or a folder with everything in it
 * @returns {boolean} whether the rights are set
 */
export function keepOthersOut(path) {
	if (process.platform !== 'win32' || !existsSync(path)) return false;
	const icacls = (/** @type {string[]} */ ...a) => execFileSync('icacls', [path, ...a], { stdio: 'ignore', windowsHide: true, timeout: 20000 });
	const all = statSync(path).isDirectory() ? '(OI)(CI)F' : 'F';
	const u = userInfo().username;
	try {
		icacls('/grant:r', `${process.env.USERDOMAIN ? process.env.USERDOMAIN + '\\' : ''}${u}:${all}`, `*S-1-5-18:${all}`, `*S-1-5-32-544:${all}`);
		icacls('/inheritance:r');
		accessSync(path, constants.R_OK | constants.W_OK);
		if (statSync(path).isDirectory()) readdirSync(path);
		else readFileSync(path);
		return true;
	} catch {
		try {
			icacls('/inheritance:e');
		} catch {}
		return false;
	}
}

/** @param {string} dataDir */
const dirs = (dataDir) => ({ copies: join(dataDir, 'backups'), update: join(dataDir, 'before-update'), restore: join(dataDir, 'restore') });

/** "2026-12-23-08-00-05" in UTC. @param {number} t */
const stamp = (t) => new Date(t).toISOString().slice(0, 19).replace(/[T:]/g, '-');

/** The copies there are, newest first. @param {string} dataDir */
export function listCopies(dataDir) {
	const d = dirs(dataDir);
	/** @type {{ name: string, kind: string, at: number, size: number, file: string }[]} */
	const out = [];
	for (const [dir, own] of /** @type {[string, boolean][]} */ ([[d.copies, true], [d.update, false]])) {
		if (!existsSync(dir)) continue;
		for (const name of readdirSync(dir)) {
			const m = NAME.exec(name);
			if (!m || own !== !!m[7]) continue;
			const file = join(dir, name);
			out.push({ name, kind: m[7] ?? 'update', at: Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]), size: statSync(file).size, file });
		}
	}
	return out.sort((a, b) => b.at - a.at);
}

/**
 * Write a copy of the open database without what is only worth something here and now: saved GitHub answers
 * (they come back by themselves) and everything that lets someone in without signing in.
 * @param {DatabaseSync} db @param {string} out
 */
function writeCopy(db, out) {
	rmSync(out, { force: true });
	db.prepare('VACUUM INTO ?').run(out);
	onlyMine(out);
	const c = new DatabaseSync(out);
	try {
		c.exec('PRAGMA journal_mode = DELETE;');
		c.exec('DELETE FROM cache; DELETE FROM sessions; DELETE FROM trusted_devices; DELETE FROM invites;');
		settleCopy(c);
		c.exec('VACUUM;');
	} finally {
		c.close();
	}
}

/** Is this a panel database someone can still manage? Brings an older one up to date. @param {string} file @param {(db: DatabaseSync) => void} [last] */
function checkDb(file, last) {
	/** @type {DatabaseSync|undefined} */
	let db;
	try {
		db = openDb(file);
		const ok = /** @type {any} */ (db.prepare('PRAGMA quick_check').get());
		if (Object.values(ok ?? {})[0] !== 'ok') throw new Error('quick_check');
		const n = /** @type {any} */ (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get()).n;
		if (!n) throw new BackupError('W tej kopii nie ma konta administratora, więc po jej przywróceniu nikt nie mógłby zarządzać panelem.');
		db.exec('DELETE FROM sessions; DELETE FROM trusted_devices; DELETE FROM invites;');
		last?.(db);
		db.exec('PRAGMA journal_mode = DELETE;');
	} catch (e) {
		if (e instanceof BackupError) throw e;
		throw new BackupError('Ta kopia jest uszkodzona i nie da się jej użyć. Wybierz inną.');
	} finally {
		db?.close();
	}
}

/**
 * Before the database is opened: put a prepared one in its place. Safe to run again when it was cut off,
 * because the mark goes away last.
 * @param {string} dataDir
 */
export function applyPending(dataDir) {
	const dir = dirs(dataDir).restore;
	if (!existsSync(dir)) return false;
	const ready = existsSync(join(dir, 'ready'));
	if (ready) {
		for (const f of KEY_FILES) {
			if (!existsSync(join(dir, f))) continue;
			// The key this computer had is not thrown away.
			if (existsSync(join(dataDir, f))) renameSync(join(dataDir, f), join(dataDir, f + '.old'));
			renameSync(join(dir, f), join(dataDir, f));
			onlyMine(join(dataDir, f));
		}
		if (existsSync(join(dir, 'panel.db'))) {
			for (const end of ['-wal', '-shm']) rmSync(join(dataDir, 'panel.db' + end), { force: true });
			renameSync(join(dir, 'panel.db'), join(dataDir, 'panel.db'));
		}
	}
	rmSync(dir, { recursive: true, force: true });
	return ready;
}

// ---------- the file for another computer ----------

const MAGIC = Buffer.from('LMPANEL1');
const LIMIT = 512 * 1024 * 1024;
/** @param {string} password @param {Buffer} salt */
const fileKey = (password, salt) => scryptSync(password.normalize('NFKC'), salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });

/** @param {any} content @param {string} password */
export function seal(content, password) {
	const salt = randomBytes(16), iv = randomBytes(12);
	const c = createCipheriv('aes-256-gcm', fileKey(password, salt), iv);
	c.setAAD(MAGIC);
	const body = Buffer.concat([c.update(gzipSync(JSON.stringify(content))), c.final()]);
	return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), body]);
}

/** @param {Buffer} file @param {string} password @returns {any} */
export function unseal(file, password) {
	if (file.length < 60 || !file.subarray(0, 8).equals(MAGIC)) throw new BackupError('To nie jest plik zapisany przez panel. Wybierz plik z końcówką .lmpanel.');
	const d = createDecipheriv('aes-256-gcm', fileKey(password, file.subarray(8, 24)), file.subarray(24, 36));
	d.setAAD(MAGIC);
	d.setAuthTag(file.subarray(36, 52));
	/** @type {Buffer} */
	let plain;
	try {
		plain = Buffer.concat([d.update(file.subarray(52)), d.final()]);
	} catch {
		throw new BackupError('Hasło do pliku się nie zgadza albo plik jest uszkodzony.');
	}
	try {
		return JSON.parse(gunzipSync(plain, { maxOutputLength: LIMIT }).toString('utf8'));
	} catch {
		throw new BackupError('Plik jest uszkodzony. Zapisz go na starym komputerze jeszcze raz.');
	}
}

/** A value as .env needs it, or null when it cannot be written safely. @param {string} v */
export function envQuote(v) {
	if (/[\r\n\0]/.test(v)) return null;
	if (!/[\s#'"`\\]/.test(v)) return v;
	const q = ["'", '`', '"'].find((c) => !v.includes(c));
	return q && !(q === '"' && v.includes('\\')) ? q + v + q : null;
}

/**
 * @param {{ db: DatabaseSync, dataDir: string, hostKey?: string, env?: NodeJS.ProcessEnv, envFile?: string, log?: (m: string) => void, now?: () => number }} o
 * `hostKey`: where the key to the machine is, when it is not data/host_key.
 */
export function createBackups({ db, dataDir, hostKey, env = process.env, envFile = '.env', log = console.log, now = Date.now }) {
	const d = dirs(dataDir);
	const docker = !!env.PANEL_DOCKER;
	/** Why the last daily copy failed. @type {string|null} */
	let error = null;
	/** @type {ReturnType<typeof setInterval>|undefined} */
	let timer;

	/** @param {'auto'|'manual'|'safety'} kind */
	function make(kind) {
		mkdirSync(d.copies, { recursive: true, mode: 0o700 });
		const file = join(d.copies, `panel-${stamp(now())}-${kind}.db`);
		try {
			writeCopy(db, file);
		} catch (e) {
			rmSync(file, { force: true });
			const m = /** @type {Error} */ (e).message;
			throw new BackupError(/full|ENOSPC/i.test(m) ? 'Na dysku komputera z panelem brakuje miejsca na kopię. Zwolnij trochę miejsca i spróbuj jeszcze raz.' : `Nie udało się zapisać kopii panelu: ${m}`);
		}
		for (const old of listCopies(dataDir).filter((c) => c.kind === kind).slice(KEEP[kind])) rmSync(old.file, { force: true });
		return listCopies(dataDir).find((c) => c.file === file);
	}

	/** One copy a day, on the first occasion that day: a laptop is not on at a fixed hour. */
	function daily() {
		const day = (/** @type {number} */ t) => new Date(t).toDateString();
		if (!/** @type {any} */ (db.prepare('SELECT 1 AS x FROM users LIMIT 1').get())) return;
		if (listCopies(dataDir).some((c) => c.kind === 'auto' && day(c.at) === day(now()))) return;
		try {
			make('auto');
			error = null;
		} catch (e) {
			error = /** @type {Error} */ (e).message;
			log('Kopia panelu: ' + error);
		}
	}

	/** Mark what was prepared as complete and start again. @returns {'restarting'|'manual'} */
	function restart() {
		writeFileSync(join(d.restore, 'ready'), '');
		if (env.PANEL_SUPERVISED === '1') {
			// scripts/panel.mjs looks for this file, reads .env again and starts the server.
			setTimeout(() => writeFileSync(join(dataDir, 'restart-request'), ''), 500);
			return 'restarting';
		}
		if (docker) {
			// "restart: unless-stopped" in docker-compose.yml starts it again.
			setTimeout(() => process.exit(0), 1000);
			return 'restarting';
		}
		return 'manual';
	}

	function prepare() {
		rmSync(d.restore, { recursive: true, force: true });
		mkdirSync(d.restore, { recursive: true, mode: 0o700 });
		return join(d.restore, 'panel.db');
	}

	const hasUsers = () => /** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM users').get()).n > 0;

	return {
		start() {
			setTimeout(daily, 60e3).unref?.();
			timer = setInterval(daily, 30 * 60e3);
			timer.unref?.();
		},
		stop: () => clearInterval(timer),
		daily,
		make,
		error: () => error,
		list: () => listCopies(dataDir).map(({ file, ...c }) => c),

		/** Bring a copy back. The present state is kept as one more copy. @param {string} name @param {string} who */
		restore(name, who) {
			const c = listCopies(dataDir).find((x) => x.name === name);
			if (!c) throw new BackupError('Nie ma już takiej kopii. Odśwież stronę.');
			const staged = prepare();
			try {
				const src = new DatabaseSync(c.file, { readOnly: true });
				try {
					src.prepare('VACUUM INTO ?').run(staged);
				} catch {
					throw new BackupError('Ta kopia jest uszkodzona i nie da się jej użyć. Wybierz inną.');
				} finally {
					src.close();
				}
				checkDb(staged, (x) => audit(x, who, 'przywrócenie kopii panelu', c.name, 'ok'));
				make('safety');
			} catch (e) {
				rmSync(d.restore, { recursive: true, force: true });
				throw e;
			}
			return restart();
		},

		/** The whole panel in one file. @param {string} password */
		exportFile(password) {
			const tmp = join(d.copies, `export-${randomBytes(6).toString('hex')}.tmp`);
			mkdirSync(d.copies, { recursive: true, mode: 0o700 });
			/** @type {Record<string, string>} */
			const files = {};
			try {
				writeCopy(db, tmp);
				files['panel.db'] = readFileSync(tmp).toString('base64');
			} finally {
				rmSync(tmp, { force: true });
			}
			for (const f of KEY_FILES) {
				const from = hostKey && f.startsWith('host_key') ? hostKey + f.slice('host_key'.length) : join(dataDir, f);
				if (existsSync(from)) files[f] = readFileSync(from).toString('base64');
			}
			const settings = Object.fromEntries(PORTABLE.flatMap((k) => (env[k]?.trim() ? [[k, env[k]]] : [])));
			return seal({ format: 1, at: new Date(now()).toISOString(), files, settings }, password);
		},

		/**
		 * Take over everything from such a file.
		 * @param {Buffer} file @param {string} password @param {string} who
		 * @returns {{ how: 'restarting'|'manual', byHand: string[] }} `byHand`: settings that could not be written to .env
		 */
		importFile(file, password, who) {
			const x = unseal(file, password);
			if (x?.format !== 1) throw new BackupError('Ten plik zapisała nowsza wersja panelu. Najpierw zaktualizuj panel na tym komputerze.');
			if (typeof x.files?.['panel.db'] !== 'string') throw new BackupError('Plik jest uszkodzony. Zapisz go na starym komputerze jeszcze raz.');
			const settings = Object.entries(x.settings ?? {}).filter(([k, v]) => PORTABLE.includes(k) && typeof v === 'string');
			const staged = prepare();
			/** @type {string[]} */
			const byHand = [];
			try {
				writeFileSync(staged, Buffer.from(x.files['panel.db'], 'base64'), { mode: 0o600 });
				checkDb(staged, (s) => audit(s, who, 'wczytanie panelu z innego komputera', String(x.at ?? '').slice(0, 10), 'ok'));
				for (const f of KEY_FILES) if (typeof x.files[f] === 'string') writeFileSync(join(d.restore, f), Buffer.from(x.files[f], 'base64'), { mode: 0o600 });
				if (hasUsers()) make('safety');
				// In Docker the settings come from outside the container, so there is no .env here to write.
				if (docker) byHand.push(...settings.map(([k]) => k));
				else {
					let text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
					if (text) {
						writeFileSync(envFile + '.przed-wczytaniem', text, { mode: 0o600 });
						onlyMine(envFile + '.przed-wczytaniem');
					}
					for (const [k, v] of settings) {
						const q = envQuote(v);
						if (q == null) byHand.push(k);
						else text = setEnvValue(text, k, q, '');
					}
					writeFileSync(envFile + '.tmp', text, { mode: 0o600 });
					renameSync(envFile + '.tmp', envFile);
				}
			} catch (e) {
				rmSync(d.restore, { recursive: true, force: true });
				throw e;
			}
			return { how: restart(), byHand };
		}
	};
}
