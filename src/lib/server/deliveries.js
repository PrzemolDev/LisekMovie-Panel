// Notifications on their way out, kept in the database: one row for one event and one channel. A message that could not
// be sent waits here and is tried again, also after a restart, and the page shows what became of each one.
//
// The panel cannot ask Discord or a mail server "did you get this?" after a broken connection. It then sends again: a
// message that comes twice is better than an alarm that never comes. What was confirmed is never sent again.

/** @typedef {import('node:sqlite').DatabaseSync} Db */
/** @typedef {'discord'|'webhook'|'email'} Channel */
/** @typedef {{ id: number, at: number, key: string|null, channel: Channel, event: any, status: 'wait'|'sending'|'sent'|'failed', attempts: number, next_at: number|null, since: number|null, tried_at: number|null, sent_at: number|null, error: string|null, once: number }} Row */

export const DELIVERY_SCHEMA = `
CREATE TABLE IF NOT EXISTS deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL, -- when it happened
  key TEXT, -- the same event is never put here twice for one channel
  channel TEXT NOT NULL,
  event TEXT NOT NULL, -- JSON
  status TEXT NOT NULL, -- wait, sending, sent, failed
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER,
  since INTEGER, -- first failed try of this round
  tried_at INTEGER,
  sent_at INTEGER,
  error TEXT,
  once INTEGER NOT NULL DEFAULT 0 -- asked for by a person: does not wait for the end of quiet hours
);
CREATE UNIQUE INDEX IF NOT EXISTS deliveries_key ON deliveries (channel, key);
CREATE INDEX IF NOT EXISTS deliveries_status ON deliveries (status, channel);
`;

const MIN = 60e3, HOUR = 3600e3, DAY = 864e5;
/** After this long without success the panel stops trying by itself. */
export const GIVE_UP = DAY;
/** Finished messages are kept so long, and no more than so many. */
export const KEEP_DAYS = 30;
export const KEEP_ROWS = 500;
/** Messages waiting for one channel; past that the oldest ones give way. */
export const MAX_WAITING = 500;

/** How long to wait for the next try, when the tries have been failing for `failing` ms. @param {number} failing */
export const retryDelay = (failing) => (failing < MIN ? MIN : failing < 15 * MIN ? 5 * MIN : failing < HOUR ? 15 * MIN : failing < 6 * HOUR ? 30 * MIN : HOUR);

