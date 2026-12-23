import { redirect, error } from '@sveltejs/kit';
import { building } from '$app/env';
import { RUN, app, hasUsers } from '#lib/server/app.js';
import { SESSION_COOKIE, sha256, userForSession } from '#lib/server/auth.js';
import { audit } from '#lib/server/db.js';
import { ROLES, requiredRole, roleBlock } from '#lib/roles.js';
import { pickLang } from '#lib/i18n.js';
import { crossSite } from '#lib/server/same-site.js';

const OPEN = ['/login', '/setup'];

/** @type {import('@sveltejs/kit/hooks').Handle} */
export async function handle({ event, resolve }) {
	if (building) return resolve(event);
	if (crossSite(event.request, event.url)) return new Response(`Cross-site ${event.request.method} form submissions are forbidden`, { status: 403 });
	const { db, pcAccess } = app();
	const path = event.url.pathname;

	// Behind a proxy a request that did not come through it (the container's own health check) has no address.
	let ip = '';
	try {
		ip = event.getClientAddress();
	} catch {}
	// Opening a page or changing something is being there; a page that refreshes itself is not (see /api/active).
	const active = event.request.method !== 'GET' || /text\/html/.test(event.request.headers.get('accept') ?? '');
	event.locals.user = userForSession(db, event.cookies.get(SESSION_COOKIE), { active, ip });
	event.locals.sid = event.locals.user ? sha256(event.cookies.get(SESSION_COOKIE) ?? '') : null;
	if (ip) pcAccess.saw(ip, event.request.headers.get('host'));
	event.locals.mode = event.cookies.get('lmp_mode') === 'advanced' ? 'advanced' : 'simple';
	const th = event.cookies.get('lmp_theme');
	event.locals.theme = th === 'light' || th === 'dark' ? th : 'auto';
	const lp = event.cookies.get('lmp_lang');
	event.locals.langPref = lp === 'pl' || lp === 'en' ? lp : 'auto';
	event.locals.lang = pickLang(lp, event.request.headers.get('accept-language'));
	event.locals.density = event.cookies.get('lmp_density') === 'compact' ? 'compact' : 'comfortable';
	event.locals.look = event.cookies.get('lmp_look') === 'classic' ? 'classic' : 'modern';

	// The public status page, only when switched on (PANEL_PUBLIC_STATUS=1).
	const isOpen = OPEN.some((p) => path === p || path.startsWith(p + '/')) || (process.env.PANEL_PUBLIC_STATUS === '1' && (path === '/status' || path === '/status/json'));
	if (!event.locals.user && !isOpen && !path.startsWith('/_app/')) {
		if (path.startsWith('/api/')) error(401, 'Zaloguj się');
		redirect(303, hasUsers(db) ? '/login' : '/setup');
	}

	// Roles: every change (form action or API write) is checked here, so no page can forget it.
	const user = event.locals.user;
	if (user && !isOpen && event.request.method !== 'GET' && event.request.method !== 'HEAD') {
		const action = [...event.url.searchParams.keys()].find((k) => k.startsWith('/'))?.slice(1) ?? (path.startsWith('/api/') ? '' : 'default');
		let form = /** @type {FormData|null} */ (null);
		if (/form/.test(event.request.headers.get('content-type') ?? '')) form = await event.request.clone().formData().catch(() => null);
		const need = requiredRole(event.route.id, action, (n) => (form?.getAll(n) ?? []).map(String));
		const why = roleBlock(user.role, need);
		if (why) {
			audit(db, user.name, 'Odmowa: za niska rola', `${event.route.id ?? path}${action ? '?/' + action : ''}`, `${ROLES[user.role].label}, potrzeba: ${ROLES[need].label}`);
			// An enhanced form gets an ordinary failed action, so the page shows the reason as a toast.
			if (event.request.headers.get('x-sveltekit-action') === 'true') {
				return new Response(JSON.stringify({ type: 'failure', status: 403, data: JSON.stringify([{ actError: 1, err: 1, error: 1 }, why]) }), { headers: { 'Content-Type': 'application/json' } });
			}
			error(403, why);
		}
	}

	// Compact density is an advanced-mode setting.
	const density = event.locals.mode === 'advanced' ? event.locals.density : 'comfortable';
	const res = await resolve(event, {
		transformPageChunk: ({ html }) => html.replace('<html lang="en">', `<html lang="${event.locals.lang}" data-theme="${event.locals.theme}" data-density="${density}">`)
	});
	if (path === '/login') res.headers.set('X-Panel-Run', RUN);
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
	if (building) return;
	app();
	// The server has closed its connections: leave, or the background checks would keep the program alive for ever.
	/** @type {any} */ (process).once('sveltekit:shutdown', () => process.exit(0));
}
