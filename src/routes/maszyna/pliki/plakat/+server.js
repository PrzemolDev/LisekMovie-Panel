// A small poster from TMDB (?p=/name.jpg), passed on so that the browser asks only the panel. Operator.
import { error } from '@sveltejs/kit';
import { canDo } from '#lib/roles.js';
import { posterOf } from '#lib/server/tmdb.js';

export async function GET({ url, locals }) {
	if (!canDo(locals.user?.role, 'operator')) error(403, 'Ta akcja wymaga roli Operator.');
	const b = await posterOf(url.searchParams.get('p') ?? '');
	if (!b) error(404, 'Nie ma takiego plakatu.');
	const type = b[0] === 0x89 ? 'image/png' : b[0] === 0x52 ? 'image/webp' : 'image/jpeg';
	return new Response(new Uint8Array(b), { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=604800', 'X-Content-Type-Options': 'nosniff' } });
}
