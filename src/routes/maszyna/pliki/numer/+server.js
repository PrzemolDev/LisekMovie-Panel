// The number of a film (or a series: &kind=series) for its folder's name: ?q=title&y=year. Only the title leaves the
// panel. `tag` is what stands in the brackets.
import { error, json } from '@sveltejs/kit';
import { canDo } from '#lib/roles.js';
import { idTag } from '#lib/media-names.js';
import { findFilms, sureFilm } from '#lib/server/film-id.js';

export async function GET({ url, locals }) {
	if (!canDo(locals.user?.role, 'operator')) error(403, 'Ta akcja wymaga roli Operator.');
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200), y = Number(url.searchParams.get('y'));
	const kind = url.searchParams.get('kind') === 'series' ? 'series' : 'film';
	const year = y >= 1888 && y <= 2200 ? y : null;
	if (!q) error(400, 'Brak tytułu.');
	try {
		const films = await findFilms(q, year, fetch, kind), sure = sureFilm(films, year, kind);
		// The server's own library uses IMDb for films, TMDB and TheTVDB for series.
		const tag = (/** @type {{ imdb: string|null, tmdb: string|null, tvdb: string|null }} */ f) => idTag(/** @type {Record<string, string>} */ (kind === 'film' ? { imdb: f.imdb } : f.tmdb ? { tmdb: f.tmdb } : { tvdb: f.tvdb }));
		return json({ films: films.map(({ years, ...f }) => ({ ...f, tag: tag(f), year: year && years.includes(year) ? year : f.year })), sure: sure ? tag(sure) : null });
	} catch {
		return json({ films: [], sure: null, error: 'Nie udało się zapytać o numer filmu.' });
	}
}
