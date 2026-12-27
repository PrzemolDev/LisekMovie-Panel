// The history of files added to the machine: what, who, when, how fast, and what was really checked afterwards.
// Kept for a year. A fact nobody could check stays null and the page says so.

export const TRANSFER_SCHEMA = `
CREATE TABLE IF NOT EXISTS transfers (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  user TEXT NOT NULL,
  kind TEXT NOT NULL, -- upload: from a computer, inbox: from the folder "Do dodania", auto: the same without a click
  title TEXT NOT NULL,
  path TEXT NOT NULL,
  library TEXT,
  size INTEGER NOT NULL,
  seconds INTEGER,
  state TEXT NOT NULL, -- ok, bad, cancelled
  message TEXT,
  checks TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS transfers_at ON transfers (at);
`;

/** @typedef {{ content?: 'all'|'part'|null, opens?: boolean|null, tracks?: boolean|null, server?: boolean|null, pictures?: boolean|null }} Checks content: every piece compared with the disk, opens: the machine can read it as a film, tracks: the same length and tracks as before sending, server: LisekMovie shows it */
/** @typedef {{ user: string, kind: 'upload'|'inbox'|'auto', title: string, path: string, library?: string|null, size: number, seconds?: number|null, state: 'ok'|'bad'|'cancelled', message?: string|null, checks?: Checks }} Transfer */

const YEAR = 365 * 864e5;

/** @param {import('node:sqlite').DatabaseSync} db @param {Transfer} t @returns {number} */
export function noteTransfer(db, t) {
	db.prepare('DELETE FROM transfers WHERE at < ?').run(Date.now() - YEAR);
	return Number(db.prepare('INSERT INTO transfers (at, user, kind, title, path, library, size, seconds, state, message, checks) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(Date.now(), t.user, t.kind, t.title.slice(0, 300), t.path.slice(0, 1000), t.library ?? null, t.size, t.seconds ?? null, t.state, t.message?.slice(0, 500) ?? null, JSON.stringify(t.checks ?? {})).lastInsertRowid);
}

/** Facts learnt later: the server shows the film, its pictures came. @param {import('node:sqlite').DatabaseSync} db @param {number} id @param {string} user @param {Checks} more */
export function addChecks(db, id, user, more) {
	const row = /** @type {any} */ (db.prepare('SELECT checks FROM transfers WHERE id = ? AND user = ?').get(id, user));
	if (!row) return false;
	db.prepare('UPDATE transfers SET checks = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(row.checks), ...more }), id);
	return true;
}

/** @param {import('node:sqlite').DatabaseSync} db @param {{ before?: number, limit?: number, q?: string, state?: string }} [o] */
export function listTransfers(db, { before = Number.MAX_SAFE_INTEGER, limit = 50, q = '', state = '' } = {}) {
	const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
	const rows = /** @type {any[]} */ (db.prepare("SELECT * FROM transfers WHERE id < ? AND (? = '' OR state = ?) AND (title LIKE ? ESCAPE '\\' OR path LIKE ? ESCAPE '\\') ORDER BY id DESC LIMIT ?").all(before, state, state, like, like, limit + 1));
	return { rows: rows.slice(0, limit).map((r) => ({ ...r, checks: JSON.parse(r.checks) })), more: rows.length > limit };
}

/**
 * Which part of a file was compared with the disk, piece by piece. Lives as long as the panel runs: after a restart
 * the report honestly says "part".
 */
export function createCoverage() {
	/** @type {Map<string, number>} */
	const end = new Map();
	return {
		/** @param {string} key @param {number} offset @param {number} size @param {boolean} checked */
		piece(key, offset, size, checked) {
			if (offset === 0) end.set(key, 0);
			if (end.size > 500) end.delete(/** @type {string} */ (end.keys().next().value));
			if (checked && offset <= (end.get(key) ?? -1)) end.set(key, Math.max(end.get(key) ?? 0, offset + size));
		},
		/** @param {string} key @param {number} size @returns {'all'|'part'|null} */
		done(key, size) {
			const n = end.get(key) ?? 0;
			end.delete(key);
			return n >= size && size > 0 ? 'all' : n > 0 ? 'part' : null;
		}
	};
}
