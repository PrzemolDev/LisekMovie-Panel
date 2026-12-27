// Films from TMDB with a key, from Wikidata without one or when TMDB fails; the key stays in the panel.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { byNumber, episodesOf, forgetTmdb, looksLikeTmdb, posterOf, searchTmdb, testTmdb } from '../src/lib/server/tmdb.js';
import { lookUp, numberIs } from '../src/lib/server/film-id.js';

const KEY = '0123456789abcdef0123456789abcdef';
const film = (/** @type {number} */ id, /** @type {string} */ title, /** @type {string} */ date, /** @type {string} */ imdb) => ({ id, title, original_title: title, original_language: 'pl', release_date: date, runtime: 101, overview: 'Opis', poster_path: '/ab.jpg', external_ids: { imdb_id: imdb } });
const FILMS = /** @type {Record<string, any>} */ ({ 1: film(1, 'Nocny projektor', '2021-05-01', 'tt7654321'), 2: film(2, 'Nocny projektor', '1987-05-01', 'tt0000087') });
/** @type {string[]} */
let asked = [];
/** @param {number} [status] */
const web = (status = 200) => /** @type {any} */ (async (/** @type {string} */ url) => {
	const u = new URL(url), json = (/** @type {any} */ b, s = 200) => new Response(JSON.stringify(b), { status: s });
	asked.push(u.host + u.pathname);
	if (u.host !== 'api.themoviedb.org') return json(u.searchParams.get('action') === 'query' ? { query: { search: [] } } : { entities: {} });
	if (status !== 200) return json({}, status);
	if (u.pathname.endsWith('/search/movie')) return json({ results: Object.values(FILMS) });
	const id = /\/movie\/(\d+)$/.exec(u.pathname)?.[1];
	if (id) return FILMS[id] ? json(FILMS[id]) : json({}, 404);
	if (u.pathname.includes('/find/')) return json({ movie_results: u.pathname.endsWith('tt7654321') ? [FILMS[1]] : [], tv_results: [] });
	if (u.pathname.endsWith('/tv/9')) return json({ id: 9, name: 'X', seasons: [{ season_number: 0 }, { season_number: 1 }] });
	if (u.pathname.endsWith('/season/1')) return json({ episodes: [{ season_number: 1, episode_number: 1, air_date: '2020-01-01' }, { season_number: 1, episode_number: 2, air_date: null }] });
	return json({ images: {} });
});
afterEach(() => { forgetTmdb(); asked = []; delete process.env.TMDB_API_KEY; });

test('a key is checked by its shape and by asking', async () => {
	assert.ok(looksLikeTmdb(KEY));
	assert.ok(!looksLikeTmdb('ghp_abc'));
	assert.equal((await testTmdb(KEY, web())).ok, true);
	const bad = await testTmdb(KEY, web(401));
	assert.equal(bad.ok, false);
	assert.ok(!bad.text.includes(KEY));
	assert.equal((await testTmdb('zły', web())).ok, false);
	assert.equal((await testTmdb(KEY, /** @type {any} */ (async () => { throw new Error('net ' + KEY); }))).text.includes(KEY), false);
});

test('search: the right year first, with a poster, a length and a number', async () => {
	const r = await searchTmdb('Nocny projektor', 1987, 'film', KEY, web());
	assert.deepEqual([r[0].imdb, r[0].runtime, r[0].poster, r[0].lang], ['tt0000087', 101, '/ab.jpg', 'pl']);
	assert.equal((await byNumber('imdb', 'tt7654321', 'film', KEY, 'Nocny projektor', web()))?.same, true);
	assert.equal(await byNumber('imdb', 'tt0000001', 'film', KEY, '', web()), null);
	assert.deepEqual(await episodesOf('9', KEY, web()), [{ season: 1, episode: 1, aired: '2020-01-01' }, { season: 1, episode: 2, aired: null }]);
});

test('with a key TMDB, without one or when it fails Wikidata; two films that fit are never guessed', async () => {
	process.env.TMDB_API_KEY = KEY;
	const r = await lookUp('Nocny projektor', 2021, 'film', web());
	assert.deepEqual([r.from, r.sure, r.films.length], ['tmdb', 'imdbid-tt7654321', 2]);
	assert.equal((await lookUp('Nocny projektor', null, 'film', web())).sure, null);
	forgetTmdb();
	const down = await lookUp('Nocny projektor', 2021, 'film', web(500));
	assert.equal(down.from, 'wikidata');
	assert.ok(down.note && !down.note.includes(KEY));
	delete process.env.TMDB_API_KEY;
	asked = [];
	await lookUp('Inny film', 2021, 'film', web());
	assert.ok(asked.every((a) => !a.startsWith('api.themoviedb.org')));
});

test('a number of another film is caught', async () => {
	process.env.TMDB_API_KEY = KEY;
	assert.equal((await numberIs('imdb', 'tt7654321', 'Nocny projektor', 2021, 'film', web())).fits, true);
	assert.equal((await numberIs('imdb', 'tt7654321', 'Listy do M. 2', 2015, 'film', web())).fits, false);
	assert.equal((await numberIs('imdb', 'tt7654321', 'Night projector', 2021, 'film', web())).fits, null, 'the year fits: maybe a translation');
	assert.equal((await numberIs('imdb', 'tt0000001', 'X', 2015, 'film', web())).fits, null);
});

test('only a plain poster name is passed on', async () => {
	/** @type {string[]} */
	const urls = [];
	const get = /** @type {any} */ (async (/** @type {string} */ u) => { urls.push(u); return new Response(new Uint8Array([255, 216, 1]), { headers: { 'content-type': 'image/jpeg' } }); });
	for (const p of ['/../x.jpg', 'http://zlo/x.jpg', '/a.svg', '']) assert.equal(await posterOf(p, get), null);
	assert.equal((await posterOf('/ab.jpg', get))?.length, 3);
	assert.deepEqual(urls, ['https://image.tmdb.org/t/p/w185/ab.jpg']);
});
