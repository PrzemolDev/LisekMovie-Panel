import { json } from '@sveltejs/kit';
import { whoWatches } from '#lib/server/watching.js';

/** Who is watching now, for confirmations of actions that interrupt watching. Signed-in people only (hooks). */
export async function GET({ locals }) {
	return json(await whoWatches(locals.user?.role), { headers: { 'Cache-Control': 'no-store' } });
}
