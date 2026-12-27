// "Is there a newer panel?" The panel's own code lives in a git repository. When it was
// installed with `git clone`, we can ask git whether GitHub has newer commits, and the
// start script (scripts/panel.mjs) can pull them, rebuild and restart the panel.
import { execFile, execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const RESTART_CODE = 75; // scripts/panel.mjs: "update, rebuild and start me again"
const CHECK_MS = 6 * 60 * 60 * 1000;

/** @param {string[]} args @param {string} cwd @returns {Promise<string>} */
function git(args, cwd) {
	return new Promise((resolve, reject) => {
		execFile('git', args, { cwd, timeout: 60000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (err, out, errOut) =>
			err ? reject(new Error(String(errOut || err.message).trim().split('\n').pop())) : resolve(String(out).trim())
		);
	});
}

/** Output exactly as git wrote it (a patch must keep its last newline and every byte). @param {string[]} args @param {string} cwd @returns {Promise<Buffer>} */
function gitRaw(args, cwd) {
	return new Promise((resolve, reject) => {
		execFile('git', args, { cwd, timeout: 60000, windowsHide: true, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(out)));
	});
}

/**
 * What stops git from downloading a new version, or null.
 * @typedef {{ files: string[], untracked: string[], commits: number, busy: string|null, branch: string }} Block
 * @typedef {{ mode: 'git'|'zip'|'docker', version: string, commit: string|null, behind: number, changes: {sha: string, message: string, date: string}[], checkedAt: string|null, error: string|null, canRestart: boolean, block: Block|null, last: ReturnType<typeof explainLast>, held: boolean }} UpdateState
 */

/**
 * Why git could not move this copy to origin/branch. Line-ending-only differences (Windows) don't count.
 * @param {string} root @param {string} branch @returns {Promise<Block|null>}
 */
export async function findBlock(root, branch) {
	const list = (/** @type {string} */ s) => s.split('\0').filter(Boolean);
	const gitDir = resolve(root, await git(['rev-parse', '--git-dir'], root));
	const busy = existsSync(join(gitDir, 'MERGE_HEAD')) ? 'merge' : existsSync(join(gitDir, 'rebase-merge')) || existsSync(join(gitDir, 'rebase-apply')) ? 'rebase' : existsSync(join(gitDir, 'index.lock')) ? 'lock' : null;
	const files = list(await git(['diff', '--numstat', '--no-renames', '--ignore-cr-at-eol', '-z', 'HEAD'], root)).map((l) => l.split('\t').slice(2).join('\t')).filter(Boolean);
	const commits = Number(await git(['rev-list', '--count', `origin/${branch}..HEAD`], root)) || 0;
	// New files of yours with the same name as a file the new version brings.
	const mine = new Set(list(await git(['ls-files', '--others', '--exclude-standard', '-z'], root)));
	const untracked = mine.size ? list(await git(['diff', '--name-only', '--diff-filter=A', '-z', 'HEAD', `origin/${branch}`], root)).filter((f) => mine.has(f)) : [];
	return files.length || commits || untracked.length || busy ? { files, untracked, commits, busy, branch } : null;
}

/** The block in plain words. @param {Block} b */
export function explainBlock(b) {
	const n = b.files.length + b.untracked.length;
	if (b.busy === 'lock') return { title: 'Inny program używa teraz folderu panelu', text: 'Git jest zajęty (np. działa w nim inny program albo Claude). Poczekaj chwilę i sprawdź jeszcze raz.', fix: false };
	if (b.busy) return { title: 'W folderze panelu trwa niedokończone łączenie zmian', text: 'Ktoś zaczął łączyć zmiany w kodzie i nie skończył. Pokaż to Claude’owi albo koledze, żeby nic nie zginęło.', fix: false };
	if (b.commits && n) return { title: 'Panel na tym komputerze ma własne zmiany', text: `Zmienione pliki: ${n}, zapisane zmiany, których nie ma na GitHubie: ${b.commits}. Git nie chce ich nadpisać, więc nie pobiera nowej wersji.`, fix: true };
	if (b.commits) return { title: 'Panel na tym komputerze ma własne zmiany', text: `Zapisane zmiany, których nie ma na GitHubie: ${b.commits}. Git nie potrafi sam połączyć ich z nową wersją.`, fix: true };
	return { title: 'Aktualizację blokują zmienione pliki', text: `Pliki panelu zmienione na tym komputerze: ${n}. Git nie chce ich nadpisać, więc nie pobiera nowej wersji.`, fix: true };
}

/** The last update as the start script (scripts/panel-update.mjs) wrote it down, in plain words. @param {any} last */
export function explainLast(last) {
	if (!last || typeof last !== 'object' || !last.at) return null;
	const d = String(last.detail ?? '');
	const base = { at: String(last.at), ok: !!last.ok, from: String(last.from ?? '').slice(0, 7), to: String(last.to ?? '').slice(0, 7), returned: !!last.returned, detail: d };
	if (last.ok) return { ...base, title: 'Ostatnia aktualizacja się udała', text: '' };
	// The update did not begin, or was cut off: the panel is as it was.
	const intact = /** @type {Record<string, string>} */ ({ space: 'Aktualizacja się nie zaczęła: za mało miejsca na dysku', backup: 'Aktualizacja się nie zaczęła: nie udało się zrobić kopii', cut: 'Aktualizacja została przerwana, działa poprzednia wersja' })[last.stage];
	const why = /ENOSPC|no space left|disk is full/i.test(d)
		? 'Na dysku tego komputera zabrakło miejsca. Zwolnij kilka GB i spróbuj jeszcze raz.'
		: /EPERM|EBUSY|EACCES|Permission denied|unable to unlink/i.test(d)
			? 'Jakiś plik panelu był używany przez inny program (np. edytor albo antywirus). Zamknij go i spróbuj jeszcze raz.'
			: /ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|network|Could not resolve host|unable to access/i.test(d)
				? 'Zabrakło połączenia z internetem w trakcie pobierania. Sprawdź internet i spróbuj jeszcze raz.'
				: /** @type {Record<string, string>} */ ({
						backup: 'Bez kopii bazy i działającej wersji panel nie miałby do czego wrócić, więc niczego nie zmienił. Szczegóły są niżej.',
						cut: 'Komputer albo panel wyłączył się w trakcie pobierania. Nic nie zginęło, możesz spróbować jeszcze raz.',
						pull: 'Git nie pobrał nowej wersji. Szczegóły są niżej.',
						install: 'Nie udało się zainstalować bibliotek nowej wersji.',
						build: 'Nowa wersja się nie zbudowała. To zwykle błąd w kodzie panelu, nie na tym komputerze.',
						start: 'Nowa wersja się zbudowała, ale nie uruchomiła. To zwykle błąd w kodzie panelu, nie na tym komputerze.'
					})[last.stage] ?? 'Przyczyna nie jest znana. Szczegóły są niżej.';
	return { ...base, title: intact ?? (last.returned ? 'Aktualizacja się nie udała, panel wrócił do poprzedniej wersji' : 'Ostatnia aktualizacja panelu się nie udała'), text: why };
}

/** @param {{ root?: string, dataDir?: string, log?: (m: string) => void }} [o] */
export function createUpdater({ root = process.cwd(), dataDir = join(root, 'data'), log = console.log } = {}) {
	let version = '0.0.0';
	try {
		version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
	} catch {}
	/** @type {UpdateState} */
	const st = {
		mode: process.env.PANEL_DOCKER ? 'docker' : existsSync(join(root, '.git')) ? 'git' : 'zip',
		version,
		commit: null,
		behind: 0,
		changes: [],
		checkedAt: null,
		error: null,
		canRestart: process.env.PANEL_SUPERVISED === '1',
		block: null,
		last: null,
		held: false
	};
	/** What the start script wrote down about updates. @returns {any} */
	const saved = () => {
		try {
			return JSON.parse(readFileSync(join(dataDir, 'update-state.json'), 'utf8'));
		} catch {
			return {};
		}
	};
	st.last = explainLast(saved().last);
	if (st.mode === 'git') {
		try {
			st.commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 10000 }).trim() || null;
		} catch {}
	}
	/** @type {Promise<UpdateState>|null} */
	let running = null;

	async function check() {
		if (st.mode !== 'git') return st;
		if (running) return running;
		running = (async () => {
			try {
				st.commit = (await git(['rev-parse', '--short', 'HEAD'], root)) || null;
				const branch = (await git(['rev-parse', '--abbrev-ref', 'HEAD'], root)) || 'main';
				await git(['fetch', '--quiet', 'origin', branch], root);
				const log_ = await git(['log', '--format=%h%x09%cI%x09%s', `HEAD..origin/${branch}`, '-n', '50'], root);
				st.changes = log_ ? log_.split('\n').map((l) => { const [sha, date, ...m] = l.split('\t'); return { sha, date, message: m.join('\t') }; }) : [];
				st.behind = Number(await git(['rev-list', '--count', `HEAD..origin/${branch}`], root)) || 0;
				st.block = await findBlock(root, branch);
				const s = saved();
				st.last = explainLast(s.last);
				// The newest version already failed on this computer and the panel went back.
				st.held = st.behind > 0 && !!s.bad && s.bad === (await git(['rev-parse', `origin/${branch}`], root));
				st.error = null;
			} catch (e) {
				const msg = /** @type {Error} */ (e).message;
				st.error = /could not read Username|Authentication failed|terminal prompts disabled/i.test(msg)
					? 'Git nie pamięta logowania do GitHuba, więc panel nie może sprawdzić aktualizacji. W PowerShell w folderze panelu wpisz: git config --global credential.helper manager, potem git fetch, i zaloguj się w okienku, które się pojawi.'
					: /Could not resolve host|Failed to connect|unable to access|timed out|Connection (reset|refused)/i.test(msg)
						? 'Nie udało się zapytać GitHuba o nową wersję panelu: brak połączenia z GitHubem. Panel spróbuje znowu za jakiś czas.'
						: 'Nie udało się zapytać GitHuba o nową wersję panelu: ' + msg;
				log(st.error);
			}
			st.checkedAt = new Date().toISOString();
			running = null;
			return st;
		})();
		return running;
	}

	/** @type {ReturnType<typeof setInterval>|undefined} */
	let timer;
	return {
		get: () => st,
		check,
		start() {
			if (st.mode !== 'git' || timer) return;
			setTimeout(check, 5000).unref?.();
			timer = setInterval(check, CHECK_MS);
			timer.unref?.();
		},
		/**
		 * Put the changes that block an update aside: copies of the files, a patch and a git branch go to
		 * data/panel-changes/<time>/, then the panel's files go back to the version from GitHub.
		 * @returns {Promise<{ dir: string, files: number, branch: string|null }>}
		 */
		async clearBlock() {
			await check();
			const b = st.block;
			if (st.error) throw new Error(st.error);
			if (!b) throw new Error('Nic już nie blokuje aktualizacji.');
			if (!explainBlock(b).fix) throw new Error(explainBlock(b).title);
			const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
			const dir = join(dataDir, 'panel-changes', stamp);
			mkdirSync(dir, { recursive: true });
			writeFileSync(join(dir, 'changes.patch'), await gitRaw(['diff', '--binary', '--no-renames', 'HEAD'], root));
			const all = [...b.files, ...b.untracked];
			let files = 0;
			for (const f of all) {
				const src = join(root, f);
				// A deleted file has nothing to copy; the patch remembers that it was deleted.
				if (!lstatSync(src, { throwIfNoEntry: false })?.isFile()) continue;
				const out = join(dir, 'files', f);
				mkdirSync(dirname(out), { recursive: true });
				copyFileSync(src, out);
				files++;
			}
			let branch = null;
			if (b.commits) {
				branch = `panel-backup/${stamp}`;
				await git(['branch', branch, 'HEAD'], root);
			}
			const base = b.commits ? await git(['merge-base', 'HEAD', `origin/${b.branch}`], root) : 'HEAD';
			await git(['reset', '--hard', '--quiet', base], root);
			for (const f of b.untracked) rmSync(join(root, f), { force: true });
			return { dir, files, branch };
		},
		/** Ask the start script to update and restart the panel. */
		restart() {
			setTimeout(() => process.exit(RESTART_CODE), 400).unref?.();
		}
	};
}
