// Updating the panel safely, used by scripts/panel.mjs.
//
// 1. Before anything is downloaded: is there enough space, a checked copy of the database, the working build put
//    aside in .panel-prev/, and "an update is under way" written down. If any of it fails, the update does not start.
// 2. The new version is downloaded, built and started. It must answer, and still answer after a trial period.
// 3. If it does not, everything goes back to the version that worked: code, build, libraries, and the database when the
//    old version could not use it any more.
//
// The computer can be switched off at any moment, so recover() at the next start finishes or undoes what was begun.
// What happened is written to data/update-state.json, where the panel reads it (Ustawienia → Aktualizacja panelu).
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, statfsSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const PREV = '.panel-prev';
const KEEP_DB = 3;
const MB = 1024 * 1024;
/** Always left free beside what the update itself needs. */
const RESERVE = 100 * MB;
/** Starts of a new version that were cut off (power, closed window) before the panel stops trying it. */
const MAX_TRIES = 3;

/**
 * @typedef {{ at: string, ok: boolean, stage: 'space'|'backup'|'cut'|'pull'|'install'|'build'|'start'|'done', from: string, to: string, detail: string, returned: boolean }} UpdateResult
 * @typedef {{ from: string, to: string, tries?: number, built?: boolean, copy?: string|null, back?: { stage: 'install'|'build'|'start', detail: string } }} Pending
 * @typedef {{ good?: string, pending?: Pending|null, bad?: string|null, last?: UpdateResult|null }} UpdateFile
 */

