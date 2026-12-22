import { app } from '#lib/server/app.js';
import { DEFAULT_SETTINGS } from '#lib/server/defaults.js';
import { getSetting } from '#lib/server/db.js';
import { daysSince } from '#lib/server/analyze.js';
import { dailyActivity } from '#lib/server/runs.js';

export function load() {
	const { collector, db } = app();
	const s = collector.get();
	const settings = { ...DEFAULT_SETTINGS, ...getSetting(db, 'settings', {}) };
	const ok = s.repos.filter((/** @type {any} */ r) => !r.error);
	return {
		events: s.events,
		daily: dailyActivity(ok),
		repos: s.repos.map((/** @type {any} */ r) => ({ full_name: r.full_name, label: r.label })),
		pulls: ok.flatMap((/** @type {any} */ r) => r.pulls.map((/** @type {any} */ p) => ({ ...p, label: r.label, repo: r.full_name }))),
		issues: ok.flatMap((/** @type {any} */ r) => r.issues.map((/** @type {any} */ i) => ({ ...i, label: r.label, repo: r.full_name }))),
		dormant: ok
			.map((/** @type {any} */ r) => ({ label: r.label, full_name: r.full_name, days: daysSince(r.info.pushed) ?? 0 }))
			.filter((/** @type {any} */ r) => r.days >= settings.dormantDays)
			.sort((/** @type {any} */ a, /** @type {any} */ b) => b.days - a.days),
		dormantDays: settings.dormantDays
	};
}
