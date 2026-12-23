// The whole audit log: who did what and when, with filters and a CSV export.
import { app } from '#lib/server/app.js';
import { KINDS, auditFilter } from '#lib/server/auditlog.js';

const PAGE = 100;

export function load({ url, locals }) {
	const { db } = app();
	const f = auditFilter(url.searchParams, locals.user?.role === 'admin');
	const before = Number(url.searchParams.get('przed')) || 0;
	const sql = f.sql ? f.sql + (before ? ' AND id < ?' : '') : before ? 'WHERE id < ?' : '';
	const args = before ? [...f.args, before] : f.args;
	const rows = /** @type {any[]} */ (db.prepare(`SELECT id, at, user, action, target, result FROM audit ${sql} ORDER BY id DESC LIMIT ${PAGE + 1}`).all(...args));
	const total = /** @type {any} */ (db.prepare(`SELECT COUNT(*) AS n FROM audit ${f.sql}`).get(...f.args)).n;
	/** Entries from the last 7 days. @param {string} where @param {string[]} extra */
	const week = (where, extra = []) => /** @type {any} */ (db.prepare(`SELECT COUNT(*) AS n FROM audit WHERE at >= ? ${where}`).get(Date.now() - 7 * 864e5, ...extra)).n;
	const login = [...KINDS.login.like], isLogin = '(' + login.map(() => 'action LIKE ?').join(' OR ') + ')';
	const logins = week(`AND ${isLogin}`, login);
	return {
		week: { logins, actions: week('') - logins, refused: week("AND NOT (COALESCE(result, '') LIKE 'ok%' OR COALESCE(result, '') LIKE 'success%')") },
		rows: rows.slice(0, PAGE),
		more: rows.length > PAGE ? rows[PAGE - 1].id : null,
		total,
		users: /** @type {any[]} */ (db.prepare('SELECT DISTINCT user FROM audit ORDER BY user').all()).map((r) => r.user),
		kinds: Object.entries(KINDS).map(([key, k]) => ({ key, label: k.label })),
		q: Object.fromEntries(['q', 'kto', 'rodzaj', 'wynik', 'od', 'do'].map((k) => [k, url.searchParams.get(k) ?? '']))
	};
}