/** @param {Db} db @param {() => number} [now] */
export function createDeliveries(db, now = Date.now) {
	const add = db.prepare("INSERT INTO deliveries (at, key, channel, event, status, next_at, once) VALUES (?, ?, ?, ?, 'wait', ?, ?) ON CONFLICT DO NOTHING");
	const rows = (/** @type {any[]} */ list) => /** @type {Row[]} */ (list.map((r) => ({ ...r, event: JSON.parse(r.event) })));
	/** @param {number[]} ids */
	const marks = (ids) => ids.map(() => '?').join(',');

	return {
		/** @param {any} event @param {Channel} channel @param {{ once?: boolean }} [o] @returns {number|null} null: this event is already here */
		add(event, channel, { once = false } = {}) {
			const { key = null, at = now(), ...rest } = event;
			const r = add.run(at, key, channel, JSON.stringify(rest), now(), once ? 1 : 0);
			return r.changes ? Number(r.lastInsertRowid) : null;
		},
		/** What a panel that was closed in the middle of sending left behind. */
		recover() {
			db.prepare("UPDATE deliveries SET status = 'wait', next_at = ? WHERE status = 'sending'").run(now());
		},
		/** @param {Channel} channel @returns {Row[]} oldest first */
		waiting: (channel) => rows(db.prepare("SELECT * FROM deliveries WHERE channel = ? AND status = 'wait' ORDER BY id").all(channel)),
		/** @param {number} id @returns {Row|undefined} */
		get: (id) => rows(db.prepare('SELECT * FROM deliveries WHERE id = ?').all(id))[0],
		/** @param {number[]} ids */
		begin(ids) {
			db.prepare(`UPDATE deliveries SET status = 'sending', attempts = attempts + 1, tried_at = ?, next_at = NULL WHERE id IN (${marks(ids)})`).run(now(), ...ids);
		},
		/** @param {number[]} ids */
		sent(ids) {
			db.prepare(`UPDATE deliveries SET status = 'sent', sent_at = ?, error = NULL, since = NULL, next_at = NULL WHERE id IN (${marks(ids)})`).run(now(), ...ids);
		},
		/** @param {number[]} ids @param {string} error */
		failed(ids, error) {
			db.prepare(`UPDATE deliveries SET status = 'failed', error = ?, next_at = NULL WHERE id IN (${marks(ids)})`).run(error, ...ids);
		},
		/** Try these again later, or give up when it has gone on for too long. @param {number[]} ids @param {string} error @param {number} [after] ms, when the other side said how long */
		later(ids, error, after) {
			for (const id of ids) {
				const r = /** @type {any} */ (db.prepare('SELECT since FROM deliveries WHERE id = ?').get(id));
				const since = r?.since ?? now();
				if (now() - since >= GIVE_UP) db.prepare("UPDATE deliveries SET status = 'failed', error = ?, next_at = NULL WHERE id = ?").run(`${error}. Panel próbował przez dobę i przestał`, id);
				else db.prepare("UPDATE deliveries SET status = 'wait', error = ?, since = ?, next_at = ? WHERE id = ?").run(error, since, now() + (after ?? retryDelay(now() - since)), id);
			}
		},
		/** The channel does not work now: what stands behind the message that failed waits as well. @param {Channel} channel @param {number} until */
		hold(channel, until) {
			db.prepare("UPDATE deliveries SET next_at = MAX(COALESCE(next_at, 0), ?), since = COALESCE(since, ?) WHERE channel = ? AND status = 'wait'").run(until, now(), channel);
		},
		/** The channel works again: nothing has to wait for its turn. @param {Channel} channel */
		wake(channel) {
			return !!db.prepare("UPDATE deliveries SET next_at = ? WHERE channel = ? AND status = 'wait'").run(now(), channel).changes;
		},
		/** A person asked for one more try. @param {number} id */
		again(id) {
			return !!db.prepare("UPDATE deliveries SET status = 'wait', next_at = ?, since = NULL, once = 1 WHERE id = ? AND status IN ('wait', 'failed')").run(now(), id).changes;
		},
		/** Too many waiting: the oldest that are not urgent give way. @param {Channel} channel @param {(e: any) => boolean} urgent */
		trim(channel, urgent) {
			const all = this.waiting(channel);
			let over = all.length - MAX_WAITING;
			if (over <= 0) return;
			const order = [...all.filter((r) => !urgent(r.event)), ...all.filter((r) => urgent(r.event))];
			this.failed(order.slice(0, over).map((r) => r.id), 'za dużo wiadomości czekało na wysłanie, więc najstarsze panel pominął');
		},
		prune() {
			db.prepare("DELETE FROM deliveries WHERE status IN ('sent', 'failed') AND at < ?").run(now() - KEEP_DAYS * DAY);
			db.prepare("DELETE FROM deliveries WHERE status IN ('sent', 'failed') AND id NOT IN (SELECT id FROM deliveries WHERE status IN ('sent', 'failed') ORDER BY id DESC LIMIT ?)").run(KEEP_ROWS);
		},
		/** Newest first. @param {{ security: boolean, limit?: number }} o security: messages about accounts are for administrators */
		list({ security, limit = 100 }) {
			return rows(db.prepare(`SELECT * FROM deliveries ${security ? '' : "WHERE json_extract(event, '$.kind') <> 'security'"} ORDER BY id DESC LIMIT ?`).all(limit));
		},
		/** The last message tried on this channel. @param {Channel} channel @returns {{ error: string|null, status: string, since: number|null }|undefined} */
		last(channel) {
			return /** @type {any} */ (db.prepare('SELECT error, status, since FROM deliveries WHERE channel = ? AND tried_at IS NOT NULL ORDER BY tried_at DESC, id DESC LIMIT 1').get(channel));
		},
		/** @returns {number[]} ids of the messages that failed for good */
		failedIds: () => /** @type {any[]} */ (db.prepare("SELECT id FROM deliveries WHERE status = 'failed' ORDER BY id").all()).map((r) => r.id)
	};
}

/** In a copy of the database: messages on their way are the running panel's business, a copy brought back must not send them again. @param {Db} copy */
export function settleCopy(copy) {
	copy.exec("UPDATE deliveries SET status = 'failed', next_at = NULL, error = 'czekała w chwili robienia kopii panelu' WHERE status IN ('wait', 'sending')");
}
