// "Przetestuj" and "Zapisz" of the GitHub token form, shared by Settings and the first-run wizard.
import { audit } from './db.js';
import { GitHubError } from './github.js';
import { looksLikeToken } from './token-store.js';
import { canDo } from '../roles.js';

/** Should the wizard ask this person for a token? @param {ReturnType<typeof import('./app.js').app>} a @param {{ role: string }} user */
export const needsToken = (a, user) => canDo(user.role, 'admin') && !a.gh.hasToken && !a.tokenStore.blocked('read');

/** @param {FormData} f */
export function tokenFields(f) {
	return { which: /** @type {'read'|'write'} */ (f.get('which') === 'write' ? 'write' : 'read'), token: String(f.get('token') ?? '').trim() };
}

/**
 * Ask GitHub whether the token works and which repositories of the list it can see.
 * @param {ReturnType<typeof import('./app.js').app>} a @param {'read'|'write'} which @param {string} token '' = the one in use now
 * @returns {Promise<{ ok: boolean, level: 'ok'|'warn'|'bad', text: string, hidden: string[] }>}
 */
export async function testToken(a, which, token) {
	const bad = (/** @type {string} */ text) => ({ ok: false, level: /** @type {const} */ ('bad'), text, hidden: [] });
	const t = token || (which === 'write' ? a.writeToken : a.gh.token);
	if (!t) return bad('Wklej token.');
	if (token && !looksLikeToken(token)) return bad('To nie wygląda jak token GitHuba. Skopiuj go w całości, zaczyna się zwykle od „github_pat_” albo „ghp_”.');
	const repos = /** @type {any[]} */ (a.db.prepare('SELECT full_name FROM repos ORDER BY sort').all()).map((r) => r.full_name);
	try {
		const r = await a.gh.probe(t, repos);
		const till = r.expires ? `Działa do ${new Date(r.expires).toLocaleDateString('pl-PL')}.` : '';
		const rights = which === 'write' ? 'Czy może też zapisywać, pokaże dopiero pierwsza akcja.' : '';
		const all = (/** @type {string} */ first) => [first, till, rights].filter(Boolean).join(' ');
		return r.hidden.length
			? { ok: true, level: 'warn', text: all(`Token działa, ale nie widzi części repozytoriów (${r.hidden.length} z ${repos.length}).`), hidden: r.hidden }
			: { ok: true, level: 'ok', text: all(`Token działa i widzi wszystkie repozytoria z listy (${repos.length}).`), hidden: [] };
	} catch (e) {
		if (!(e instanceof GitHubError)) throw e;
		return bad(e.status === 401 ? 'GitHub nie przyjął tego tokena: jest nieprawidłowy albo wygasł.' : `Nie udało się sprawdzić tokena: ${e.message}. Spróbuj za chwilę.`);
	}
}

/**
 * Test, then save and use at once. Only a token that works is saved.
 * @param {ReturnType<typeof import('./app.js').app>} a @param {string} who @param {'read'|'write'} which @param {string} token
 */
export async function saveToken(a, who, which, token) {
	const bad = (/** @type {string} */ text) => ({ ok: false, level: /** @type {const} */ ('bad'), text, hidden: /** @type {string[]} */ ([]) });
	if (!token) return bad('Wklej token.');
	const r = await testToken(a, which, token);
	if (!r.ok) return r;
	const what = which === 'write' ? 'do akcji' : 'do czytania';
	try {
		a.setToken(which, token);
	} catch (e) {
		const m = /** @type {Error} */ (e).message;
		audit(a.db, who, 'Token GitHuba', what, 'błąd: nie zapisano');
		return bad(`Nie udało się zapisać tokena. ${m}`);
	}
	audit(a.db, who, 'Token GitHuba', what, 'ok, zapisany nowy');
	return { ...r, text: `Zapisano. ${r.text}` };
}
