// The weekly report: one message that says whether the server worked, what broke, how much space is left,
// whether there are copies and what was released.
import { getSetting, setSetting } from './db.js';
import { bytes, plural } from '../format.js';
import { LIMITS } from './host.js';
import { notifySettings } from './notify.js';

const DAY = 864e5;
const MIN = 60e3;
/** A panel that was off at the hour still sends the report this many days later. */
const LATE_DAYS = 2;

/** The date, weekday (0 = Sunday) and hour in a time zone. @param {number} t @param {string} tz */
function local(t, tz) {
	const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value]));
	const date = `${p.year}-${p.month}-${p.day}`;
	return { date, day: new Date(date).getUTCDay(), hour: Number(p.hour) };
}

/**
 * The date of the report that should be sent now, or null.
 * @param {{ day: number, hour: number }} at @param {string|null} sent date of the last one; null = never, then a missed day is not made up for
 * @param {string} tz @param {number} [now]
 */
export function due(at, sent, tz, now = Date.now()) {
	for (let back = 0; back <= (sent ? LATE_DAYS : 0); back++) {
		const l = local(now - back * DAY, tz);
		if (l.day !== at.day || (!back && l.hour < at.hour)) continue;
		return !sent || sent < l.date ? l.date : null;
	}
	return null;
}

/** "1 godz. 5 min" @param {number} ms */
function span(ms) {
	const m = Math.max(1, Math.round(ms / MIN));
	return m < 60 ? `${m} min` : `${Math.floor(m / 60)} godz.${m % 60 ? ` ${m % 60} min` : ''}`;
}

/**
 * @param {{ db: import('node:sqlite').DatabaseSync, disks: { mount: string, avail: number, pct: number }[]|null|undefined,
 *   dbBackup: number|null|undefined, panelCopy: number|null, releases: { label: string, tag: string }[], now?: number }} x
 *   disks: null = the machine does not answer, undefined = there is none in the panel; dbBackup: null = there is none, undefined = not known
 */
export function weeklyReport({ db, disks, dbBackup, panelCopy, releases, now = Date.now() }) {
	const from = now - 7 * DAY;
	/** @type {string[]} */
	const lines = [];
	let warn = false;
	const add = (/** @type {boolean} */ good, /** @type {string} */ text) => {
		if (!good) warn = true;
		lines.push(`${good ? '✅' : '⚠️'} ${text}`);
	};

	const up = /** @type {any} */ (db.prepare('SELECT SUM(up) AS up, SUM(total) AS total FROM uptime WHERE h >= ?').get(from));
	if (up.total) {
		const down = up.total - up.up;
		// Rounded down: "100%" must mean that nothing was missed. One sample is one minute.
		add(up.up / up.total >= 0.99, `Serwer działał przez ${String(Math.floor((up.up / up.total) * 1000) / 10).replace('.', ',')}% czasu${down ? ` (przerwy razem: ${span(down * MIN)})` : ''}.`);
	}

	const inc = /** @type {any[]} */ (db.prepare('SELECT title, COUNT(*) AS n, MAX(ended_at IS NULL) AS open FROM incidents WHERE started_at >= ? OR ended_at IS NULL GROUP BY title ORDER BY open DESC, n DESC').all(from));
	if (inc.length) {
		const n = inc.reduce((s, i) => s + i.n, 0);
		add(false, `Awarie: ${n}`);
		for (const i of inc.slice(0, 5)) lines.push(`   • ${i.title}${i.n > 1 ? ` (${i.n} razy)` : ''}${i.open ? ', trwa nadal' : ''}`);
	} else add(true, 'Nie było żadnej awarii.');

	for (const d of disks ?? []) add(d.pct < LIMITS.disk, `Dysk ${d.mount}: wolne ${bytes(d.avail)} (zajęte ${d.pct}%).`);
	if (disks === null) add(false, 'Maszyna nie odpowiada, więc nie wiem, ile jest miejsca.');

	const age = (/** @type {number} */ t) => {
		const d = Math.floor((now - t) / DAY);
		return d < 1 ? 'z ostatniej doby' : `sprzed ${d} ${plural(d, 'dnia', 'dni', 'dni')}`;
	};
	if (dbBackup === null) add(false, 'Nie ma żadnej kopii bazy serwera.');
	else if (dbBackup !== undefined) add(now - dbBackup < 8 * DAY, `Najnowsza kopia bazy serwera jest ${age(dbBackup)}.`);
	add(panelCopy != null && now - panelCopy < 2 * DAY, panelCopy == null ? 'Nie ma żadnej kopii panelu.' : `Najnowsza kopia panelu jest ${age(panelCopy)}.`);

	if (releases.length) lines.push(`🎉 Nowe wersje: ${releases.map((r) => `${r.label} ${r.tag}`).join(', ')}.`);
	return { kind: 'weekly', repo: '', label: 'Panel', title: warn ? '📋 Raport tygodnia: jest co sprawdzić' : '📋 Raport tygodnia: wszystko w porządku', text: lines.join('\n'), url: '', level: warn ? 'warn' : 'ok' };
}

/**
 * Sends the report once a week.
 * @param {{ db: import('node:sqlite').DatabaseSync, build: () => Promise<ReturnType<typeof weeklyReport>>, notify: (events: any[]) => void, log?: (m: string) => void, now?: () => number }} o
 */
export function createWeekly({ db, build, notify, log = console.log, now = Date.now }) {
	let busy = false;
	async function check() {
		const cfg = notifySettings(db);
		if (busy || !cfg.events.weekly || !(cfg.discord || cfg.webhook || cfg.email)) return;
		const date = due(cfg.weekly, getSetting(db, 'weekly_sent', null), cfg.tz, now());
		if (!date) return;
		busy = true;
		try {
			const report = await build();
			setSetting(db, 'weekly_sent', date);
			notify([report]);
		} catch (e) {
			log('weekly: ' + /** @type {Error} */ (e).message);
		} finally {
			busy = false;
		}
	}
	return {
		start: () => void setInterval(check, 5 * MIN).unref?.(),
		check,
		build
	};
}
