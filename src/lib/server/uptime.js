// Is the LisekMovie server up? One sample a minute, counted per hour in the panel's database
// (kept 400 days), for the public status page (/status). What counts as "up": the server answers
// /api/health at LISEK_SERVER_URL; without that address, the machine's server service runs.

export const UPTIME_SCHEMA = `
CREATE TABLE IF NOT EXISTS uptime (
  h INTEGER PRIMARY KEY, -- start of the hour (ms)
  up INTEGER NOT NULL,
  total INTEGER NOT NULL
);`;

const HOUR = 3600e3;

/**
 * Current state from the probes: true / false, or null when nothing is set up or not checked yet.
 * @param {{ configured: boolean, ok: boolean, checkedAt: string|null }} probe server probe state
 * @param {{ configured: boolean, ok: boolean, status: any, off?: boolean }} host machine state
 */
export function serverUp(probe, host) {
	if (probe.configured) return probe.checkedAt ? probe.ok : null;
	if (host.configured && !host.off) return host.status ? !!(host.ok && host.status.service?.running) : null;
	return null;
}

/** @param {import('node:sqlite').DatabaseSync} db @param {boolean} up @param {number} now */
export function recordUptime(db, up, now = Date.now()) {
	const h = Math.floor(now / HOUR) * HOUR;
	db.prepare('INSERT INTO uptime (h, up, total) VALUES (?, ?, 1) ON CONFLICT(h) DO UPDATE SET up = up + excluded.up, total = total + 1').run(h, up ? 1 : 0);
	db.prepare('DELETE FROM uptime WHERE h < ?').run(now - 400 * 864e5);
}

/**
 * Uptime for the status page: percentages for 24 h / 7 / 30 / 90 days and one bar per day (90 days).
 * Days without samples (panel off) are "no data", not "down".
 * @param {import('node:sqlite').DatabaseSync} db @param {number} now
 */
export function uptimeSummary(db, now = Date.now()) {
	const rows = /** @type {{h: number, up: number, total: number}[]} */ (db.prepare('SELECT h, up, total FROM uptime WHERE h >= ? ORDER BY h').all(now - 91 * 864e5));
	const pct = (/** @type {number} */ ms) => {
		let up = 0, total = 0;
		for (const r of rows) if (r.h >= now - ms) (up += r.up), (total += r.total);
		return total ? Math.floor((up / total) * 10000) / 100 : null;
	};
	const dayStart = (/** @type {number} */ t) => {
		const d = new Date(t);
		d.setHours(0, 0, 0, 0);
		return d.getTime();
	};
	/** @type {{ day: number, up: number, total: number }[]} */
	const days = [];
	const today = dayStart(now);
	for (let i = 89; i >= 0; i--) {
		const d = new Date(today);
		d.setDate(d.getDate() - i);
		days.push({ day: d.getTime(), up: 0, total: 0 });
	}
	for (const r of rows) {
		const k = days.findIndex((d, i) => r.h >= d.day && (i === days.length - 1 || r.h < days[i + 1].day));
		if (k >= 0) (days[k].up += r.up), (days[k].total += r.total);
	}
	return { day: pct(864e5), week: pct(7 * 864e5), month: pct(30 * 864e5), quarter: pct(90 * 864e5), days };
}

/**
 * Remember when the state last changed (for "działa od…"). Returns that time.
 * @param {import('node:sqlite').DatabaseSync} db @param {boolean} up @param {number} now
 */
export function noteState(db, up, now = Date.now()) {
	const row = /** @type {any} */ (db.prepare("SELECT value FROM settings WHERE key = 'uptime_state'").get());
	let st = null;
	try {
		st = row ? JSON.parse(row.value) : null;
	} catch {}
	if (!st || st.up !== up) {
		st = { up, at: now };
		db.prepare("INSERT INTO settings (key, value) VALUES ('uptime_state', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(st));
	}
	return st.at;
}

/** When the current state started, if the panel saw it start. @param {import('node:sqlite').DatabaseSync} db @param {boolean} up */
export function since(db, up) {
	const row = /** @type {any} */ (db.prepare("SELECT value FROM settings WHERE key = 'uptime_state'").get());
	try {
		const st = row ? JSON.parse(row.value) : null;
		return st && st.up === up ? st.at : null;
	} catch {
		return null;
	}
}
