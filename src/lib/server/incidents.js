// History of failures: what broke, when, for how long and what fixed it. The machine monitor calls
// track() after every look at the machine (once a minute). "What helped" is read from the audit log:
// the last successful repair made in the panel while the failure lasted.
import { LIMITS } from './host.js';

export const INCIDENT_SCHEMA = `
CREATE TABLE IF NOT EXISTS incidents (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL,        -- what is broken: "service", "disk:/", "unit:foo.service"
  kind TEXT NOT NULL,       -- the part of key before ":"
  level TEXT NOT NULL,
  title TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL, -- last time the panel saw it broken
  ended_at INTEGER,
  gap INTEGER NOT NULL DEFAULT 0, -- 1: the panel was off or had no connection near the end, so the time is approximate
  helped TEXT,
  helped_by TEXT
);
CREATE INDEX IF NOT EXISTS incidents_open ON incidents (ended_at, key);
CREATE INDEX IF NOT EXISTS incidents_start ON incidents (started_at);`;

const MIN = 60e3;
const KEEP_MS = 400 * 864e5;
/** The same thing breaking again within this time is one failure, not two. */
const REOPEN_MS = 10 * MIN;
/** No look at the machine for this long: the end is only approximate. */
const GAP_MS = 5 * MIN;

/** Audit entries that can have ended a failure of a kind (SQL LIKE). */
const FIXES = /** @type {Record<string, string[]>} */ ({
	service: ['Uruchom serwer%', 'Zaktualizuj serwer%', 'Przywróć bazę%', 'Cofnij ostatnią zmianę%', 'Uruchom maszynę ponownie%'],
	disk: ['Sprzątanie%', 'Usuń nieużywane obrazy%', '%kosz%'],
	unit: ['Uruchom usługę ponownie', 'Oznacz błąd usługi%', 'Wyłącz usługę', 'Uruchom maszynę ponownie%'],
	update: ['Zaktualizuj%'],
	temp: ['Uruchom serwer ponownie%', 'Tryb pracy:%'],
	down: ['Uruchom maszynę ponownie%']
});

/**
 * What is broken now. Only problems that need fixing: a warning such as "CPU is busy" is not a failure.
 * @param {any} s agent status @param {{ disks: any[], temp: number|null }} r hostReport() of it
 * @returns {{ key: string, level: 'bad'|'warn', title: string }[]}
 */
export function broken(s, r) {
	/** @type {{ key: string, level: 'bad'|'warn', title: string }[]} */
	const out = [];
	const updating = s.update?.state === 'running';
	// The server restarts at the end of its own update: that is not a failure.
	if (!s.service?.running && !updating) out.push({ key: 'service', level: 'bad', title: 'Serwer LisekMovie nie działał' });
	for (const d of r.disks) if (d.pct >= LIMITS.diskBad) out.push({ key: 'disk:' + d.mount, level: 'bad', title: `Dysk ${d.mount} był prawie pełny` });
	for (const d of s.drives ?? []) if (d.smart === false) out.push({ key: 'smart:' + (d.id || d.name), level: 'bad', title: `Dysk ${d.name} zgłaszał awarię (SMART)` });
	if (r.temp != null && r.temp >= LIMITS.tempBad) out.push({ key: 'temp', level: 'warn', title: 'Maszyna się przegrzewała' });
	// systemd counts the server's own unit too; that failure is already above.
	if ((s.system?.failedUnits ?? 0) - (s.service?.state === 'failed' && s.service.manager === 'system' ? 1 : 0) > 0) out.push({ key: 'unit', level: 'warn', title: 'Usługa systemowa z błędem' });
	if (s.update?.state === 'done' && s.update.exit !== 0) out.push({ key: 'update', level: 'warn', title: 'Aktualizacja serwera się nie udała' });
	return out;
}

/** Last successful repair for this kind made in the panel in a time window. @param {import('node:sqlite').DatabaseSync} db @param {string} kind @param {number} from @param {number} to */
function helpedBy(db, kind, from, to) {
	const like = FIXES[kind];
	if (!like) return null;
	return /** @type {{ action: string, user: string }|undefined} */ (
		db.prepare(`SELECT action, user FROM audit WHERE at BETWEEN ? AND ? AND result LIKE 'ok%' AND (${like.map(() => 'action LIKE ?').join(' OR ')}) ORDER BY at DESC, id DESC LIMIT 1`).get(from - MIN, to, ...like)
	) ?? null;
}

