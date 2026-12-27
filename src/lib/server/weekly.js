// The weekly report: one message that says whether the server worked, what broke, how much space is left,
// whether there are copies and what was released.
import { getSetting, setSetting } from './db.js';
import { bytes, plural, span } from '../format.js';
import { LIMITS } from './host.js';
import { notifySettings } from './notify.js';

const DAY = 864e5;
const HOUR = 3600e3;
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

const FROM_DAY = ['niedzieli', 'poniedziałku', 'wtorku', 'środy', 'czwartku', 'piątku', 'soboty'];

/** "18–24 grudnia 2026" @param {string} a first date @param {string} b last date */
function range(a, b) {
	const f = (/** @type {string} */ d, /** @type {Intl.DateTimeFormatOptions} */ o) => new Intl.DateTimeFormat('pl-PL', { timeZone: 'UTC', ...o }).format(new Date(d));
	const last = f(b, { day: 'numeric', month: 'long', year: 'numeric' });
	if (a.slice(0, 7) === b.slice(0, 7)) return `${Number(a.slice(8))}–${last}`;
	return `${f(a, { day: 'numeric', month: 'long', ...(a.slice(0, 4) === b.slice(0, 4) ? {} : { year: 'numeric' }) })} – ${last}`;
}

/** "System" for the main disk, otherwise the last part of its path. @param {string} mount */
const diskName = (mount) => mount.split(/[\\/]/).filter(Boolean).pop() || 'System';
/** Free space in few characters, for a phone. @param {number} n */
const short = (n) => (n >= 1024 ** 4 ? `${(n / 1024 ** 4).toFixed(1).replace('.', ',')}\u00a0TB` : n >= 1024 ** 3 ? `${Math.round(n / 1024 ** 3)}\u00a0GB` : bytes(n));

/**
 * The last seven days, today included. The text is for e-mail and other programs, `report` for the Discord card (discord.js).
 * @param {{ db: import('node:sqlite').DatabaseSync, disks: { mount: string, avail: number, pct: number }[]|null|undefined,
 *   dbBackup: number|null|undefined, panelCopy: number|null, releases: { label: string, tag: string, url?: string }[], tz?: string, now?: number }} x
 *   disks: null = the machine does not answer, undefined = there is none in the panel; dbBackup: null = there is none, undefined = not known;
 *   releases: the newest of each program first
 */
