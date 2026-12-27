// Films and series from TMDB: title, year, poster, a short description, length and the number of the other services.
// Needs a free key (Settings, or TMDB_API_KEY in .env). Without one the panel asks Wikidata as before, which has no
// pictures or descriptions. Only a title, a year or a number is sent; the key never goes to the browser.
// This product uses the TMDB API but is not endorsed or certified by TMDB.
import { foldTitle } from '../media-names.js';

const API = () => process.env.PANEL_TMDB_API?.trim() || 'https://api.themoviedb.org/3';
const IMAGES = () => process.env.PANEL_TMDB_IMAGES?.trim() || 'https://image.tmdb.org/t/p';
/** The two kinds TMDB gives: a short key (32 hex digits) and a long "read access token". @param {string} k */
export const looksLikeTmdb = (k) => /^[a-f0-9]{32}$/i.test(k) || /^eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}$/.test(k);
export const tmdbKey = () => process.env.TMDB_API_KEY?.trim() ?? '';

export class TmdbError extends Error {
	/** @param {number} status */
	constructor(status) {
		super(status === 401 ? 'TMDB nie przyjęło klucza.' : status === 429 ? 'TMDB prosi o chwilę przerwy.' : 'TMDB nie odpowiedziało.');
		this.status = status;
	}
}

/** @param {string} path @param {Record<string, string>} q @param {string} key @param {typeof fetch} get @returns {Promise<any>} */
async function ask(path, q, key, get) {
	const long = key.length > 32;
	// The address can hold the short key: errors never carry it.
	const res = await get(`${API()}${path}?${new URLSearchParams({ ...q, ...(long ? {} : { api_key: key }) })}`, { headers: { Accept: 'application/json', ...(long ? { Authorization: `Bearer ${key}` } : {}) }, signal: AbortSignal.timeout(10000) }).catch(() => null);
	if (!res) throw new TmdbError(0);
	if (res.status === 404) return null;
	if (!res.ok) throw new TmdbError(res.status);
	return res.json();
}

/** @param {string} key @param {typeof fetch} [get] @returns {Promise<{ ok: boolean, text: string }>} */
export async function testTmdb(key, get = fetch) {
	if (!looksLikeTmdb(key)) return { ok: false, text: 'To nie wygląda jak klucz TMDB. Krótki ma 32 znaki, długi zaczyna się od „eyJ”.' };
	try {
		return (await ask('/configuration', {}, key, get)) ? { ok: true, text: 'Klucz działa.' } : { ok: false, text: 'TMDB nie odpowiedziało. Spróbuj za chwilę.' };
	} catch (e) {
		return { ok: false, text: /** @type {TmdbError} */ (e).status === 401 ? 'TMDB nie przyjęło tego klucza. Skopiuj go jeszcze raz w całości.' : 'Nie udało się połączyć z TMDB. Spróbuj za chwilę.' };
	}
}

/** @typedef {import('./film-id.js').Kind} Kind */
/** @typedef {import('./film-id.js').Film & { overview?: string, runtime?: number|null, poster?: string|null, original?: string, lang?: string }} Title */
const KEEP = 6 * 3600e3;
/** @type {Map<string, { at: number, v: any }>} */
const known = new Map();
/** @template T @param {string} k @param {() => Promise<T>} make @returns {Promise<T>} */
async function once(k, make) {
	const hit = known.get(k);
	if (hit && Date.now() - hit.at < KEEP) return hit.v;
	const v = await make();
	if (known.size > 1000) known.delete(/** @type {string} */ (known.keys().next().value));
	known.set(k, { at: Date.now(), v });
	return v;
}
export const forgetTmdb = () => known.clear();

/** @param {Kind} kind @param {number|string} id @param {string} key @param {typeof fetch} get */
const details = (kind, id, key, get) => once(`${kind}|${id}`, () => ask(`/${kind === 'film' ? 'movie' : 'tv'}/${id}`, { language: 'pl-PL', append_to_response: 'external_ids,alternative_titles,translations' }, key, get));

/** @param {any} d @param {Kind} kind @param {string} want @returns {Title} */
function shape(d, kind, want) {
	const names = [d.title, d.name, d.original_title, d.original_name, ...(d.alternative_titles?.titles ?? d.alternative_titles?.results ?? []).map((/** @type {any} */ t) => t.title), ...(d.translations?.translations ?? []).map((/** @type {any} */ t) => t.data?.title || t.data?.name)].filter(Boolean);
	const year = Number(String(d.release_date ?? d.first_air_date ?? '').slice(0, 4)) || null, imdb = d.external_ids?.imdb_id ?? d.imdb_id;
	const en = (d.translations?.translations ?? []).find((/** @type {any} */ t) => t.iso_639_1 === 'en')?.data?.overview;
	return {
		imdb: /^tt\d{5,10}$/.test(imdb ?? '') ? imdb : null, tmdb: String(d.id), tvdb: d.external_ids?.tvdb_id ? String(d.external_ids.tvdb_id) : null,
		title: d.title ?? d.name ?? want, original: d.original_title ?? d.original_name ?? '', lang: d.original_language ?? '', year, years: year ? [year] : [],
		same: !!want && names.some((n) => foldTitle(n) === foldTitle(want)), overview: String(d.overview || en || '').slice(0, 400),
		runtime: d.runtime ?? d.episode_run_time?.[0] ?? null, poster: /^\/[\w.-]+\.(jpg|png)$/.test(d.poster_path ?? '') ? d.poster_path : null
	};
}

