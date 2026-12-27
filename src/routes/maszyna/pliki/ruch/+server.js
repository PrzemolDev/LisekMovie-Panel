// "Is anyone watching now?" for uploads that give way to people watching. null: nobody can tell.
import { error, json } from '@sveltejs/kit';
import { whoWatches } from '#lib/server/watching.js';

export async function GET({ locals }) {
	if (!locals.user) error(401, 'Zaloguj się');
	const w = await whoWatches(undefined).catch(() => null);
	return json({ watching: !w ? null : w.level === 'warn' ? true : w.sure || w.level === 'ok' ? false : null });
}
