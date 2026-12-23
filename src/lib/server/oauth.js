// Optional "Sign in with GitHub". Turned on by GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET
// (an OAuth App the owner creates on GitHub). A GitHub account only works after a panel user
// linked it in Ustawienia → Konto, so nobody else's GitHub account can get in.
// The GitHub access token is used once to ask "who is this?" and then thrown away.
import { randomBytes } from 'node:crypto';
import { sameCode } from './auth.js';

export const STATE_COOKIE = 'lmp_oauth';
const TTL = 10 * 60 * 1000;

export function oauthConfig() {
	const id = process.env.GITHUB_OAUTH_CLIENT_ID?.trim();
	const secret = process.env.GITHUB_OAUTH_CLIENT_SECRET?.trim();
	return id && secret
		? { id, secret, web: (process.env.GITHUB_OAUTH_URL || 'https://github.com').replace(/\/$/, ''), api: (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '') }
		: null;
}

/** @type {Map<string, {mode: 'login'|'link', userId: number|null, expires: number}>} */
const pending = new Map();

/** Start: remember what this attempt is for, return the state value. @param {'login'|'link'} mode @param {number|null} userId */
export function newState(mode, userId) {
	const now = Date.now();
	for (const [k, v] of pending) if (v.expires < now) pending.delete(k);
	if (pending.size > 200) pending.clear();
	const state = randomBytes(24).toString('base64url');
	pending.set(state, { mode, userId, expires: now + TTL });
	return state;
}

/** People who just confirmed with a second check that they want to link a GitHub account: user -> until when. @type {Map<number, number>} */
const mayLink = new Map();
/** @param {number} userId */
export const allowLink = (userId) => void mayLink.set(userId, Date.now() + 2 * 60 * 1000);
/** Spend it. @param {number} userId */
export function takeLink(userId) {
	const until = mayLink.get(userId) ?? 0;
	mayLink.delete(userId);
	return until > Date.now();
}

/** One-time check of the state that came back from GitHub. @param {string|null} fromUrl @param {string|undefined} fromCookie */
export function takeState(fromUrl, fromCookie) {
	if (!fromUrl || !fromCookie || !sameCode(fromUrl, fromCookie)) return null;
	const p = pending.get(fromUrl);
	pending.delete(fromUrl);
	return p && p.expires > Date.now() ? p : null;
}

/** @param {NonNullable<ReturnType<typeof oauthConfig>>} cfg @param {string} state @param {string} redirectUri */
export function authorizeUrl(cfg, state, redirectUri) {
	const u = new URL(cfg.web + '/login/oauth/authorize');
	u.searchParams.set('client_id', cfg.id);
	u.searchParams.set('redirect_uri', redirectUri);
	u.searchParams.set('state', state);
	u.searchParams.set('allow_signup', 'false');
	return u.toString();
}

/**
 * Exchange the code for a token, ask GitHub who it is, forget the token.
 * @param {NonNullable<ReturnType<typeof oauthConfig>>} cfg @param {string} code @param {string} redirectUri
 * @returns {Promise<{id: number, login: string}>}
 */
export async function whoIs(cfg, code, redirectUri, fetchImpl = fetch) {
	const res = await fetchImpl(cfg.web + '/login/oauth/access_token', {
		method: 'POST',
		headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'lisekmovie-panel' },
		body: JSON.stringify({ client_id: cfg.id, client_secret: cfg.secret, code, redirect_uri: redirectUri }),
		signal: AbortSignal.timeout(15000)
	});
	const t = await res.json().catch(() => ({}));
	if (!t.access_token) throw new Error('GitHub nie potwierdził logowania' + (t.error ? ` (${t.error})` : ''));
	const u = await fetchImpl(cfg.api + '/user', { headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${t.access_token}`, 'User-Agent': 'lisekmovie-panel' }, signal: AbortSignal.timeout(15000) });
	const me = await u.json().catch(() => ({}));
	if (!u.ok || !me.id) throw new Error('GitHub nie podał, kto się loguje');
	return { id: Number(me.id), login: String(me.login) };
}

/** Same-site page that moves on: a redirect would keep the "came from github.com" flag and the SameSite=Strict session cookie would not be sent. @param {string} to */
export function hop(to) {
	return new Response(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${to}"><title>LisekMovie Panel</title><p>Przekierowuję… <a href="${to}">dalej</a></p>`, {
		headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
	});
}
