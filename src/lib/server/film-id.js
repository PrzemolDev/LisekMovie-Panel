// The number of a film or a series (IMDb, TMDB, TheTVDB) by its title and year, for the "[imdbid-tt0133093]" in a
// folder's name.
// Asked from Wikidata: open data, no account or key, and it knows Polish titles. Only the title is sent.
import { foldTitle, idTag } from '../media-names.js';
import { byNumber, searchTmdb, tmdbKey } from './tmdb.js';

const API = process.env.PANEL_FILM_API?.trim() || 'https://www.wikidata.org/w/api.php';
// film, animated film, animated feature, short, television film, feature film, documentary, animated short, silent film
const FILM = ['Q11424', 'Q202866', 'Q29168811', 'Q24862', 'Q506240', 'Q24869', 'Q93204', 'Q17517379', 'Q226730'].map((q) => `P31=${q}`).join('|');

/** @typedef {'film'|'series'} Kind */
/** What to ask for, and where Wikidata keeps the TMDB number and the dates. A series is whatever TMDB or TheTVDB lists as one. */
const KIND = { film: { where: `haswbstatement:P345 haswbstatement:${FILM}`, tmdb: 'P4947', dates: ['P577'] }, series: { where: 'haswbstatement:P4983|P4835', tmdb: 'P4983', dates: ['P580', 'P577'] } };
/** @typedef {{ imdb: string|null, tmdb: string|null, tvdb: string|null, title: string, year: number|null, years: number[], same: boolean }} Film */
/** @type {Map<string, Film[]>} */
const known = new Map();

/** @param {Record<string, string>} q @param {typeof fetch} get */
async function ask(q, get) {
	const res = await get(`${API}?${new URLSearchParams({ ...q, format: 'json' })}`, { headers: { Accept: 'application/json', 'User-Agent': 'film-folder-check/1.0' }, signal: AbortSignal.timeout(8000) });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	const body = await res.json();
	if (body.error) throw new Error(String(body.error.code));
	return body;
}

/**
 * Films (or series) with a title like this one, the likeliest first.
 * @param {string} title @param {number|null} year @param {typeof fetch} [get] @param {Kind} [kind] @returns {Promise<Film[]>}
 */
export async function findFilms(title, year, get = fetch, kind = 'film') {
	// Letters and digits only: "Mission: Impossible" and "-" mean something else to the search.
	const words = title.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 150);
	if (!words) return [];
	const key = `${kind}|${words.toLowerCase()}`;
	let list = known.get(key) ?? null;
	if (!list) {
		const hits = await ask({ action: 'query', list: 'search', srsearch: `${words} ${KIND[kind].where}`, srlimit: '20', srprop: '' }, get);
		const ids = (hits.query?.search ?? []).map((/** @type {any} */ h) => h.title);
		const found = ids.length ? (await ask({ action: 'wbgetentities', ids: ids.join('|'), props: 'labels|aliases|claims', languages: 'pl|en|mul' }, get)).entities ?? {} : {};
		const fresh = /** @type {string[]} */ (ids).flatMap((id) => read(found[id], title, kind));
		if (known.size > 500) known.clear();
		known.set(key, fresh);
		list = fresh;
	}
	const far = (/** @type {Film} */ f) => (year && f.years.length ? Math.min(...f.years.map((y) => Math.abs(y - year))) : 50);
	return [...list].sort((a, b) => Number(b.same) - Number(a.same) || far(a) - far(b)).slice(0, 8);
}

/** @param {any} e a Wikidata entity @param {string} title @param {Kind} kind @returns {Film[]} */
function read(e, title, kind) {
	const values = (/** @type {string} */ p) => (e?.claims?.[p] ?? []).filter((/** @type {any} */ c) => c.rank !== 'deprecated').map((/** @type {any} */ c) => c.mainsnak?.datavalue?.value).filter(Boolean);
	const imdb = values('P345').find((/** @type {string} */ v) => /^tt\d{5,10}$/.test(v)) ?? null;
	const digits = (/** @type {string} */ p) => values(p).find((/** @type {string} */ v) => /^\d{1,10}$/.test(v)) ?? null;
	const tmdb = digits(KIND[kind].tmdb), tvdb = kind === 'series' ? digits('P4835') : null;
	if (kind === 'film' ? !imdb : !tmdb && !tvdb) return [];
	const years = [...new Set(/** @type {number[]} */ (KIND[kind].dates.flatMap(values).map((/** @type {any} */ v) => Number(/^\+(\d{4})/.exec(v.time)?.[1])).filter(Boolean)))].sort((a, b) => a - b);
	const names = [e.labels?.pl, e.labels?.en, e.labels?.mul, ...Object.values(e.aliases ?? {}).flat()].flatMap((/** @type {any} */ l) => (l?.value ? [String(l.value)] : []));
	const want = foldTitle(title), hit = names.find((n) => foldTitle(n) === want);
	return [{ imdb, tmdb, tvdb, title: hit ?? names[0] ?? title, year: years[0] ?? null, years, same: !!hit }];
}

