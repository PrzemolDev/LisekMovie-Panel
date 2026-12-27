// All CI runs across repos in one list, and day-by-day numbers for charts and stat cards.
import { cancelCause, state } from './analyze.js';
import { dayKey, lastDays } from './days.js';

/** @param {any} snap collector snapshot */
export function collectRuns(snap) {
	/** @type {any[]} */
	const runs = [];
	for (const r of snap.repos ?? []) {
		if (r.error) continue;
		const all = r.history ?? r.runs ?? [];
		for (const x of all) {
			const st = state(x);
			const same = st === 'cancelled' ? all.filter((/** @type {any} */ y) => y.name === x.name) : [];
			const detail = r.workflows.find((/** @type {any} */ w) => (w.result ?? w.latest).id === x.id)?.detail;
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

/**
 * Since which day the numbers are full for every app. The collector asks GitHub for the whole window, but GitHub may
 * not answer or its limit may run low; then the page has to say so instead of showing a part as the whole.
 * @param {any} snap collector snapshot @param {number} days @returns {{ complete: boolean, from: string|null, missing: string[] }}
 */
export function coverage(snap, days, now = Date.now()) {
	const first = lastDays(days, now)[0].day;
	const known = (/** @type {any} */ r) => (r.runsUnread || r.historyFrom == null ? null : r.historyFrom === 0 ? '' : dayKey(r.historyFrom + DAY));
	const cut = (snap.repos ?? []).filter((/** @type {any} */ r) => !r.error).map((/** @type {any} */ r) => ({ label: r.label, from: known(r) })).filter((/** @type {any} */ r) => r.from === null || r.from > first);
	const froms = cut.map((/** @type {any} */ r) => r.from);
	return { complete: !cut.length, from: froms.length && !froms.includes(null) ? froms.sort().at(-1) : null, missing: cut.map((/** @type {any} */ r) => r.label) };
}

/**
 * Runs per day for the last `days` days, oldest first: finished ok/bad/cancelled, average minutes of successful runs
 * and average minutes spent waiting for a GitHub machine.
 * @param {any[]} runs @param {number} days
 */
export function dailyRuns(runs, days = 14, now = Date.now()) {
	/** @type {{day: string, t: number, ok: number, bad: number, cancelled: number, minutes: number, rate: number|null, avg: number|null, waited: number, wait: number|null}[]} */
	const out = [];
	/** @type {Map<string, any>} */
	const by = new Map();
	for (const { day, t } of lastDays(days, now)) {
		const d = { day, t, ok: 0, bad: 0, cancelled: 0, minutes: 0, rate: null, avg: null, waited: 0, wait: null };
		out.push(d);
		by.set(d.day, d);
	}
	for (const r of runs) {
		const d = by.get(dayKey(new Date(r.created).getTime()));
		if (!d || !['ok', 'bad', 'cancelled'].includes(r.state)) continue;
		d[r.state]++;
		d.waited += r.queued ?? 0;
		if (r.state === 'ok' && r.started && r.updated) d.minutes += Math.max(0, (new Date(r.updated).getTime() - new Date(r.started).getTime()) / 60000);
	}
	for (const d of out) {
		d.rate = d.ok + d.bad ? Math.round((d.ok / (d.ok + d.bad)) * 100) : null;
		d.avg = d.ok ? d.minutes / d.ok : null;
		d.wait = d.ok + d.bad + d.cancelled ? d.waited / (d.ok + d.bad + d.cancelled) : null;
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

/**
 * Commits, finished test runs and releases per day, oldest first. GitHub gives the panel only the newest items of
 * each list, so the days start where every list is still complete: a day is never shown with part of its events.
 * @param {any[]} repos collector repos @param {number} days
 * @param {{ runs: number, commits: number, releases: number }} caps how many items the collector asks for
 */
export function dailyActivity(repos, days = 14, now = Date.now(), caps = { runs: 50, commits: 20, releases: 15 }) {
	/** @type {{day: string, t: number, commit: number, ci: number, release: number}[]} */
	const out = [];
	for (const { day, t } of lastDays(days, now)) out.push({ day, t, commit: 0, ci: 0, release: 0 });
	const by = new Map(out.map((d) => [d.day, d]));
	let from = '';
	/** @param {any[]} list @param {number} cap @param {(x: any) => string} at @param {'commit'|'ci'|'release'} kind @param {(x: any) => boolean} [keep] */
	const add = (list, cap, at, kind, keep = () => true) => {
		const known = (list ?? []).filter((x) => at(x));
		for (const x of known) {
			const d = by.get(dayKey(new Date(at(x)).getTime()));
			if (d && keep(x)) d[kind]++;
		}
		// The list was cut: its oldest day may miss events, so start on the day after.
		if ((list ?? []).length >= cap && known.length) {
			const oldest = Math.min(...known.map((x) => new Date(at(x)).getTime()));
			const next = dayKey(oldest + DAY);
			if (next > from) from = next;
		}
	};
	for (const r of repos ?? []) {
		if (r.error) continue;
		add(r.commits, caps.commits, (x) => x.date, 'commit');
		add(r.runs, caps.runs, (x) => x.created, 'ci', (x) => ['ok', 'bad', 'cancelled'].includes(state(x)));
		add(r.releases, caps.releases, (x) => x.date, 'release', (x) => !x.draft && !x.helper);
	}
	return out.filter((d) => d.day >= from);
}
