import { app } from '#lib/server/app.js';

export function load({ locals }) {
	if (!locals.user) return { user: null, mode: locals.mode };
	const { collector, updater } = app();
	const s = collector.get();
	const u = updater.get();
	return {
		user: locals.user,
		mode: locals.mode,
		status: { ready: s.ready, updatedAt: s.updatedAt, rate: s.rate, hasToken: s.hasToken, level: s.summary?.level ?? 'info' },
		panelUpdate: u.behind > 0 ? u.behind : 0
	};
}
