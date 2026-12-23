// Terminal stream: GET ?id= sends what the machine prints (server-sent events, base64),
// POST ?id= with {"d": "keys"} sends keys. Only the administrator who opened the session.
import { error, json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { canDo } from '#lib/roles.js';
import { eventStream } from '#lib/server/term-stream.js';

/** @param {App.Locals} locals @param {URL} url */
function session(locals, url) {
	if (!locals.user || !canDo(locals.user.role, 'admin')) error(403, 'Tylko administrator.');
	const s = app().terminals.get(String(url.searchParams.get('id') ?? ''), locals.user.id);
	if (!s) error(404, 'Ta sesja terminala już się skończyła.');
	return s;
}

export function GET({ locals, url }) {
	const s = session(locals, url);
	return eventStream(app().terminals, s);
}

export async function POST({ locals, url, request }) {
	// JSON body: a page on another site cannot send this without the browser asking first (CORS).
	if (!/^application\/json\b/.test(request.headers.get('content-type') ?? '')) error(415, 'JSON');
	const origin = request.headers.get('origin');
	if (origin && origin !== url.origin) error(403, 'Zła strona');
	const s = session(locals, url);
	const body = await request.json().catch(() => ({}));
	const d = typeof body?.d === 'string' ? body.d : '';
	if (d.length > 65536) error(413, 'Za dużo naraz.');
	return json({ ok: app().terminals.input(s, d) });
}
