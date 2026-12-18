import { redirect } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { SESSION_COOKIE, deleteSession } from '#lib/server/auth.js';

export function load() {
	redirect(303, '/');
}

export const actions = {
	default: ({ cookies }) => {
		deleteSession(app().db, cookies.get(SESSION_COOKIE));
		cookies.delete(SESSION_COOKIE, { path: '/' });
		redirect(303, '/login');
	}
};
