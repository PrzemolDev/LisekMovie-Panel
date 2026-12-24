// The number of a film for its folder's name: ?q=title&y=year. Only the title leaves the panel.
import { error, json } from '@sveltejs/kit';
import { canDo } from '#lib/roles.js';
import { findFilms, sureFilm } from '#lib/server/film-id.js';

export async function GET({ url, locals }) {
	if (!canDo(locals.user?.role, 'operator')) error(403, 'Ta akcja wymaga roli Operator.');
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200), y = Number(url.searchParams.get('y'));
	const year = y >= 1888 && y <= 2200 ? y : null;
	if (!q) error(400, 'Brak tytułu.');
	try {
		const films = await findFilms(q, year);
		return json({ films: films.map(({ years, ...f }) => ({ ...f, year: year && years.includes(year) ? year : f.year })), sure: sureFilm(films, year)?.imdb ?? null });
	} catch {
		return json({ films: [], sure: null, error: 'Nie udało się zapytać o numer filmu.' });
	}
}