/** Was the server stopped on purpose, or is it being restarted, from the panel? @param {import('node:sqlite').DatabaseSync} db @param {number} now */
function onPurpose(db, now) {
	const a = /** @type {any} */ (db.prepare("SELECT at, action FROM audit WHERE result LIKE 'ok%' AND (action = 'Zatrzymaj serwer' OR action LIKE 'Uruchom serwer%' OR action LIKE 'Uruchom maszynę%') ORDER BY at DESC, id DESC LIMIT 1").get());
	return !!a && (a.action === 'Zatrzymaj serwer' || now - a.at < 90e3);
}

/**
 * Open new failures, close the ones that are gone.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ ok: boolean, downSince?: number|null, status?: any, report?: any, watchdog?: boolean }} m
 *   ok false: no connection; everything else about the machine is then unknown and stays as it was
 */
export function track(db, m, now = Date.now()) {
	const open = /** @type {any[]} */ (db.prepare('SELECT * FROM incidents WHERE ended_at IS NULL').all());
	/** @param {{ key: string, level: string, title: string }} b @param {number} at */
	const start = (b, at) => {
		const cur = open.find((o) => o.key === b.key);
		if (cur) return void db.prepare('UPDATE incidents SET seen_at = ? WHERE id = ?').run(now, cur.id);
		const again = /** @type {any} */ (db.prepare('SELECT id FROM incidents WHERE key = ? AND ended_at > ? ORDER BY ended_at DESC LIMIT 1').get(b.key, now - REOPEN_MS));
		if (again) return void db.prepare('UPDATE incidents SET ended_at = NULL, seen_at = ?, helped = NULL, helped_by = NULL WHERE id = ?').run(now, again.id);
		db.prepare('INSERT INTO incidents (key, kind, level, title, started_at, seen_at) VALUES (?, ?, ?, ?, ?, ?)').run(b.key, b.key.split(':')[0], b.level, b.title, at, now);
	};
	/** @param {any} o */
	const end = (o) => {
		const h = helpedBy(db, o.kind, o.started_at, now);
		const auto = !h && o.kind === 'service' && m.watchdog ? 'Strażnik uruchomił serwer ponownie' : null;
		db.prepare('UPDATE incidents SET ended_at = ?, gap = ?, helped = ?, helped_by = ? WHERE id = ?').run(now, now - o.seen_at > GAP_MS ? 1 : 0, h?.action ?? auto, h?.user ?? null, o.id);
	};
	if (!m.ok) {
		if (m.downSince) start({ key: 'down', level: 'bad', title: 'Brak połączenia z maszyną' }, m.downSince);
		return;
	}
	let list = broken(m.status, m.report);
	if (list.some((b) => b.key === 'service') && !open.some((o) => o.key === 'service') && onPurpose(db, now)) list = list.filter((b) => b.key !== 'service');
	for (const b of list) start(b, now);
	for (const o of open) if (!list.some((b) => b.key === o.key)) end(o);
	// The server fell and systemd started it again between two looks: a short failure of its own.
	if (m.watchdog && m.status.service?.running && !open.some((o) => o.key === 'service')) {
		db.prepare("INSERT INTO incidents (key, kind, level, title, started_at, seen_at, ended_at, helped) VALUES ('service', 'service', 'bad', 'Serwer LisekMovie nie działał', ?, ?, ?, 'Strażnik uruchomił serwer ponownie')").run(now, now, now);
	}
	db.prepare('DELETE FROM incidents WHERE ended_at < ?').run(now - KEEP_MS);
}

/**
 * For the page: newest first (ones that last come before all), and what keeps coming back.
 * @param {import('node:sqlite').DatabaseSync} db @param {number} [limit]
 */
export function incidentList(db, limit = 100, now = Date.now()) {
	const rows = /** @type {any[]} */ (db.prepare('SELECT * FROM incidents ORDER BY ended_at IS NOT NULL, started_at DESC, id DESC LIMIT ?').all(limit));
	const often = /** @type {{ key: string, title: string, n: number }[]} */ (
		db.prepare('SELECT key, MAX(title) AS title, COUNT(*) AS n FROM incidents WHERE started_at > ? GROUP BY key HAVING n >= 3 ORDER BY n DESC').all(now - 30 * 864e5)
	);
	const month = /** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM incidents WHERE started_at > ?').get(now - 30 * 864e5)).n;
	const total = /** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM incidents').get()).n;
	return {
		list: rows.map((r) => ({ id: r.id, kind: r.kind, level: r.level, title: r.title, start: r.started_at, end: r.ended_at, seen: r.seen_at, gap: !!r.gap, helped: r.helped, by: r.helped_by })),
		often: often.map((o) => ({ ...o })),
		month,
		total
	};
}
