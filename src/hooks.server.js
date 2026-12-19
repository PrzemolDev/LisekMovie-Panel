import { redirect, error } from '@sveltejs/kit';
import { building } from '$app/env';
import { app, hasUsers } from '#lib/server/app.js';
import { SESSION_COOKIE, userForSession } from '#lib/server/auth.js';

const OPEN = ['/login', '/setup'];

/** @type {import('@sveltejs/kit/hooks').Handle} */
export async function handle({ event, resolve }) {
	if (building) return resolve(event);
	const { db } = app();
	const path = event.url.pathname;

	event.locals.user = userForSession(db, event.cookies.get(SESSION_COOKIE));
	event.locals.mode = event.cookies.get('lmp_mode') === 'advanced' ? 'advanced' : 'simple';
	const th = event.cookies.get('lmp_theme');
	event.locals.theme = th === 'light' || th === 'dark' ? th : 'auto';
	event.locals.density = event.cookies.get('lmp_density') === 'compact' ? 'compact' : 'comfortable';

	const isOpen = OPEN.some((p) => path === p || path.startsWith(p + '/'));
	if (!event.locals.user && !isOpen && !path.startsWith('/_app/')) {
		if (path.startsWith('/api/')) error(401, 'Zaloguj się');
		redirect(303, hasUsers(db) ? '/login' : '/setup');
	}

	// Compact density is an advanced-mode setting.
	const density = event.locals.mode === 'advanced' ? event.locals.density : 'comfortable';
	const res = await resolve(event, {
		transformPageChunk: ({ html }) => html.replace('<html lang="en">', `<html lang="pl" data-theme="${event.locals.theme}" data-density="${density}">`)
	});
	res.headers.set('X-Content-Type-Options', 'nosniff');
	res.headers.set('Referrer-Policy', 'same-origin');
	res.headers.set('X-Frame-Options', 'DENY');
	res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
	if (event.url.protocol === 'https:') res.headers.set('Strict-Transport-Security', 'max-age=31536000');
	if (event.locals.user) res.headers.set('Cache-Control', 'private, no-store');
	return res;
}

/** Start the database and the GitHub checks as soon as the server starts, not on the first visit. */
export function init() {
	if (!building) app();
}
