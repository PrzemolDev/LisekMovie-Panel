import { app } from '#lib/server/app.js';

export function load({ locals }) {
	if (!locals.user) return { user: null, mode: locals.mode };
	const s = app().collector.get();
	return {
		user: locals.user,
		mode: locals.mode,
		status: { ready: s.ready, updatedAt: s.updatedAt, rate: s.rate, hasToken: s.hasToken, level: s.summary?.level ?? 'info' }
	};
}
