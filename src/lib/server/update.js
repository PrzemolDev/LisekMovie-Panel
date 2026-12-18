// "Is there a newer panel?" The panel's own code lives in a git repository. When it was
// installed with `git clone`, we can ask git whether GitHub has newer commits, and the
// start script (scripts/panel.mjs) can pull them, rebuild and restart the panel.
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const RESTART_CODE = 75; // scripts/panel.mjs: "update, rebuild and start me again"
const CHECK_MS = 6 * 60 * 60 * 1000;

/** @param {string[]} args @param {string} cwd @returns {Promise<string>} */
function git(args, cwd) {
	return new Promise((resolve, reject) => {
		execFile('git', args, { cwd, timeout: 60000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } }, (err, out, errOut) =>
			err ? reject(new Error(String(errOut || err.message).trim().split('\n').pop())) : resolve(String(out).trim())
		);
	});
}

/**
 * @typedef {{ mode: 'git'|'zip'|'docker', version: string, commit: string|null, behind: number, changes: {sha: string, message: string, date: string}[], checkedAt: string|null, error: string|null, canRestart: boolean }} UpdateState
 */

/** @param {{ root?: string, log?: (m: string) => void }} [o] */
export function createUpdater({ root = process.cwd(), log = console.log } = {}) {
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
		canRestart: process.env.PANEL_SUPERVISED === '1'
	};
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
				st.error = null;
			} catch (e) {
				const msg = /** @type {Error} */ (e).message;
				st.error = /could not read Username|Authentication failed|terminal prompts disabled/i.test(msg)
					? 'Git nie pamięta logowania do GitHuba, więc panel nie może sprawdzić aktualizacji. W PowerShell w folderze panelu wpisz: git config --global credential.helper manager, potem git fetch, i zaloguj się w okienku, które się pojawi.'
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
		/** Ask the start script to update and restart the panel. */
		restart() {
			setTimeout(() => process.exit(RESTART_CODE), 400).unref?.();
		}
	};
}
