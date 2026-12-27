import { app } from '#lib/server/app.js';
import { ciStats } from '#lib/server/analyze.js';
import { collectRuns, coverage, dailyRuns } from '#lib/server/runs.js';

export function load({ url }) {
	const s = app().collector.get();
	const runs = collectRuns(s);
	const done = runs.filter((r) => ['ok', 'bad', 'cancelled'].includes(r.state));
	return {
		runs: runs.slice(0, 400),
		ciStats: ciStats(runs, 14),
		daily: dailyRuns(runs, 30),
		coverage: { 14: coverage(s, 14), 30: coverage(s, 30) },
		repoCi: s.repos.filter((/** @type {any} */ r) => !r.error).map((/** @type {any} */ r) => ({ full_name: r.full_name, label: r.label, level: r.ci?.level, unread: !!r.ci?.unread, title: r.ci?.title ?? '' })),
		repos: s.repos.map((/** @type {any} */ r) => ({ full_name: r.full_name, label: r.label })),
		initialRepo: url.searchParams.get('repo') ?? '',
		stats: {
			total: done.length,
			ok: done.filter((r) => r.state === 'ok').length,
			bad: done.filter((r) => r.state === 'bad').length,
			cancelledGithub: done.filter((r) => r.state === 'cancelled' && r.cause?.cause !== 'manual').length,
			cancelledOther: done.filter((r) => r.state === 'cancelled' && r.cause?.cause === 'manual').length,
			running: runs.filter((r) => r.state === 'run' || r.state === 'queued').length
		}
	};
}
