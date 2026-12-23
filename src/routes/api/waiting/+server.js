// The dangerous action that waits its 30 seconds: GET says how it ended, POST {"cancel": id} calls it off.
import { error, json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';

export const GET = () => json({ waiting: app().delayed.get(), last: app().delayed.last() }, { headers: { 'Cache-Control': 'no-store' } });

export async function POST({ request, locals }) {
	const id = Number((await request.json().catch(() => null))?.cancel);
	if (!Number.isInteger(id)) error(400, 'Zły numer.');
	return json({ ok: app().delayed.cancel(id, locals.user?.name ?? '?') });
}
