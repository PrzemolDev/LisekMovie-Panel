import { redirect } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { showOnce } from '#lib/server/setup-state.js';
import { needsToken } from '#lib/server/token-check.js';

export function load({ locals }) {
	if (!locals.user) redirect(303, '/login');
	const codes = showOnce.get(locals.user.id);
	showOnce.delete(locals.user.id);
	if (!codes) redirect(303, '/');
	return { codes, next: needsToken(app(), locals.user) ? '/setup/github' : '/' };
}
