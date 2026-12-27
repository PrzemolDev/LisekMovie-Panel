// The history of added files: GET ?before=&q=&state= lists it, POST notes an upload that failed or was given up
// (finished ones are written by the panel itself) or adds what the page learnt later about its own upload.
import { error, json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { canDo } from '#lib/roles.js';
import { addChecks, listTransfers, noteTransfer } from '#lib/server/transfers.js';

export function GET({ url, locals }) {
	if (!locals.user) error(401, 'Zaloguj się');
	const before = Number(url.searchParams.get('before')) || undefined, state = url.searchParams.get('state') ?? '';
	return json(listTransfers(app().db, { before, q: (url.searchParams.get('q') ?? '').slice(0, 100), state: ['ok', 'bad', 'cancelled'].includes(state) ? state : '' }));
}

export async function POST({ request, locals }) {
	if (!canDo(locals.user?.role, 'operator') || !locals.user) error(403, 'Ta akcja wymaga roli Operator.');
	const b = await request.json().catch(() => null);
	if (!b || typeof b !== 'object') error(400, 'Złe dane.');
	const { db } = app(), flag = (/** @type {any} */ v) => (v === true || v === false ? v : null);
	if (b.id != null) return json({ ok: addChecks(db, Number(b.id) || 0, locals.user.name, { ...(b.server != null ? { server: flag(b.server) } : {}), ...(b.pictures != null ? { pictures: flag(b.pictures) } : {}), ...(b.tracks != null ? { tracks: flag(b.tracks) } : {}) }) });
	if (!['bad', 'cancelled'].includes(b.state) || typeof b.title !== 'string' || typeof b.path !== 'string') error(400, 'Złe dane.');
	return json({ ok: true, id: noteTransfer(db, { user: locals.user.name, kind: 'upload', title: b.title, path: b.path, library: typeof b.library === 'string' ? b.library.slice(0, 100) : null, size: Math.max(0, Math.round(Number(b.size) || 0)), state: b.state, message: typeof b.message === 'string' ? b.message : null }) });
}