/**
 * The one film a name surely means, or null: the same title, and the year agrees with nobody else. The files of a
 * series seldom have a year: there the only series with this title is enough.
 * @param {Film[]} films @param {number|null} year @param {Kind} [kind]
 */
export function sureFilm(films, year, kind = 'film') {
	const same = films.filter((f) => f.same);
	if (!year) return kind === 'series' && same.length === 1 ? same[0] : null;
	const exact = same.filter((f) => f.years.includes(year));
	if (exact.length) return exact.length === 1 ? exact[0] : null;
	// Festivals and cinemas: one source says 2019, another 2020.
	const near = same.filter((f) => f.years.some((y) => Math.abs(y - year) === 1));
	return near.length === 1 ? near[0] : null;
}

/** @typedef {{ imdb: string|null, tmdb: string|null, tvdb: string|null }} Numbers */
/** What stands in the brackets. The server's own library uses IMDb for films, TMDB and TheTVDB for series. @param {Numbers} f @param {Kind} kind */
export const tagOf = (f, kind) => idTag(/** @type {Record<string, string>} */ (kind === 'film' ? (f.imdb ? { imdb: f.imdb } : { tmdb: f.tmdb }) : f.tmdb ? { tmdb: f.tmdb } : { tvdb: f.tvdb }));
/** @param {any} f @param {Kind} kind @param {number|null} year */
const out = ({ years, ...f }, kind, year) => ({ ...f, tag: tagOf(f, kind), year: year && years.includes(year) ? year : f.year });

/**
 * Films with this title and the one it surely is. TMDB when the panel has its key, otherwise (or when it does not
 * answer) Wikidata. Never guesses: `sure` is empty when two films fit.
 * @param {string} title @param {number|null} year @param {Kind} kind @param {typeof fetch} [get]
 */
export async function lookUp(title, year, kind, get = fetch) {
	const key = tmdbKey();
	/** @type {string|undefined} */
	let note;
	if (key) try {
		const films = (await searchTmdb(title, year, kind, key, get)).filter((f) => kind === 'series' || f.imdb || f.tmdb);
		if (films.length) { const sure = sureFilm(films, year, kind); return { films: films.map((f) => out(f, kind, year)), sure: sure ? tagOf(sure, kind) : null, from: 'tmdb' }; }
	} catch (e) {
		note = /** @type {Error} */ (e).message;
	}
	try {
		const films = await findFilms(title, year, get, kind), sure = sureFilm(films, year, kind);
		return { films: films.map((f) => out(f, kind, year)), sure: sure ? tagOf(sure, kind) : null, from: 'wikidata', note };
	} catch {
		return { films: [], sure: null, error: 'Nie udało się zapytać o numer filmu.', note };
	}
}

/**
 * Does the number a name came with mean the film the name speaks of? "Listy do M. 2" with the number of "The Matrix"
 * would show on the server as The Matrix.
 * @param {'imdb'|'tmdb'|'tvdb'} service @param {string} id @param {string} title @param {number|null} year @param {Kind} kind @param {typeof fetch} [get]
 * @returns {Promise<{ film: any, fits: boolean|null }>} fits: null when it could not be checked
 */
export async function numberIs(service, id, title, year, kind, get = fetch) {
	try {
		const key = tmdbKey();
		/** @type {any} */
		let f = null;
		if (key) f = await byNumber(service, id, kind, key, title, get).catch(() => null);
		if (!f) {
			const prop = service === 'imdb' ? 'P345' : service === 'tvdb' ? 'P4835' : KIND[kind].tmdb;
			const hits = await ask({ action: 'query', list: 'search', srsearch: `haswbstatement:${prop}=${id}`, srlimit: '1', srprop: '' }, get), q = hits.query?.search?.[0]?.title;
			if (q) f = read((await ask({ action: 'wbgetentities', ids: q, props: 'labels|aliases|claims', languages: 'pl|en|mul' }, get)).entities?.[q], title, kind)[0] ?? null;
		}
		if (!f) return { film: null, fits: null };
		// Another title alone may be a translation nobody listed: it is wrong when the year disagrees too, or is not known.
		const near = !year || !f.years.length ? null : f.years.some((/** @type {number} */ y) => Math.abs(y - year) <= 1);
		return { film: out(f, kind, year), fits: f.same ? near !== false : near === true ? null : false };
	} catch {
		return { film: null, fits: null };
	}
}
