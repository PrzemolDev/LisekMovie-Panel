// Passkeys (WebAuthn): sign in with Windows Hello, a fingerprint, a phone or a security key instead of a
// password and a 2FA code. A passkey cannot be phished: it only works on the address it was made for.
// User verification (PIN, fingerprint, face) is required, so one passkey counts as two factors.
//
// Browsers allow passkeys only in a secure context: http://localhost or HTTPS. The relying party is the
// host name the panel is opened on (url.hostname), so a passkey made on localhost works only on localhost.
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import { randomBytes } from 'node:crypto';

const RP_NAME = 'LisekMovie Panel';
const CHALLENGE_MS = 5 * 60 * 1000;
export const CHALLENGE_COOKIE = 'lmp_pk';

/** Challenges waiting for an answer: cookie value -> what they are for. In memory, 5 minutes. */
/** @type {Map<string, { challenge: string, purpose: string, userId: number | null, at: number, data?: any }>} */
const challenges = new Map();
/** One-time "confirmed with a passkey" tokens for the 2FA box of dangerous actions: token -> user. */
/** @type {Map<string, { userId: number, at: number }>} */
const reauthTokens = new Map();

const b64u = {
	enc: (/** @type {Uint8Array} */ b) => Buffer.from(b).toString('base64url'),
	dec: (/** @type {string} */ s) => new Uint8Array(Buffer.from(s, 'base64url'))
};

function sweep() {
	const now = Date.now();
	for (const [k, v] of challenges) if (now - v.at > CHALLENGE_MS) challenges.delete(k);
	for (const [k, v] of reauthTokens) if (now - v.at > 2 * 60 * 1000) reauthTokens.delete(k);
}

/** The relying party for this request. @param {URL} url */
export const rpFor = (url) => ({ rpID: url.hostname, origin: url.origin });

/** @param {import('@sveltejs/kit').Cookies} cookies @param {URL} url @param {string} challenge @param {string} purpose @param {number|null} userId @param {any} [data] */
function remember(cookies, url, challenge, purpose, userId, data) {
	sweep();
	const id = randomBytes(18).toString('base64url');
	challenges.set(id, { challenge, purpose, userId, at: Date.now(), data });
	cookies.set(CHALLENGE_COOKIE, id, { path: '/', httpOnly: true, sameSite: 'strict', secure: url.protocol === 'https:', maxAge: CHALLENGE_MS / 1000 });
}

/** Take (and forget) the challenge for this browser. @param {import('@sveltejs/kit').Cookies} cookies @param {string} purpose */
function take(cookies, purpose) {
	const id = cookies.get(CHALLENGE_COOKIE) ?? '';
	const c = challenges.get(id);
	challenges.delete(id);
	cookies.delete(CHALLENGE_COOKIE, { path: '/' });
	return c && c.purpose === purpose && Date.now() - c.at < CHALLENGE_MS ? c : null;
}

/** @param {import('node:sqlite').DatabaseSync} db @param {number} userId */
export function passkeysOf(db, userId) {
	return /** @type {{ id: string, name: string, created_at: number, last_used_at: number|null, transports: string|null }[]} */ (
		db.prepare('SELECT id, name, created_at, last_used_at, transports FROM passkeys WHERE user_id = ? ORDER BY created_at').all(userId)
	);
}

/** A readable name for a new passkey, from the browser's User-Agent. @param {string} ua */
export function deviceLabel(ua) {
	const os = /Windows/.test(ua) ? 'Windows' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
	const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
	return [os, br].filter(Boolean).join(', ') || 'Klucz dostępu';
}

/**
 * Options for making a passkey: for a signed-in person (purpose "add") or for an account being created
 * (purpose "setup", userId null; `data` keeps what the account will be).
 * @param {{ db: import('node:sqlite').DatabaseSync, cookies: import('@sveltejs/kit').Cookies, url: URL, userId: number|null, userName: string, purpose: string, data?: any }} o
 */
export async function registrationOptions({ db, cookies, url, userId, userName, purpose, data }) {
	const { rpID } = rpFor(url);
	const existing = userId ? passkeysOf(db, userId) : [];
	const options = await generateRegistrationOptions({
		rpName: RP_NAME,
		rpID,
		userName,
		userDisplayName: userName,
		attestationType: 'none',
		excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports ? JSON.parse(p.transports) : undefined })),
		authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
	});
	remember(cookies, url, options.challenge, purpose, userId, data);
	return options;
}

/**
 * Check the browser's answer and keep the passkey. For purpose "setup" the caller makes the user first
 * and passes `makeUser`, which returns the new user's id.
 * @param {{ db: import('node:sqlite').DatabaseSync, cookies: import('@sveltejs/kit').Cookies, url: URL, response: any, purpose: string, name: string, makeUser?: (data: any) => number }} o
 * @returns {Promise<{ ok: true, userId: number, data: any } | { ok: false, error: string }>}
 */
