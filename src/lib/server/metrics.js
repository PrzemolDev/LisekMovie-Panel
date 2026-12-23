// Long machine history: the minute samples (24 h, kept by host.js) are rolled up into 10-minute
// rows (kept 15 days) and hourly rows (kept 400 days) in the panel's database, so the Maszyna page
// can show a week, a month, three months or a year.

export const METRICS_SCHEMA = `
CREATE TABLE IF NOT EXISTS host_metrics (
  res INTEGER NOT NULL, -- minutes per row: 10 or 60
  t INTEGER NOT NULL,   -- start of the period (ms)
  n INTEGER NOT NULL,   -- minute samples in it
  cpu REAL, cpu_max REAL, mem REAL, temp REAL, temp_max REAL, rx REAL, tx REAL, gpu REAL, disk REAL,
  PRIMARY KEY (res, t)
);
-- the same for the owner's computers (Komputer), each under its own name
CREATE TABLE IF NOT EXISTS pc_metrics (
  pc TEXT NOT NULL, res INTEGER NOT NULL, t INTEGER NOT NULL, n INTEGER NOT NULL,
  cpu REAL, cpu_max REAL, mem REAL, temp REAL, temp_max REAL, rx REAL, tx REAL, gpu REAL, disk REAL,
  PRIMARY KEY (pc, res, t)
);`;

const KEEP = { 10: 15 * 864e5, 60: 400 * 864e5 };
const FIELDS = ['cpu', 'mem', 'temp', 'rx', 'tx', 'gpu', 'disk'];

/** @param {any[]} a @param {string} f */
const avg = (a, f) => {
	const v = a.map((x) => x[f]).filter((x) => x != null && Number.isFinite(x));
	return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
};
/** @param {any[]} a @param {string} f */
const max = (a, f) => {
	const v = a.map((x) => x[f]).filter((x) => x != null && Number.isFinite(x));
	return v.length ? Math.max(...v) : null;
};

/** Which table, and the condition for one computer. @param {string|null} pc */
const place = (pc) => (pc ? { table: 'pc_metrics', only: 'pc = ? AND ', id: [pc] } : { table: 'host_metrics', only: '', id: [] });

/**
 * Store every finished 10-minute and hourly period that the minute samples cover and that is not stored yet.
 * @param {import('node:sqlite').DatabaseSync} db @param {any[]} minutes {t, cpu, mem, temp, rx, tx, gpu, disk} @param {number} now @param {string|null} [pc] one of the owner's computers instead of the server machine
 */
export function rollup(db, minutes, now = Date.now(), pc = null) {
	if (!minutes.length) return 0;
	let added = 0;
	const { table, only, id } = place(pc);
	const ins = db.prepare(`INSERT OR IGNORE INTO ${table} (${pc ? 'pc, ' : ''}res, t, n, cpu, cpu_max, mem, temp, temp_max, rx, tx, gpu, disk) VALUES (${pc ? '?, ' : ''}?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
	for (const res of [10, 60]) {
		const ms = res * 60000;
		const last = /** @type {any} */ (db.prepare(`SELECT MAX(t) AS t FROM ${table} WHERE ${only}res = ?`).get(...id, res))?.t ?? 0;
		const done = Math.floor(now / ms) * ms; // periods that start before this are finished
		/** @type {Map<number, any[]>} */
		const by = new Map();
		for (const p of minutes) {
			const k = Math.floor(p.t / ms) * ms;
			if (k >= done || k <= last) continue;
			(by.get(k) ?? by.set(k, []).get(k))?.push(p);
		}
		for (const [t, a] of [...by].sort((x, y) => x[0] - y[0])) {
			const r = ins.run(...id, res, t, a.length, avg(a, 'cpu'), max(a, 'cpu'), avg(a, 'mem'), avg(a, 'temp'), max(a, 'temp'), avg(a, 'rx'), avg(a, 'tx'), avg(a, 'gpu'), avg(a, 'disk'));
			added += Number(r.changes);
		}
		db.prepare(`DELETE FROM ${table} WHERE ${only}res = ? AND t < ?`).run(...id, res, now - KEEP[/** @type {10|60} */ (res)]);
	}
	return added;
}

/** Chart ranges: label, length, which rows, and how wide one chart point is. */
export const RANGES = /** @type {const} */ ({
	'24h': { label: '24 h', ms: 864e5, res: 0, point: 5 * 60000 },
	'7d': { label: '7 dni', ms: 7 * 864e5, res: 10, point: 30 * 60000 },
	'30d': { label: '30 dni', ms: 30 * 864e5, res: 60, point: 60 * 60000 },
	'90d': { label: '90 dni', ms: 90 * 864e5, res: 60, point: 3 * 60 * 60000 },
	'365d': { label: 'rok', ms: 365 * 864e5, res: 60, point: 12 * 60 * 60000 }
});

/** Average samples into chart points of a given width. @param {any[]} rows @param {number} ms */
export function buckets(rows, ms) {
	/** @type {Map<number, any[]>} */
	const m = new Map();
	for (const p of rows) {
		const k = Math.floor(p.t / ms) * ms;
		(m.get(k) ?? m.set(k, []).get(k))?.push(p);
	}
	return [...m]
		.sort((a, b) => a[0] - b[0])
		.map(([t, a]) => ({ t: t + ms / 2, ...Object.fromEntries(FIELDS.map((f) => [f, avg(a, f)])), cpuMax: max(a, 'cpuMax') ?? max(a, 'cpu'), tempMax: max(a, 'tempMax') ?? max(a, 'temp') }));
}

/**
 * Points for one chart range.
 * @param {import('node:sqlite').DatabaseSync} db @param {string} key @param {any[]} minutes @param {number} now @param {string|null} [pc]
 */
export function series(db, key, minutes, now = Date.now(), pc = null) {
	const { table, only, id } = place(pc);
	const r = RANGES[/** @type {keyof typeof RANGES} */ (key)] ?? RANGES['24h'];
	const from = now - r.ms;
	const rows = r.res
		? /** @type {any[]} */ (db.prepare(`SELECT t, cpu, cpu_max AS cpuMax, mem, temp, temp_max AS tempMax, rx, tx, gpu, disk FROM ${table} WHERE ${only}res = ? AND t >= ? ORDER BY t`).all(...id, r.res, from))
		: minutes.filter((p) => p.t >= from);
	return { points: buckets(rows, r.point), gap: r.point * 2.5, from };
}

/** Oldest stored hour, to grey out ranges with no data yet. @param {import('node:sqlite').DatabaseSync} db @param {string|null} [pc] */
export function oldest(db, pc = null) {
	const { table, id } = place(pc);
	return /** @type {any} */ (db.prepare(`SELECT MIN(t) AS t FROM ${table} ${pc ? 'WHERE pc = ?' : ''}`).get(...id))?.t ?? null;
}
