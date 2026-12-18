import { redirect } from '@sveltejs/kit';
import { showOnce } from '#lib/server/setup-state.js';

export function load({ locals }) {
	if (!locals.user) redirect(303, '/login');
	const codes = showOnce.get(locals.user.id);
	showOnce.delete(locals.user.id);
	if (!codes) redirect(303, '/');
	return { codes };
}