export function weeklyReport({ db, disks, dbBackup, panelCopy, releases, tz = 'Europe/Warsaw', now = Date.now() }) {
	const today = local(now, tz).date;
	const dates = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(today) - (6 - i) * DAY).toISOString().slice(0, 10));
	let from = Math.floor(now / HOUR) * HOUR;
	while (local(from - HOUR, tz).date >= dates[0]) from -= HOUR;

	/** What needs a look, in plain sentences. @type {string[]} */
	const todo = [];
	/** @type {string[]} */
	const lines = [];
	const add = (/** @type {boolean} */ good, /** @type {string} */ text) => {
		if (!good) todo.push(text);
		lines.push(`${good ? '✅' : '⚠️'} ${text}`);
	};

	const inc = /** @type {any[]} */ (db.prepare('SELECT title, COUNT(*) AS n, MAX(ended_at IS NULL) AS open, SUM(COALESCE(ended_at, ?) - MAX(started_at, ?)) AS ms FROM incidents WHERE started_at >= ? OR ended_at IS NULL OR ended_at > ? GROUP BY title ORDER BY open DESC, n DESC').all(now, from, from, from));
	const failures = inc.reduce((s, i) => s + i.n, 0);

	const rows = /** @type {{ h: number, up: number, total: number }[]} */ (db.prepare('SELECT h, up, total FROM uptime WHERE h >= ? ORDER BY h').all(from));
	/** @type {{ title: string, days: string, small: string }|null} */
	let server = null;
	if (rows.length) {
		const days = dates.map(() => ({ up: 0, total: 0 }));
		let up = 0, total = 0;
		for (const r of rows) {
			up += r.up;
			total += r.total;
			const d = days[dates.indexOf(local(r.h, tz).date)];
			if (d) (d.up += r.up), (d.total += r.total);
		}
		const down = total - up;
		// Rounded down: "100%" must mean that nothing was missed. One sample is one minute.
		const pct = `${String(Math.floor((up / total) * 1000) / 10).replace('.', ',')}%`;
		// A panel that has only just begun to measure must not speak of the whole week.
		const first = /** @type {any} */ (db.prepare('SELECT MIN(h) AS h FROM uptime').get()).h;
		const since = first > from ? new Intl.DateTimeFormat('pl-PL', { timeZone: tz, day: 'numeric', month: 'long' }).format(first) : '';
		const pauses = down ? `przerwy razem: ${span(down * MIN)}` : 'bez przerw';
		const text = `Serwer działał przez ${pct} czasu (${pauses}${since ? `; panel mierzy od ${since}` : ''}).`;
		// A failure on the list below says the same with its reason.
		if (up / total < 0.99 && failures) lines.push(`⚠️ ${text}`);
		else add(up / total >= 0.99, text);
		server = {
			title: `Serwer działał ${pct} czasu`,
			days: days.map((d) => (!d.total ? '⬛' : d.up / d.total >= 0.99 ? '🟩' : d.up / d.total >= 0.5 ? '🟧' : '🟥')).join(''),
			small: [`od ${FROM_DAY[new Date(dates[0]).getUTCDay()]} do dzisiaj`, failures ? `${failures} ${plural(failures, 'awaria', 'awarie', 'awarii')}` : '', pauses, since ? `panel mierzy od ${since}, wcześniej brak danych` : ''].filter(Boolean).join(' · ')
		};
	}

	if (failures) {
		lines.push(`⚠️ Awarie: ${failures}`);
		for (const i of inc.slice(0, 5)) {
			const text = `${i.title} (${i.n > 1 ? `${i.n} razy, ` : ''}${span(i.ms)}${i.open ? ', trwa nadal' : ''})`;
			lines.push(`   • ${text}`);
			todo.push(`${text}.`);
		}
	} else add(true, 'Nie było żadnej awarii.');

	for (const d of disks ?? []) add(d.pct < LIMITS.disk, `Dysk ${d.mount}: wolne ${bytes(d.avail)} (zajęte ${d.pct}%).`);
	if (disks === null) add(false, 'Maszyna nie odpowiada, więc nie wiem, ile jest miejsca.');

	const age = (/** @type {number} */ t) => {
		const d = Math.floor((now - t) / DAY);
		return d < 1 ? 'z ostatniej doby' : `sprzed ${d} ${plural(d, 'dnia', 'dni', 'dni')}`;
	};
	/** @type {{ name: string, when: string, good: boolean }[]} */
	const copies = [];
	const copy = (/** @type {string} */ name, /** @type {string} */ of, /** @type {number|null} */ at, /** @type {number} */ days) => {
		const good = at != null && now - at < days * DAY;
		add(good, at == null ? `Nie ma żadnej kopii ${of}.` : `Najnowsza kopia ${of} jest ${age(at)}.`);
		copies.push({ name, when: at == null ? 'nie ma żadnej' : age(at), good });
	};
	if (dbBackup !== undefined) copy('Baza serwera', 'bazy serwera', dbBackup, 8);
	copy('Panel', 'panelu', panelCopy, 2);

	/** @type {{ label: string, tag: string, url?: string, older: number }[]} */
	const newest = [];
	for (const r of releases) {
		const had = newest.find((x) => x.label === r.label);
		if (had) had.older++;
		else newest.push({ ...r, older: 0 });
	}
	if (newest.length) lines.push(`🎉 Nowe wersje: ${newest.map((r) => `${r.label} ${r.tag}`).join(', ')}.`);

	return {
		kind: 'weekly', repo: '', label: 'Panel', title: todo.length ? '📋 Raport tygodnia: jest co sprawdzić' : '📋 Raport tygodnia: wszystko w porządku', text: lines.join('\n'), url: '', level: todo.length ? 'warn' : 'ok',
		page: '/', pageButton: 'Otwórz panel',
		report: { range: range(dates[0], today), todo, server, disks: (disks ?? []).map((d) => ({ name: diskName(d.mount), pct: d.pct, free: short(d.avail) })), copies, releases: newest }
	};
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
			// First in the queue, then "done": the other way round a panel closed in between would lose a week.
			notify([{ ...report, key: `weekly|${date}` }]);
			setSetting(db, 'weekly_sent', date);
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
