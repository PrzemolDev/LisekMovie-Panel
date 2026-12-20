// "Mark as read" for the bell. Alerts are live problems, not messages, so each one is recognised by a key:
// its level, where it points and its title without numbers. A read alert stays hidden from the counts
// until it gets worse (warning -> error), changes into another problem, or the person marks it unread.
import { createHash } from 'node:crypto';

/** Read marks are kept this long, so problems that went away do not pile up. */
const KEEP_MS = 60 * 864e5;

/** @param {{ level: string, href: string, title: string }} a */
export function alertKey(a) {
	const s = `${a.level}|${a.href}|${a.title.replace(/\d+([.,]\d+)?/g, '#')}`;
	return createHash('sha256').update(s).digest('hex').slice(0, 20);
}

/** @param {import('node:sqlite').DatabaseSync} db @param {number} userId @returns {Set<string>} */
export function readAlertKeys(db, userId) {
	const rows = /** @type {{ key: string }[]} */ (db.prepare('SELECT key FROM alert_reads WHERE user_id = ? AND at > ?').all(userId, Date.now() - KEEP_MS));
	return new Set(rows.map((r) => r.key));
}

/** @param {import('node:sqlite').DatabaseSync} db @param {number} userId @param {string[]} keys @param {boolean} read */
export function markAlerts(db, userId, keys, read) {
	const now = Date.now();
	const ok = keys.filter((k) => typeof k === 'string' && /^[0-9a-f]{20}$/.test(k)).slice(0, 500);
	const put = db.prepare('INSERT INTO alert_reads (user_id, key, at) VALUES (?, ?, ?) ON CONFLICT (user_id, key) DO UPDATE SET at = excluded.at');
	const del = db.prepare('DELETE FROM alert_reads WHERE user_id = ? AND key = ?');
	for (const k of ok) read ? put.run(userId, k, now) : del.run(userId, k);
	db.prepare('DELETE FROM alert_reads WHERE at < ?').run(now - KEEP_MS);
	return ok.length;
}
