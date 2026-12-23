// Who is signed in and where: every way of signing in ends here, so none of them can forget to note the device,
// tell the owner about a new one, or refuse an account that was switched off.
import { createHash, randomBytes } from 'node:crypto';
import { SESSION_COOKIE, cookieOptions, createSession } from './auth.js';
import { getSetting, setSetting } from './db.js';
import { isHome } from './pc-access.js';
import { deviceLabel } from './passkeys.js';

export const DEVICE_COOKIE = 'lmp_device';
/** How long nothing may happen before the panel signs the person out, in minutes. 0: only the 7-day limit. */
export const IDLE = /** @type {const} */ ([[15, '15 minut'], [60, '1 godzina'], [480, '8 godzin'], [1440, '1 dzień'], [0, '7 dni (domyślnie)']]);
const hash = (/** @type {string} */ s) => createHash('sha256').update('device:' + s).digest('hex').slice(0, 32);

/** @typedef {import('node:sqlite').DatabaseSync} Db */

/** Why this account may not come in, or null. @param {Db} db @param {number} userId */
export function accountBlock(db, userId) {
	const u = /** @type {any} */ (db.prepare('SELECT disabled_at FROM users WHERE id = ?').get(userId));
	return u?.disabled_at ? 'To konto jest wyłączone. Włączy je administrator panelu.' : null;
}

/**
 * Sign the person in on this browser.
 * @param {{ db: Db, notifier?: { push: (ev: any[]) => any } }} a
 * @param {{ id: number, name: string }} user
 * @param {{ cookies: import('@sveltejs/kit').Cookies, url: URL, request: Request, ip: string }} e
 */
export function signIn(a, user, { cookies, url, request, ip }) {
	const secure = url.protocol === 'https:';
	const label = deviceLabel(request.headers.get('user-agent') ?? '');
	const s = createSession(a.db, user.id, { label, ip });
	cookies.set(SESSION_COOKIE, s.token, cookieOptions(secure, s.expires));
	// A browser keeps its own random mark for a year; the panel remembers only a hash of it.
	const key = `devices:${user.id}`;
	/** @type {string[]} */
	const known = getSetting(a.db, key, []);
	let mark = cookies.get(DEVICE_COOKIE) ?? '';
	const fresh = !/^[\w-]{20,60}$/.test(mark) || !known.includes(hash(mark));
	if (!/^[\w-]{20,60}$/.test(mark)) mark = randomBytes(24).toString('base64url');
	cookies.set(DEVICE_COOKIE, mark, cookieOptions(secure, new Date(Date.now() + 365 * 864e5)));
	if (!fresh) return s;
	setSetting(a.db, key, [...known, hash(mark)].slice(-30));
	// The first device ever is the one the account was made on (or the first sign-in after this came to the panel).
	if (known.length) a.notifier?.push([securityEvent(`🔑 Nowe logowanie na konto ${user.name}`, `Urządzenie: ${label}, ${place(ip)}. Jeśli to nie ty, zmień hasło i wyloguj wszystkie inne urządzenia w Ustawieniach → Konto.`)]);
	return s;
}

/** @param {string} title @param {string} text */
export const securityEvent = (title, text) => ({ kind: 'security', repo: '', label: 'Panel', title, text, url: '', level: 'warn' });

/** Where an address is, without showing the number to everybody. @param {string|null} ip */
export const place = (ip) => (!ip ? 'nie wiadomo skąd' : /^(::1|(::ffff:)?127\.)/.test(ip) ? 'ten komputer' : isHome(ip) ? 'sieć domowa albo VPN' : 'internet');

/** @param {Db} db @param {number} userId @param {string|null|undefined} sid the present one @returns {{ id: number, label: string, place: string, created: number|null, seen: number|null, here: boolean }[]} */
export function sessionsOf(db, userId, sid) {
	return /** @type {any[]} */ (db.prepare('SELECT rowid AS n, id, label, ip, created_at, seen_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY COALESCE(seen_at, 0) DESC').all(userId, Date.now()))
		.map((s) => ({ id: s.n, label: s.label || 'Nieznane urządzenie', place: place(s.ip), created: s.created_at, seen: s.seen_at, here: s.id === sid }))
		.sort((a, b) => Number(b.here) - Number(a.here));
}

/** Sign out one place (its number) or all but the present one. @param {Db} db @param {number} userId @param {number|'others'} which @param {string|null|undefined} sid */
export function endSessions(db, userId, which, sid) {
	if (which === 'others') return Number(db.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').run(userId, sid ?? '').changes);
	return Number(db.prepare('DELETE FROM sessions WHERE user_id = ? AND rowid = ?').run(userId, which).changes);
}

/** @param {Db} db @param {number} userId */
export const idleMinutes = (db, userId) => {
	const n = getSetting(db, `idle:${userId}`, 0);
	return IDLE.some(([m]) => m === n) ? n : 0;
};
/** @param {Db} db @param {number} userId @param {number} minutes */
export const setIdle = (db, userId, minutes) => setSetting(db, `idle:${userId}`, minutes);

const ACCOUNT = ['logowanie%', 'zmiana hasła', '%klucz dostępu%', 'nowe kody odzyskiwania', 'zapomniane komputery', 'wylogowanie%', '%konto GitHub%', 'konto utworzone', '%2FA%', 'Konto:%'];
/** The last things that happened to an account. @param {Db} db @param {string} name @param {number} [limit] */
export const accountEvents = (db, name, limit = 6) =>
	/** @type {any[]} */ (db.prepare(`SELECT at, action, target, result FROM audit WHERE user = ? AND (${ACCOUNT.map(() => 'action LIKE ?').join(' OR ')}) ORDER BY id DESC LIMIT ?`).all(name, ...ACCOUNT, limit));
