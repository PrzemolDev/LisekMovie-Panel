// The number of a film (or a series: &kind=series) for its folder's name: ?q=title&y=year. ?id=imdbid-tt0133093&q=title
// checks a number that a name came with. With a TMDB key also posters, descriptions and lengths; otherwise, or when
// TMDB does not answer, Wikidata. Only a title, a year or a number leaves the panel. `tag` is what stands in the brackets.
import { error, json } from '@sveltejs/kit';
import { canDo } from '#lib/roles.js';
import { episodesOf, tmdbKey } from '#lib/server/tmdb.js';
import { lookUp, numberIs } from '#lib/server/film-id.js';

export async function GET({ url, locals }) {
	if (!canDo(locals.user?.role, 'operator')) error(403, 'Ta akcja wymaga roli Operator.');
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200), y = Number(url.searchParams.get('y'));
	const kind = url.searchParams.get('kind') === 'series' ? 'series' : 'film';
	const year = y >= 1888 && y <= 2200 ? y : null;
	const m = /^(imdb|tmdb|tvdb)id-(tt\d{5,10}|\d{1,10})$/.exec(url.searchParams.get('id') ?? '');
	if (m) return json(await numberIs(/** @type {any} */ (m[1]), m[2], q, year, kind));
	// Which episodes a series has and when they came out: only TMDB knows, so only with a key.
	const show = /^\d{1,10}$/.exec(url.searchParams.get('episodes') ?? '')?.[0];
	if (show) return json({ episodes: tmdbKey() ? await episodesOf(show, tmdbKey()).catch(() => []) : [] });
	if (!q) error(400, 'Brak tytułu.');
	return json(await lookUp(q, year, kind));
}
