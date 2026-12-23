// Updating the panel safely, used by scripts/panel.mjs. Before a new version is built, the working one
// (its build and libraries) is put aside in .panel-prev/ and the database is copied. If the new version
// cannot be built or does not answer after the start, everything goes back to the version that worked.
// What happened is written to data/update-state.json, where the panel reads it (Ustawienia → Aktualizacja panelu).
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const PREV = '.panel-prev';
const KEEP_DB = 3;

/**
 * @typedef {{ at: string, ok: boolean, stage: 'pull'|'install'|'build'|'start'|'done', from: string, to: string, detail: string, returned: boolean }} UpdateResult
 * @typedef {{ good?: string, pending?: { from: string, to: string }|null, bad?: string|null, last?: UpdateResult|null }} UpdateFile
 */

/** @param {string} root @param {string} dataDir */
export function createSafeUpdate(root, dataDir) {
	const file = join(resolve(root, dataDir), 'update-state.json');
	const at = (/** @type {string[]} */ ...p) => join(root, ...p);
	const git = (/** @type {string[]} */ ...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
	const head = () => git('rev-parse', 'HEAD').stdout?.trim() || '';

	/** @returns {UpdateFile} */
	function read() {
		try {
			return JSON.parse(readFileSync(file, 'utf8'));
		} catch {
			return {};
		}
	}
	/** @param {UpdateFile} change */
	function save(change) {
		const s = { ...read(), ...change };
		try {
			mkdirSync(resolve(root, dataDir), { recursive: true });
			writeFileSync(file + '.tmp', JSON.stringify(s, null, '\t'));
			// Windows refuses to replace a file while another program (the panel, an antivirus) has it open for a moment.
			for (let left = 20; ; left--) {
				try {
					renameSync(file + '.tmp', file);
					break;
				} catch (e) {
					if (!left) throw e;
					Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
				}
			}
		} catch {
			// Not being able to write the state must never stop the panel from starting.
		}
		return s;
	}
	const now = () => new Date().toISOString();

	/** A copy of the panel's database (the server is stopped now). Newest few are kept. @param {string} commit */
	async function backupDb(commit) {
		const db = join(resolve(root, dataDir), 'panel.db');
		if (!existsSync(db)) return;
		const dir = join(resolve(root, dataDir), 'before-update');
		mkdirSync(dir, { recursive: true });
		const out = join(dir, `panel-${now().slice(0, 19).replace(/[T:]/g, '-')}-${commit.slice(0, 7)}.db`);
		const { DatabaseSync } = await import('node:sqlite');
		const d = new DatabaseSync(db);
		try {
			d.prepare('VACUUM INTO ?').run(out);
		} finally {
			d.close();
		}
		for (const f of readdirSync(dir).filter((f) => /^panel-.*\.db$/.test(f)).sort().slice(0, -KEEP_DB)) rmSync(join(dir, f), { force: true });
	}

	return {
		read,
		head,
		/** GitHub's newest version is the one that already failed here: do not try it again by itself. @param {string} commit */
		isBad: (commit) => !!commit && read().bad === commit,
		/** Right after `git pull` changed the version. @param {string} from @param {string} to */
		async pulled(from, to) {
			const s = read();
			// Put aside only a version that worked. When the previous attempt was never finished,
			// .panel-prev already holds the working one and stays.
			if ((s.good ?? from) === from && existsSync(at('build', 'index.js'))) {
				rmSync(at(PREV), { recursive: true, force: true });
				mkdirSync(at(PREV));
				cpSync(at('build'), at(PREV, 'build'), { recursive: true });
			}
			save({ good: s.good ?? from, pending: { from, to }, bad: null });
			// Always build the new version, whatever the file times say.
			rmSync(at('build', 'index.js'), { force: true });
			await backupDb(from).catch((e) => console.log('  Nie udało się skopiować bazy panelu przed aktualizacją: ' + e.message));
		},
		/** The libraries are about to change: keep the old ones until the new version works. */
		keepLibraries() {
			if (!read().pending || !existsSync(at(PREV)) || existsSync(at(PREV, 'node_modules')) || !existsSync(at('node_modules'))) return;
			try {
				renameSync(at('node_modules'), at(PREV, 'node_modules'));
			} catch {
				// A file in use (Windows): going back will download the libraries again instead.
			}
		},
		/** @param {string} detail */
		pullFailed(detail) {
			const h = head();
			save({ last: { at: now(), ok: false, stage: 'pull', from: h, to: '', detail: detail.slice(-1500), returned: false } });
		},
		/** The running panel answered: this version works. */
		healthy() {
			const s = read();
			const h = head();
			if (!h) return;
			if (s.pending) save({ good: h, pending: null, bad: null, last: { at: now(), ok: true, stage: 'done', from: s.pending.from, to: h, detail: '', returned: false } });
			else if (s.good !== h) save({ good: h });
			rmSync(at(PREV), { recursive: true, force: true });
		},
		/**
		 * Go back to the version that worked. False when there is nothing to go back to.
		 * @param {'install'|'build'|'start'} stage @param {string} detail
		 */
		goBack(stage, detail) {
			const s = read();
			if (!s.pending) return false;
			const to = head();
			const good = s.good ?? s.pending.from;
			const last = { at: now(), ok: false, stage, from: good, to, detail: detail.slice(-1500), returned: false };
			if (!good || good === to) {
				save({ pending: null, last });
				return false;
			}
			// --keep refuses to touch files edited since the download, so nobody's work is lost.
			let r = git('reset', '--keep', '--quiet', good);
			// Line endings alone (Windows) are nobody's work.
			if (r.status !== 0 && git('diff', '--quiet', '--ignore-cr-at-eol', 'HEAD').status === 0) r = git('reset', '--hard', '--quiet', good);
			if (r.status !== 0) {
				save({ pending: null, last: { ...last, detail: `${last.detail}\n${r.stderr ?? ''}`.slice(-1500) } });
				return false;
			}
			if (existsSync(at(PREV, 'node_modules'))) {
				rmSync(at('node_modules'), { recursive: true, force: true });
				renameSync(at(PREV, 'node_modules'), at('node_modules'));
				touch(at('node_modules'));
			}
			if (existsSync(at(PREV, 'build', 'index.js'))) {
				rmSync(at('build'), { recursive: true, force: true });
				cpSync(at(PREV, 'build'), at('build'), { recursive: true });
				touch(at('build', 'index.js'));
			}
			save({ good, pending: null, bad: to, last: { ...last, returned: true } });
			return true;
		}
	};
}

/** Newer than the sources, so the launcher does not install or build again. @param {string} p */
function touch(p) {
	const t = new Date(Math.max(Date.now(), statSync(p).mtimeMs) + 50);
	utimesSync(p, t, t);
}

/**
 * Wait until the panel answers. Resolves false when it stopped or stayed silent.
 * @param {string} url @param {() => boolean} alive @param {number} [ms]
 */
export async function answers(url, alive, ms = 90000) {
	const end = Date.now() + ms;
	while (Date.now() < end && alive()) {
		const ok = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) }).then((r) => r.status < 500, () => false);
		if (ok) return alive();
		await new Promise((r) => setTimeout(r, 500));
	}
	return false;
}
