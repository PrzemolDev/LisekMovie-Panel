// All CI runs across repos in one list, and day-by-day numbers for charts and stat cards.
import { cancelCause, state } from './analyze.js';

/** @param {any} snap collector snapshot */
export function collectRuns(snap) {
	/** @type {any[]} */
	const runs = [];
	for (const r of snap.repos ?? []) {
		if (r.error) continue;
		for (const x of r.runs ?? []) {
			const st = state(x);
			const same = r.runs.filter((/** @type {any} */ y) => y.name === x.name);
			const detail = r.workflows.find((/** @type {any} */ w) => w.latest.id === x.id)?.detail;
			runs.push({
				...x, repo: r.full_name, label: r.label, state: st, isMain: x.branch === r.info.branch, isTag: r.tags.includes(x.branch),
				cause: st === 'cancelled' ? (detail?.cancel ?? cancelCause(x, same, null)) : null,
				queued: Math.max(0, (new Date(x.started).getTime() - new Date(x.created).getTime()) / 60000)
			});
		}
	}
	return runs.sort((a, b) => +new Date(b.created) - +new Date(a.created));
}

const DAY = 86400000;
/** Local (Warsaw) calendar day key. @param {number} t */
const dayKey = (t) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });

/**
 * Runs per day for the last `days` days, oldest first: finished ok/bad/cancelled and average minutes of successful runs.
 * @param {any[]} runs @param {number} days
 */
export function dailyRuns(runs, days = 14, now = Date.now()) {
	/** @type {{day: string, t: number, ok: number, bad: number, cancelled: number, minutes: number, rate: number|null, avg: number|null}[]} */
	const out = [];
	/** @type {Map<string, any>} */
	const by = new Map();
	for (let i = days - 1; i >= 0; i--) {
		const t = now - i * DAY;
		const d = { day: dayKey(t), t, ok: 0, bad: 0, cancelled: 0, minutes: 0, rate: null, avg: null };
		out.push(d);
		by.set(d.day, d);
	}
	for (const r of runs) {
		const d = by.get(dayKey(new Date(r.created).getTime()));
		if (!d || !['ok', 'bad', 'cancelled'].includes(r.state)) continue;
		d[r.state]++;
		if (r.state === 'ok' && r.started && r.updated) d.minutes += Math.max(0, (new Date(r.updated).getTime() - new Date(r.started).getTime()) / 60000);
	}
	for (const d of out) {
		d.rate = d.ok + d.bad ? Math.round((d.ok / (d.ok + d.bad)) * 100) : null;
		d.avg = d.ok ? d.minutes / d.ok : null;
	}
	return out;
}

/** Pass rate and average time over a window of days, and the same for the window before it. @param {ReturnType<typeof dailyRuns>} daily @param {number} n */
export function windowStats(daily, n = 7) {
	const sum = (/** @type {any[]} */ a) => {
		const ok = a.reduce((s, d) => s + d.ok, 0), bad = a.reduce((s, d) => s + d.bad, 0), min = a.reduce((s, d) => s + d.minutes, 0);
		return { ok, bad, rate: ok + bad ? Math.round((ok / (ok + bad)) * 100) : null, avg: ok ? min / ok : null, runs: ok + bad };
	};
	return { now: sum(daily.slice(-n)), before: sum(daily.slice(-2 * n, -n)) };
}