/**
 * The likeliest first, at most eight.
 * @param {string} title @param {number|null} year @param {Kind} kind @param {string} key @param {typeof fetch} [get] @returns {Promise<Title[]>}
 */
export async function searchTmdb(title, year, kind, key, get = fetch) {
	const path = kind === 'film' ? '/search/movie' : '/search/tv';
	return once(`search|${kind}|${title.toLowerCase()}|${year ?? ''}`, async () => {
		const hits = (await ask(path, { query: title.slice(0, 150), language: 'pl-PL', include_adult: 'false' }, key, get))?.results ?? [];
		// A common title fills the first page: ask again with the year.
		if (year && !hits.some((/** @type {any} */ h) => Math.abs(Number(String(h.release_date ?? h.first_air_date ?? '').slice(0, 4)) - year) <= 1)) hits.push(...((await ask(path, { query: title.slice(0, 150), language: 'pl-PL', include_adult: 'false', [kind === 'film' ? 'year' : 'first_air_date_year']: String(year) }, key, get))?.results ?? []));
		const at = (/** @type {any} */ h) => Number(String(h.release_date ?? h.first_air_date ?? '').slice(0, 4)) || null;
		const near = (/** @type {any} */ h) => (year && at(h) ? Math.min(5, Math.abs(/** @type {number} */ (at(h)) - year)) : 3);
		const ids = [...new Set([...hits].sort((a, b) => near(a) - near(b)).slice(0, 8).map((h) => h.id))];
		const all = (await Promise.all(ids.map((id) => details(kind, id, key, get)))).filter(Boolean).map((d) => shape(d, kind, title));
		return all.sort((a, b) => Number(b.same) - Number(a.same) || (year ? Math.abs((a.year ?? 0) - year) - Math.abs((b.year ?? 0) - year) : 0));
	});
}

/** What a number stands for, or null when TMDB does not know it. @param {'imdb'|'tmdb'|'tvdb'} service @param {string} id @param {Kind} kind @param {string} key @param {string} [want] the title it should have @param {typeof fetch} [get] @returns {Promise<Title|null>} */
export async function byNumber(service, id, kind, key, want = '', get = fetch) {
	let n = id;
	if (service !== 'tmdb') {
		const r = await once(`find|${id}`, () => ask(`/find/${encodeURIComponent(id)}`, { external_source: `${service}_id`, language: 'pl-PL' }, key, get));
		n = r?.[kind === 'film' ? 'movie_results' : 'tv_results']?.[0]?.id;
	}
	const d = n ? await details(kind, n, key, get) : null;
	return d ? shape(d, kind, want) : null;
}

/** Episodes of a series with the days they were shown. @param {string} id @param {string} key @param {typeof fetch} [get] @returns {Promise<{ season: number, episode: number, aired: string|null }[]>} */
export async function episodesOf(id, key, get = fetch) {
	const d = await details('series', id, key, get), out = [];
	for (const s of (d?.seasons ?? []).filter((/** @type {any} */ x) => x.season_number > 0).slice(0, 60)) {
		const r = await once(`season|${id}|${s.season_number}`, () => ask(`/tv/${id}/season/${s.season_number}`, { language: 'pl-PL' }, key, get));
		for (const e of r?.episodes ?? []) out.push({ season: e.season_number, episode: e.episode_number, aired: e.air_date || null });
	}
	return out;
}

/** @type {Map<string, Buffer>} */
const pictures = new Map();
/** A small poster, handed on by the panel so that the browser asks nobody else. @param {string} path @param {typeof fetch} [get] */
export async function posterOf(path, get = fetch) {
	if (!/^\/[\w-]+\.(jpg|png)$/.test(path)) return null;
	const have = pictures.get(path);
	if (have) return have;
	const res = await get(`${IMAGES()}/w185${path}`, { signal: AbortSignal.timeout(10000) }).catch(() => null);
	if (!res?.ok || !/^image\/(jpeg|png|webp)/.test(res.headers.get('content-type') ?? '')) return null;
	const b = Buffer.from(await res.arrayBuffer());
	if (b.length > 2e6) return null;
	if (pictures.size > 300) pictures.delete(/** @type {string} */ (pictures.keys().next().value));
	pictures.set(path, b);
	return b;
}
