// "Remember this computer for 30 days": after a full sign-in (password + 2FA code) on a device the person
// trusts, the next sign-ins there need only the password. The cookie holds a random token; the database
// keeps only its SHA-256, bound to one user. Changing the password or "forget all" ends every trust.
import { createHash, randomBytes } from 'node:crypto';

export const TRUST_COOKIE = 'lmp_trust';
export const TRUST_DAYS = 30;
const sha256 = (/** @type {string} */ s) => createHash('sha256').update('trust:' + s).digest('hex');

/** @param {import('node:sqlite').DatabaseSync} db @param {number} userId @param {string} label */
export function trustDevice(db, userId, label) {
	const token = randomBytes(32).toString('base64url');
	const expires = Date.now() + TRUST_DAYS * 864e5;
	db.prepare('INSERT INTO trusted_devices (user_id, hash, label, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(userId, sha256(token), label.slice(0, 60), Date.now(), expires);
	db.prepare('DELETE FROM trusted_devices WHERE expires_at < ?').run(Date.now());
	return { token, expires: new Date(expires) };
}

/** The user this browser is remembered for, or null. @param {import('node:sqlite').DatabaseSync} db @param {string|undefined} token */
export function trustedUser(db, token) {
	if (!token || token.length > 100) return null;
	const row = /** @type {any} */ (db.prepare('SELECT t.id, t.user_id, u.name FROM trusted_devices t JOIN users u ON u.id = t.user_id WHERE t.hash = ? AND t.expires_at > ?').get(sha256(token), Date.now()));
	return row ? { id: /** @type {number} */ (row.id), userId: /** @type {number} */ (row.user_id), name: /** @type {string} */ (row.name) } : null;
}

/** @param {import('node:sqlite').DatabaseSync} db @param {number} id */
export function touchTrusted(db, id) {
	db.prepare('UPDATE trusted_devices SET last_used_at = ? WHERE id = ?').run(Date.now(), id);
}

/** @param {import('node:sqlite').DatabaseSync} db @param {number} userId */
export function trustedOf(db, userId) {
	return /** @type {{ id: number, label: string, created_at: number, expires_at: number, last_used_at: number|null }[]} */ (
		db.prepare('SELECT id, label, created_at, expires_at, last_used_at FROM trusted_devices WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC').all(userId, Date.now())
	);
}

/** Forget one device (id) or all of them (id null). @param {import('node:sqlite').DatabaseSync} db @param {number} userId @param {number|null} id */
export function forgetTrusted(db, userId, id = null) {
	if (id == null) return Number(db.prepare('DELETE FROM trusted_devices WHERE user_id = ?').run(userId).changes);
	return Number(db.prepare('DELETE FROM trusted_devices WHERE user_id = ? AND id = ?').run(userId, id).changes);
}
