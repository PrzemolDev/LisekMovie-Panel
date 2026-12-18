import { app } from '#lib/server/app.js';
import { cancelCause, ciStats, state } from '#lib/server/analyze.js';

export function load({ url }) {
	const s = app().collector.get();
	/** @type {any[]} */
	const runs = [];
	for (const r of s.repos) {
		if (r.error) continue;
		for (const x of r.runs) {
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
	runs.sort((a, b) => +new Date(b.created) - +new Date(a.created));
	const done = runs.filter((r) => ['ok', 'bad', 'cancelled'].includes(r.state));
	return {
		runs: runs.slice(0, 400),
		ciStats: ciStats(runs, 14),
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