const sleep = (/** @type {number} */ ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Windows refuses to move a file while another program (the panel, an antivirus) has it open for a moment. @param {string} from @param {string} to */
function move(from, to) {
	for (let left = 40; ; left--) {
		try {
			return renameSync(from, to);
		} catch (e) {
			if (!left || !['EPERM', 'EACCES', 'EBUSY'].includes(/** @type {any} */ (e).code)) throw e;
			sleep(100);
		}
	}
}
const remove = (/** @type {string} */ p) => rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
/** Size of a file or of everything in a folder. @param {string} p @returns {number} */
function size(p) {
	const s = statSync(p, { throwIfNoEntry: false });
	if (!s) return 0;
	return s.isDirectory() ? readdirSync(p, { withFileTypes: true }).reduce((n, e) => n + (e.isSymbolicLink() ? 0 : size(join(p, e.name))), 0) : s.size;
}
/** Free bytes for this user, or null when the system does not say. @param {string} p */
function freeSpace(p) {
	try {
		const f = statfsSync(p);
		return f.blocks ? f.bavail * f.bsize : null;
	} catch {
		return null;
	}
}

/** @param {string} root @param {string} dataDir @param {{ free?: (p: string) => number|null }} [o] */
export function createSafeUpdate(root, dataDir, { free = freeSpace } = {}) {
	const data = resolve(root, dataDir);
	const file = join(data, 'update-state.json');
	const at = (/** @type {string[]} */ ...p) => join(root, ...p);
	const gitIn = (/** @type {string|undefined} */ input, /** @type {string[]} */ ...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', input, maxBuffer: 256 * MB, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
	const git = (/** @type {string[]} */ ...args) => gitIn(undefined, ...args);
	const head = () => git('rev-parse', 'HEAD').stdout?.trim() || '';
	/** What could not be written to the disk (full, read-only) still counts until this program ends. @type {UpdateFile|null} */
	let unsaved = null;

	/** @returns {UpdateFile} */
	function read() {
		if (unsaved) return unsaved;
		try {
			return JSON.parse(readFileSync(file, 'utf8'));
		} catch {
			return {};
		}
	}
	/** Throws when it cannot be written. @param {UpdateFile} change */
	function mustSave(change) {
		const s = { ...read(), ...change };
		mkdirSync(data, { recursive: true });
		writeFileSync(file + '.tmp', JSON.stringify(s, null, '\t'));
		move(file + '.tmp', file);
		unsaved = null;
	}
	/** Not being able to write the state must never stop the panel from starting. @param {UpdateFile} change */
	function save(change) {
		const s = { ...read(), ...change };
		try {
			mustSave(change);
		} catch {
			unsaved = s;
		}
	}
	const now = () => new Date().toISOString();
	const stamp = () => now().slice(0, 19).replace(/[T:]/g, '-');

	/** A checked copy of the panel's database (the server is stopped now). Newest few are kept. @param {string} commit @returns {Promise<string|null>} null: there is no database yet */
	async function backupDb(commit) {
		const db = join(data, 'panel.db');
		if (!existsSync(db)) return null;
		const dir = join(data, 'before-update');
		mkdirSync(dir, { recursive: true });
		const out = join(dir, `panel-${stamp()}-${commit.slice(0, 7)}.db`);
		rmSync(out, { force: true });
		const { DatabaseSync } = await import('node:sqlite');
		try {
			const d = new DatabaseSync(db);
			try {
				d.exec('PRAGMA busy_timeout = 5000');
				d.prepare('VACUUM INTO ?').run(out);
			} finally {
				d.close();
			}
			const c = new DatabaseSync(out, { readOnly: true });
			try {
				const ok = Object.values(/** @type {any} */ (c.prepare('PRAGMA quick_check').get()) ?? {})[0];
				if (ok !== 'ok') throw new Error(`quick_check: ${ok}`);
			} finally {
				c.close();
			}
		} catch (e) {
			rmSync(out, { force: true });
			throw e;
		}
		for (const f of readdirSync(dir).filter((f) => /^panel-.*\.db$/.test(f)).sort().slice(0, -KEEP_DB)) rmSync(join(dir, f), { force: true });
		return out;
	}

	/** Is there room for the update? Returns what is missing, or null. @param {string} from @param {string} to */
	function shortOf(from, to) {
		const libraries = git('diff', '--quiet', from, to, '--', 'package-lock.json').status !== 0;
		const code = 2 * size(at('build')) + (libraries ? 1.2 * size(at('node_modules')) : 0) + RESERVE;
		const db = 1.2 * (size(join(data, 'panel.db')) + size(join(data, 'panel.db-wal'))) + RESERVE;
		mkdirSync(data, { recursive: true });
		// One disk or two: when they are two, asking each for the sum only asks for a little more than needed.
		const need = code + db - RESERVE;
		for (const p of [root, data]) {
			const have = free(p);
			if (have != null && have < need) return `ENOSPC: potrzeba ${Math.ceil(need / MB)} MB, wolne ${Math.floor(have / MB)} MB (${p})`;
		}
		return null;
	}

	/** Files of git that a stopped git left locked. Another git may be working, so only a lock that does not change. */
	function unlock() {
		const lock = at('.git', 'index.lock');
		for (let i = 0; i < 100; i++) {
			const s = statSync(lock, { throwIfNoEntry: false });
			if (!s) return;
			if (Date.now() - s.mtimeMs > 10e3) return rmSync(lock, { force: true });
			sleep(100);
		}
		rmSync(lock, { force: true });
	}

	/** The download was cut off half-way: some files are already new, but the version is still the old one. @param {string} from @param {string} to */
	function cleanHalfPulled(from, to) {
		unlock();
		const list = (/** @type {string} */ filter) => (git('diff', '--name-only', '--no-renames', `--diff-filter=${filter}`, '-z', from, to).stdout ?? '').split('\0').filter(Boolean);
		// The folder had no changes when the update began (checked before it), so what differs in these files came from the download.
		for (const f of list('A')) if (git('ls-files', '--error-unmatch', '--', f).status !== 0) rmSync(at(f), { force: true });
		const old = list('MDT');
		if (old.length) gitIn(old.join('\0'), 'checkout', '--quiet', from, '--pathspec-from-file=-', '--pathspec-file-nul');
	}

	/** Can the older version still work with this database? It must open, and have everything the copy had. @param {string} copy */
	async function usable(copy) {
		const { DatabaseSync } = await import('node:sqlite');
		const columns = (/** @type {string} */ f) => {
			const d = new DatabaseSync(f, { readOnly: true });
			try {
				if (Object.values(/** @type {any} */ (d.prepare('PRAGMA quick_check').get()) ?? {})[0] !== 'ok') throw new Error('quick_check');
				return new Set(/** @type {any[]} */ (d.prepare("SELECT m.name || '.' || c.name AS x FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table'").all()).map((r) => r.x));
			} finally {
				d.close();
			}
		};
		const had = columns(copy);
		try {
			const has = columns(join(data, 'panel.db'));
			return [...had].every((x) => has.has(x));
		} catch {
			return false;
		}
	}
	/** The database from before the update, only when the new version left one the old version cannot use. @param {string|null|undefined} copy */
	async function returnDb(copy) {
		if (!copy || !existsSync(copy) || (await usable(copy))) return '';
		const db = join(data, 'panel.db');
		const fresh = db + '.returned';
		cpSync(copy, fresh);
		if (existsSync(db)) move(db, join(data, 'before-update', `failed-${stamp()}.db`));
		for (const x of ['-wal', '-shm']) rmSync(db + x, { force: true });
		move(fresh, db);
		return '\nPrzywrócono bazę panelu sprzed aktualizacji.';
	}

	/** Move the old build back. A copy would need space, and a full disk is one of the reasons to be here. */
	function returnBuild() {
		if (!existsSync(at(PREV, 'build', 'index.js'))) return;
		remove(at('build'));
		move(at(PREV, 'build'), at('build'));
		touch(at('build', 'index.js'));
	}

	const api = {
		read,
		head,
		/** GitHub's newest version is the one that already failed here: do not try it again by itself. @param {string} commit */
		isBad: (commit) => !!commit && read().bad === commit,
		/** Is there a new version that has not proved itself yet? */
		pending: () => !!read().pending,

		/**
		 * Everything needed to come back, before the download changes a single file. False: the update must not start.
		 * @param {string} from @param {string} to
		 */
		async begin(from, to) {
			/** @param {'space'|'backup'} stage @param {string} detail */
			const refuse = (stage, detail) => {
				for (const p of [PREV + '.tmp', PREV]) remove(at(p));
				save({ pending: null, last: { at: now(), ok: false, stage, from, to, detail: detail.slice(-1500), returned: false } });
				return false;
			};
			try {
				const short = shortOf(from, to);
				if (short) return refuse('space', short);
			} catch (e) {
				return refuse('backup', String(/** @type {Error} */ (e).message));
			}
			try {
				const copy = await backupDb(from);
				remove(at(PREV + '.tmp'));
				remove(at(PREV));
				if (existsSync(at('build', 'index.js'))) {
					mkdirSync(at(PREV + '.tmp'));
					cpSync(at('build'), at(PREV + '.tmp', 'build'), { recursive: true });
					move(at(PREV + '.tmp'), at(PREV));
				}
				mustSave({ good: from, pending: { from, to, tries: 0, copy }, bad: null });
				return true;
			} catch (e) {
				const m = String(/** @type {Error} */ (e).message);
				return refuse(/ENOSPC|full/i.test(m) ? 'space' : 'backup', m);
			}
		},
		/** The new version is here. Always build it, whatever the file times say. */
		pulled() {
			rmSync(at('build', 'index.js'), { force: true });
		},
		/** The new version was not downloaded; the old one is untouched. @param {string} detail */
		pullFailed(detail) {
			const p = read().pending;
			if (p) cleanHalfPulled(p.from, p.to);
			save({ pending: null, last: { at: now(), ok: false, stage: 'pull', from: head(), to: p?.to ?? '', detail: detail.slice(-1500), returned: false } });
			remove(at(PREV));
		},
		/** The libraries are about to change: keep the old ones until the new version works. */
		keepLibraries() {
			if (!read().pending) return;
			try {
				mkdirSync(at(PREV), { recursive: true });
				if (!existsSync(at(PREV, 'node_modules')) && existsSync(at('node_modules', '.package-lock.json'))) move(at('node_modules'), at(PREV, 'node_modules'));
			} catch {
				// A file in use (Windows): going back will download the libraries again instead.
			}
		},
		/** The new version is built: a start that is cut off does not have to build it again. */
		built() {
			const p = read().pending;
			if (p && !p.built) save({ pending: { ...p, built: true } });
		},
		/** At the start of the launcher: finish or undo an update that was cut off. */
		async recover() {
			const p = read().pending;
			remove(at(PREV + '.tmp'));
			if (!p) return remove(at(PREV));
			const h = head();
			if (!h) return;
			if (p.back) {
				await api.goBack(p.back.stage, p.back.detail);
				return;
			}
			if (h === p.from) {
				cleanHalfPulled(p.from, p.to);
				if (!existsSync(at('build', 'index.js'))) returnBuild();
				save({ pending: null, last: { at: now(), ok: false, stage: 'cut', from: p.from, to: p.to, detail: '', returned: true } });
				return remove(at(PREV));
			}
			if (h !== p.to) return save({ pending: null });
			const tries = (p.tries ?? 0) + 1;
			if (tries > MAX_TRIES) {
				await api.goBack('start', `Uruchamianie nowej wersji zostało przerwane ${MAX_TRIES} razy.`);
				return;
			}
			save({ pending: { ...p, tries } });
			if (!p.built) api.pulled();
		},
		/** The new version answered and kept working: the old one is not needed any more. */
		healthy() {
			const s = read();
			const h = head();
			if (!h) return;
			if (s.pending) save({ good: h, pending: null, bad: null, last: { at: now(), ok: true, stage: 'done', from: s.pending.from, to: h, detail: '', returned: false } });
			else if (s.good !== h) save({ good: h });
			try {
				remove(at(PREV));
			} catch {
				// A file in use: the next start removes it.
			}
		},
		/**
		 * Go back to the version that worked. False when there is nothing to go back to.
		 * @param {'install'|'build'|'start'} stage @param {string} detail
		 */
		async goBack(stage, detail) {
			const s = read();
			if (!s.pending) return false;
			const good = s.good ?? s.pending.from;
			const to = s.pending.back ? s.pending.to : head();
			const last = { at: now(), ok: false, stage, from: good, to, detail: detail.slice(-1500), returned: false };
			if (!good || good === to) {
				save({ pending: null, last });
				return false;
			}
			// Written down first: a computer switched off half-way goes on from here.
			save({ pending: { ...s.pending, to, back: { stage, detail: last.detail } } });
			unlock();
			// --keep refuses to touch files edited since the download, so nobody's work is lost.
			let r = git('reset', '--keep', '--quiet', good);
			if (r.status !== 0) {
				// Line endings alone (Windows) are nobody's work. Anything else is kept as a patch.
				try {
					if (git('diff', '--quiet', '--ignore-cr-at-eol', 'HEAD').status !== 0) {
						const dir = join(data, 'panel-changes', stamp());
						mkdirSync(dir, { recursive: true });
						writeFileSync(join(dir, 'changes.patch'), git('diff', '--binary', '--no-renames', 'HEAD').stdout);
						last.detail = `${last.detail}\nZmienione pliki zapisano w ${dir}`.slice(-1500);
					}
					r = git('reset', '--hard', '--quiet', good);
				} catch (e) {
					r.stderr += String(e);
				}
			}
			if (r.status !== 0) {
				save({ pending: null, last: { ...last, detail: `${last.detail}\n${r.stderr ?? ''}`.slice(-1500) } });
				return false;
			}
			try {
				if (existsSync(at(PREV, 'node_modules'))) {
					remove(at('node_modules'));
					move(at(PREV, 'node_modules'), at('node_modules'));
					touch(at('node_modules'));
				}
				returnBuild();
			} catch (e) {
				// The launcher installs or builds again what is missing.
				last.detail = `${last.detail}\n${/** @type {Error} */ (e).message}`.slice(-1500);
			}
			if (stage === 'start') last.detail = (last.detail + (await returnDb(s.pending.copy).catch((e) => `\nBaza panelu: ${e.message}`))).slice(-1500);
			save({ good, pending: null, bad: to, last: { ...last, returned: true } });
			try {
				remove(at(PREV));
			} catch {}
			return true;
		}
	};
	return api;
}

/** Newer than the sources, so the launcher does not install or build again. @param {string} p */
function touch(p) {
	const t = new Date(Math.max(Date.now(), statSync(p).mtimeMs) + 50);
	utimesSync(p, t, t);
}

/**
 * Wait until the panel answers. Resolves false when it stopped or stayed silent.
 * @param {string} base address of the panel @param {() => boolean} alive
 * @param {{ ms?: number, boot?: string }} [o] boot: only the panel started with this mark counts, not another program on the port or an older panel
 */
export async function answers(base, alive, { ms = 90000, boot } = {}) {
	const get = (/** @type {string} */ p) => fetch(base + p, { redirect: 'manual', headers: boot ? { 'x-panel-boot': boot } : {}, signal: AbortSignal.timeout(5000) });
	const ready = async () => {
		const r = await get('/api/ready');
		const j = r.ok ? await r.json().catch(() => null) : null;
		if (j?.app === 'lisekmovie-panel') return boot ? j.ok && j.mine : j.ok;
		// Panels up to 1.3.0 have no such address. A new account wizard answers with a redirect.
		return !boot && (await get('/login')).status < 400;
	};
	const end = Date.now() + ms;
	while (Date.now() < end && alive()) {
		if (await ready().catch(() => false)) return alive();
		await new Promise((r) => setTimeout(r, 500));
	}
	return false;
}
