import { json, error } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { markAlerts } from '#lib/server/alert-reads.js';

/** Mark bell alerts as read or unread for the signed-in person: { keys: string[], read: boolean }. */
export async function POST({ request, locals }) {
	if (!locals.user) error(401);
	const body = await request.json().catch(() => null);
	if (!body || !Array.isArray(body.keys)) error(400, 'keys');
	return json({ ok: true, changed: markAlerts(app().db, locals.user.id, body.keys, body.read !== false) });
}