export async function finishRegistration({ db, cookies, url, response, purpose, name, makeUser }) {
	const c = take(cookies, purpose);
	if (!c) return { ok: false, error: 'Minęło za dużo czasu. Spróbuj jeszcze raz.' };
	const { rpID, origin } = rpFor(url);
	let v;
	try {
		v = await verifyRegistrationResponse({ response, expectedChallenge: c.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
	} catch (e) {
		return { ok: false, error: 'Przeglądarka nie potwierdziła klucza: ' + (/** @type {Error} */ (e).message || 'nieznany błąd') };
	}
	if (!v.verified) return { ok: false, error: 'Klucz nie przeszedł sprawdzenia. Spróbuj jeszcze raz.' };
	const cred = v.registrationInfo.credential;
	if (db.prepare('SELECT 1 FROM passkeys WHERE id = ?').get(cred.id)) return { ok: false, error: 'Ten klucz jest już dodany.' };
	let userId = c.userId;
	if (userId == null) {
		if (!makeUser) return { ok: false, error: 'Brak konta dla klucza.' };
		userId = makeUser(c.data);
	}
	db.prepare('INSERT INTO passkeys (id, user_id, public_key, counter, transports, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
		cred.id, userId, b64u.enc(cred.publicKey), cred.counter, JSON.stringify(cred.transports ?? []), name.slice(0, 60), Date.now()
	);
	return { ok: true, userId, data: c.data };
}

/**
 * Options for signing in (any passkey of this panel: the browser lists them) or for confirming a dangerous
 * action (only the signed-in person's passkeys).
 * @param {{ db: import('node:sqlite').DatabaseSync, cookies: import('@sveltejs/kit').Cookies, url: URL, userId?: number|null, purpose: string }} o
 */
export async function authenticationOptions({ db, cookies, url, userId = null, purpose }) {
	const { rpID } = rpFor(url);
	const allow = userId ? passkeysOf(db, userId).map((p) => ({ id: p.id, transports: p.transports ? JSON.parse(p.transports) : undefined })) : undefined;
	const options = await generateAuthenticationOptions({ rpID, userVerification: 'required', allowCredentials: allow });
	remember(cookies, url, options.challenge, purpose, userId);
	return options;
}

/**
 * Check a sign-in answer. Returns the user it belongs to.
 * @param {{ db: import('node:sqlite').DatabaseSync, cookies: import('@sveltejs/kit').Cookies, url: URL, response: any, purpose: string }} o
 * @returns {Promise<{ ok: true, userId: number } | { ok: false, error: string }>}
 */
export async function finishAuthentication({ db, cookies, url, response, purpose }) {
	const c = take(cookies, purpose);
	if (!c) return { ok: false, error: 'Minęło za dużo czasu. Spróbuj jeszcze raz.' };
	const row = /** @type {any} */ (db.prepare('SELECT * FROM passkeys WHERE id = ?').get(String(response?.id ?? '')));
	if (!row) return { ok: false, error: 'Ten klucz nie jest znany panelowi (może został usunięty). Zaloguj się hasłem albo innym kluczem.' };
	if (c.userId != null && row.user_id !== c.userId) return { ok: false, error: 'To klucz innej osoby.' };
	const { rpID, origin } = rpFor(url);
	let v;
	try {
		v = await verifyAuthenticationResponse({
			response, expectedChallenge: c.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
			credential: { id: row.id, publicKey: b64u.dec(row.public_key), counter: row.counter, transports: row.transports ? JSON.parse(row.transports) : undefined }
		});
	} catch (e) {
		return { ok: false, error: 'Klucz nie przeszedł sprawdzenia: ' + (/** @type {Error} */ (e).message || 'nieznany błąd') };
	}
	if (!v.verified) return { ok: false, error: 'Klucz nie przeszedł sprawdzenia.' };
	db.prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?').run(v.authenticationInfo.newCounter, Date.now(), row.id);
	return { ok: true, userId: row.user_id };
}

/** After a passkey confirmed a dangerous action: a token the 2FA box carries as "pk:<token>". @param {number} userId */
export function issueReauthToken(userId) {
	sweep();
	const t = randomBytes(18).toString('base64url');
	reauthTokens.set(t, { userId, at: Date.now() });
	return 'pk:' + t;
}

/** Spend a "pk:<token>" from the 2FA box. @param {string} code @param {number} userId */
export function useReauthToken(code, userId) {
	sweep();
	const t = reauthTokens.get(code.slice(3));
	reauthTokens.delete(code.slice(3));
	return !!t && t.userId === userId && Date.now() - t.at < 2 * 60 * 1000;
}
