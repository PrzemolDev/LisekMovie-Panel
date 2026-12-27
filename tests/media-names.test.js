// Names proposed for uploaded films, where they go, and what is said about names already in a library.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFilm, checkLibrary, freeNumber, groupsFor, nameHint, niceName, parseName, pictureRole, placeFor, planFiles, resolvePlace, seasonOf, showFolder, takeIds } from '../src/lib/media-names.js';
import { kindOf, playsDirectly, toVtt } from '../src/lib/file-kinds.js';
import { parseRange } from '../src/lib/server/file-view.js';
import { checkShow, checkShows, runs } from '../src/lib/show-check.js';
import { findFilms, sureFilm } from '../src/lib/server/film-id.js';

test('names of films and episodes as people download them', () => {
	const cases = {
		'Rudy.Ogon.2024.1080p.BluRay.x264': 'Rudy Ogon (2024)',
		'polnocny_szlak_2023_PL': 'Polnocny szlak (2023)',
		'Blade Runner 2049 (2017) [2160p]': 'Blade Runner 2049 (2017)',
		'Blade.Runner.2049.2017.2160p': 'Blade Runner 2049 (2017)',
		'1917.2019.720p': '1917 (2019)',
		'2012': '2012',
		'Lisia Nora [2019] Lektor PL': 'Lisia Nora (2019)',
		'wakacje nad morzem': 'Wakacje nad morzem',
		'Nocny.Projektor.S02E05.1080p.WEB-DL': 'Nocny Projektor S02E05',
		'nocny projektor 1x07': 'Nocny projektor S01E07',
		'Serial.S01E01E02.HDTV': 'Serial S01E01-E02',
		'Sezon 2 Odcinek 3': 'Serial S02E03',
		'Lis S01E05-06.Koniec': 'Lis S01E05-E06',
		'Lis S01E05b 720p': 'Lis S01E05',
		'Lis S01E05-1080p': 'Lis S01E05'
	};
	for (const [from, to] of Object.entries(cases)) assert.equal(niceName(parseName(from, 2026)), to, from);
});

test('folders the server understands, safe on every system', () => {
	assert.deepEqual(placeFor('Rudy Ogon (2024)', 'imdbid-tt1234567'), { sub: 'Rudy Ogon/Rudy_Ogon (2024) [imdbid-tt1234567]', base: 'Rudy Ogon (2024) [imdbid-tt1234567]', group: 'Rudy Ogon' });
	assert.equal(placeFor('Rudy Ogon 2 (2025) {tmdb-55}', '', 'Rudy Ogon').sub, 'Rudy Ogon/Rudy_Ogon_2 (2025) [tmdbid-55]', 'a number typed in the name counts');
	assert.deepEqual(placeFor('Nocny Projektor S02E05'), { sub: 'Nocny_Projektor/Season 02', base: 'Nocny Projektor S02E05', group: 'Nocny_Projektor' });
	assert.deepEqual(placeFor('../a/b: c?'), { sub: 'a b c/a_b_c', base: 'a b c', group: 'a b c' });
});

test('a batch: subtitles follow their film, extras are left out, the folder helps', () => {
	const rows = planFiles(['Rudy Ogon (2024)/film.mkv', 'Rudy Ogon (2024)/film.pl.srt', 'Rudy Ogon (2024)/plakat.jpg', 'Show/Season 01/S01E01.mkv', 'x/sample.mkv'].map((path) => ({ path, size: 1 })));
	assert.deepEqual(rows.map((r) => [r.kind, r.nice, r.on]), [['video', 'Rudy Ogon (2024)', true], ['subs', '', true], ['pic', '', true], ['video', 'Show S01E01', true], ['video', 'Sample', false]]);
	assert.equal(rows[1].of, 0);
	assert.deepEqual([rows[2].of, rows[2].role], [0, 'poster']);
	assert.equal(rows[1].tail, '.pl');
	const two = planFiles([{ path: 'A.2020.CD1.avi', size: 1 }, { path: 'A.2020.CD2.avi', size: 1 }]);
	assert.notEqual(two[0].nice, two[1].nice, 'two files never get one name');
});

test('existing folders are reused, films and episodes that are there are noticed', async () => {
	/** @type {Record<string, any[]>} */
	const disk = {
		'/f': [...['Rudy Ogon', 'Lisia Nora (2018)', 'Furia', 'Harry Potter', 'Minionki'].map((name) => ({ dir: true, name })), { dir: false, name: 'Lisia.Nora.2019.mkv' }],
		'/f/Rudy Ogon': [{ dir: true, name: 'Rudy_Ogon (2024) [imdbid-tt1234567]' }],
		'/f/Rudy Ogon/Rudy_Ogon (2024) [imdbid-tt1234567]': [{ dir: false, name: 'a.mkv' }, { dir: false, name: 'poster.jpg' }],
		'/f/Lisia Nora (2018)': [{ dir: false, name: 'x.mkv' }],
		'/f/Furia': [{ dir: true, name: 'Furia (2014)' }],
		'/f/Minionki': [{ dir: true, name: 'Minionki (2015)' }, { dir: true, name: 'Minionki_Wejście_Gru (2022)' }],
		'/s': [{ dir: true, name: 'Nocny Projektor (2021)' }],
		'/s/Nocny Projektor (2021)': [{ dir: true, name: 'Sezon 2' }],
		'/s/Nocny Projektor (2021)/Sezon 2': [{ dir: false, name: 'np 2x05.mkv' }]
	};
	const ls = async (/** @type {string} */ d) => disk[d] ?? [];
	const place = (/** @type {string} */ n, id = '', group = '') => resolvePlace('/f', n, ls, id, group);
	const known = await place('Rudy Ogon (2024)', 'imdbid-tt1234567');
	assert.deepEqual([known.sub, known.there, known.names], ['Rudy Ogon/Rudy_Ogon (2024) [imdbid-tt1234567]', true, ['a.mkv', 'poster.jpg']]);
	assert.equal((await place('Rudy Ogon (2024)')).there, true, 'found without a number too');
	assert.equal((await place('Rudy Ogon (2024)', 'imdbid-tt7654321')).there, false, 'another number is another film');
	assert.equal((await place('Red Tail (2024)', 'imdbid-tt1234567')).sub, 'Red Tail/Red_Tail (2024) [imdbid-tt1234567]');
	assert.equal((await place('Lisia Nora (2019)')).there, true, 'also as a loose file');
	assert.equal((await place('Lisia Nora (2018)')).there, true, 'also without the outer folder');
	assert.deepEqual(await place('Nowy film (2020)', 'imdbid-tt0000009'), { sub: 'Nowy film/Nowy_film (2020) [imdbid-tt0000009]', base: 'Nowy film (2020) [imdbid-tt0000009]', group: 'Nowy film', there: false, names: [], files: [], near: null });
	// The outer folder of a series is used again; a name that only begins alike is offered, not taken.
	assert.equal((await place('Rudy Ogon 2 (2025)')).group, 'Rudy Ogon');
	assert.equal((await place('Harry Potter i Komnata Tajemnic (2002)')).group, 'Harry Potter');
	assert.equal((await place('Minionki i straszydła (2026)')).group, 'Minionki');
	const other = await place('Furia tytanów (2012)');
	assert.deepEqual([other.group, other.near], ['Furia tytanów', 'Furia']);
	assert.equal((await place('Furia tytanów (2012)', '', 'furia')).sub, 'Furia/Furia_tytanów (2012)');
	assert.deepEqual(groupsFor('Shrek Trzeci', ['Shrek', 'Shrek 2', 'S', 'shrek trzeci']), ['shrek trzeci', 'Shrek']);
	const show = await resolvePlace('/s', 'Nocny Projektor S02E05', ls);
	assert.deepEqual([show.sub, show.base, show.there], ['Nocny Projektor (2021)/Sezon 2', 'Nocny Projektor S02E05', true]);
	assert.equal((await resolvePlace('/s', 'Nocny Projektor S02E06', ls)).there, false);
});

test('numbers in names are read as the server reads them', () => {
	const cases = { 'A (1999) [imdbid-tt0133093]': ['imdb', 'tt0133093'], 'A {tmdb-603}': ['tmdb', '603'], 'A [tmdbid=603]': ['tmdb', '603'], 'A (2009) [tt1337032]': ['imdb', 'tt1337032'], 'A.2009.tt1337032.1080p': ['imdb', 'tt1337032'], 'A [imdbid-1337032]': ['imdb', 'tt1337032'], 'A {tvdb-81189}': ['tvdb', '81189'] };
	for (const [name, [k, v]] of Object.entries(cases)) assert.deepEqual(takeIds(name).ids, { [k]: v }, name);
	for (const name of ['Matt1234567', 'tt12', 'Show [1080p]', 'Show (2009)']) assert.deepEqual(takeIds(name), { ids: {}, rest: name });
	// The example from the panel's own hints, copied as it is, must never pass for a film's number.
	for (const name of ['Nocny Projektor (2021) [imdbid-tt0000000]', 'Nocny Projektor (2021) [tmdbid-00000]']) assert.deepEqual(takeIds(name), { ids: {}, rest: 'Nocny Projektor (2021)' }, name);
	assert.match(checkFilm('Nocny Projektor (2021) [imdbid-tt0000000]', []).flaws.find((f) => f.kind === 'id')?.text ?? '', /^Brakuje numeru filmu/);
	assert.equal(niceName(parseName('Minionki_Wejście_Gru (2022) [imdbid-tt5113044]')), 'Minionki Wejście Gru (2022)');
});

test('pictures beside a film', () => {
	const cases = { 'poster.jpg': 'poster', 'Plakat.png': 'poster', 'film-poster.webp': 'poster', 'folder.jpg': 'poster', 'backdrop.jpg': 'backdrop', 'baner.png': 'backdrop', 'fanart1.jpg': 'backdrop', 'tło.jpg': 'backdrop', 'clearlogo.png': 'logo', 'IMG_1.jpg': null, 'poster.txt': null };
	for (const [name, role] of Object.entries(cases)) assert.equal(pictureRole(name), role, name);
	const rows = planFiles(['A (2020)/a.mkv', 'A (2020)/IMG_1.jpg', 'A (2020)/Screens/1.jpg', 'A (2020)/poster.jpg', 'A (2020)/cover.jpg'].map((path) => ({ path, size: 1 })));
	assert.deepEqual(rows.map((r) => [r.kind, r.role ?? null, r.on]), [['video', null, true], ['pic', null, false], ['other', null, false], ['pic', 'poster', true], ['other', 'poster', false]]);
});

const entry = (/** @type {string} */ name, size = 9) => ({ dir: name.endsWith('/'), name: name.replace(/\/$/, ''), size });
const FULL = ['poster.jpg', 'backdrop.jpg', 'logo.png'];
const kinds = (/** @type {string} */ folder, /** @type {string[]} */ files, o = {}) => checkFilm(`/f/G/${folder}`, files.map((n) => entry(n)), o).flaws.map((x) => `${x.level} ${x.kind}`);

test('the check of a film folder says what is wrong or missing', () => {
	assert.deepEqual(kinds('Rudy_Ogon (2024) [imdbid-tt1234567]', ['Rudy Ogon (2024) [imdbid-tt1234567].mkv', ...FULL]), []);
	assert.deepEqual(kinds('Egzorcysta_2_i_12 (1990) [tmdbid-11510]', ['Egzorcysta 2 i 12 (1990) [tmdbid-11510].mkv', 'Egzorcysta 2 i 12 (1990)-trailer.mkv', ...FULL]), []);
	assert.deepEqual(kinds('Rudy Ogon', ['Rudy.Ogon.2024.mkv']), ['warn year', 'warn id', 'warn poster', 'warn backdrop', 'info logo']);
	assert.deepEqual(kinds('Rudy Ogon 2024 [1080p]', ['Rudy.Ogon.2024.mkv', ...FULL]), ['warn year', 'warn id']);
	assert.deepEqual(kinds('Rudy_Ogon (2024) [imdbid-tt1234567]', FULL), ['bad film']);
	assert.deepEqual(kinds('Rudy_Ogon (2024) [imdbid-tt1234567]', ['x.rar', ...FULL]), ['bad film']);
	assert.deepEqual(kinds('Rudy_Ogon (2024) [imdbid-tt1234567]', ['a.mkv.part', ...FULL]), ['bad film']);
	assert.deepEqual(kinds('Rudy_Ogon (2024) [imdbid-tt1234567]', ['Lisia Nora (2019) [imdbid-tt7654321].mkv', ...FULL]), ['warn name', 'warn id']);
	assert.deepEqual(kinds('Rudy_Ogon (2024) [imdbid-tt1234567]', ['Rudy Ogon (2024).mkv', 'Rudy Ogon (2024) - 4K.mkv', 'plakat.png', 'backdrop.jpg', 'logo.png']), ['info name', 'info more', 'warn poster']);
	assert.deepEqual(kinds('Rudy_Ogon (2024) [imdbid-tt1234567]', ['Rudy Ogon (2024) [imdbid-tt1234567].mkv', ...FULL], { canRead: false, outer: false }), ['bad read', 'warn group']);
	assert.equal(checkFilm('/f/G/Rudy Ogon', [entry('Rudy.Ogon.2024.mkv')]).should, 'Rudy_Ogon (2024)');
	assert.match(checkFilm('/f/a', [entry('a.mkv'), entry('plakat.png')]).flaws.find((x) => x.kind === 'poster')?.text ?? '', /plakat\.png.*poster\.jpg/);
	const pictures = ['poster.jpg', 'backdrop.jpg', 'logo.png'];
	assert.deepEqual(kinds('Rudy_Ogon (2024) [imbdid-tt1234567]', ['Rudy Ogon (2024) [imbdid-tt1234567].mkv', ...pictures]), ['info id']);
	assert.match(checkFilm('/f/G/Rudy_Ogon (2024) [imdbid-tt1234567]', ['Rudy Ogon (2023) [imdbid-tt1234567].mkv', ...pictures].map((n) => entry(n))).flaws[0].text, /2024.*2023/);
	assert.deepEqual(checkFilm('/f/a', [entry('a (2020) [tt1234567].mkv', 0)]).flaws[0].level, 'bad');
});

test('the check walks the whole library', async () => {
	/** @type {Record<string, string[]>} */
	const disk = {
		'/f': ['Shrek/', 'Kler/', 'Bez_Grupy (2020) [imdbid-tt0000020]/', '.lisek-trash/', 'luzem.2019.mkv'],
		'/f/Shrek': ['Shrek (2001) [imdbid-tt0126029]/', 'Shrek_2 (2004) [imdbid-tt0126029]/'],
		'/f/Shrek/Shrek (2001) [imdbid-tt0126029]': ['Shrek (2001) [imdbid-tt0126029].mkv', 'Extras/', 'Napisy/', ...FULL],
		'/f/Shrek/Shrek_2 (2004) [imdbid-tt0126029]': ['Shrek 2 (2004) [imdbid-tt0126029].mkv', ...FULL],
		'/f/Kler': ['Kler (2018) [imdbid-tt7738784]/'],
		'/f/Kler/Kler (2018) [imdbid-tt7738784]': FULL,
		'/f/Bez_Grupy (2020) [imdbid-tt0000020]': ['Bez Grupy (2020) [imdbid-tt0000020].mkv', ...FULL]
	};
	/** @type {string[]} */
	const asked = [];
	const r = await checkLibrary('/f', async (d) => { asked.push(d); return { entries: (disk[d] ?? []).map((n) => entry(n)) }; });
	assert.deepEqual(r.films.map((f) => [f.name, f.flaws.map((x) => x.kind).join()]), [
		['Bez_Grupy (2020) [imdbid-tt0000020]', 'group'],
		['Kler (2018) [imdbid-tt7738784]', 'film'],
		['luzem.2019.mkv', 'loose'],
		['Shrek (2001) [imdbid-tt0126029]', 'twice'],
		['Shrek_2 (2004) [imdbid-tt0126029]', 'twice']
	]);
	assert.equal(asked.length, new Set(asked).size, 'every folder is asked for once');
	assert.ok(!asked.some((d) => /trash|Extras|Napisy/.test(d)));
	assert.equal((await checkLibrary('/f', async () => ({ entries: [], error: 'x' }))).error, 'x');
});

test('the number of a film: by title and year, never guessed', async () => {
	const film = (/** @type {string} */ id, /** @type {string} */ label, /** @type {number[]} */ years, /** @type {string} */ imdb) => [id, { labels: { pl: { value: label } }, aliases: { en: [{ value: label + ' EN' }] }, claims: { P345: [{ mainsnak: { datavalue: { value: imdb } } }], P577: years.map((y) => ({ mainsnak: { datavalue: { value: { time: `+${y}-01-01T00:00:00Z` } } } })) } }];
	const entities = Object.fromEntries([film('Q1', 'Odlot', [2009], 'tt1049413'), film('Q2', 'Odlot', [2000], 'tt0000002'), film('Q3', 'Przed odlotem', [2009], 'tt0000003')]);
	let asked = 0;
	const get = /** @type {any} */ (async (/** @type {string} */ url) => {
		asked++;
		const q = new URL(url).searchParams;
		return { ok: true, json: async () => (q.get('action') === 'query' ? { query: { search: ['Q3', 'Q2', 'Q1'].map((title) => ({ title })) } } : { entities }) };
	});
	const films = await findFilms('Odlot', 2009, get);
	assert.deepEqual(films.map((f) => f.imdb), ['tt1049413', 'tt0000002', 'tt0000003'], 'the likeliest first');
	assert.equal(sureFilm(films, 2009)?.imdb, 'tt1049413');
	assert.equal(sureFilm(films, 2010)?.imdb, 'tt1049413', 'a year off by one');
	assert.equal(sureFilm(films, 1990), null);
	assert.equal(sureFilm(films, null), null, 'without a year the person chooses');
	await findFilms('odlot', 2000, get);
	assert.equal(asked, 2, 'the same title is asked about once');
	await assert.rejects(findFilms('Inny', null, /** @type {any} */ (async () => ({ ok: false, status: 500 }))));
});

test('name hints only where the server really could be wrong', () => {
	assert.equal(nameHint('Rudy.Ogon.2024.1080p.mkv', 'movies'), null);
	assert.match(nameHint('wakacje.mp4', 'movies') ?? '', /Brak roku/);
	assert.equal(nameHint('film.mkv', 'movies', 'Rudy Ogon (2024)'), null, 'the folder has the year');
	assert.match(nameHint('odcinek.mkv', 'tv_shows') ?? '', /Brak numeru/);
	assert.equal(nameHint('okladka.jpg', 'movies'), null);
	assert.equal(nameHint('koncert.mkv', 'music'), null);
});

test('what the browser shows: never SVG or HTML', () => {
	assert.deepEqual(['a.mkv', 'a.JPG', 'a.flac', 'a.nfo', 'a.svg', 'a.html', 'a'].map(kindOf), ['video', 'image', 'audio', 'text', 'other', 'other', 'other']);
	const h264 = { codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p' }, aac = { codec_type: 'audio', codec_name: 'aac' };
	assert.equal(playsDirectly('a.mp4', [h264, aac]), true);
	assert.equal(playsDirectly('a.mkv', [h264, aac]), false);
	assert.equal(playsDirectly('a.mp4', [h264, { codec_type: 'audio', codec_name: 'ac3' }]), false);
	assert.equal(playsDirectly('a.mp4', [{ ...h264, codec_name: 'hevc' }, aac]), false);
});

test('subtitles for the browser, moved when a film starts later', () => {
	const srt = '\ufeff1\r\n00:00:01,500 --> 00:00:03,000\r\n{\\an8}Cześć\r\n\r\n2\r\n01:00:00,000 --> 01:00:02,000\r\nDwa\r\nwiersze\r\n';
	assert.equal(toVtt(srt), 'WEBVTT\n\n00:00:01.500 --> 00:00:03.000\nCześć\n\n01:00:00.000 --> 01:00:02.000\nDwa\nwiersze\n');
	assert.equal(toVtt(srt, 3590), 'WEBVTT\n\n00:00:10.000 --> 00:00:12.000\nDwa\nwiersze\n');
});

test('byte ranges', () => {
	assert.equal(parseRange(null, 100), null);
	assert.deepEqual(parseRange('bytes=0-', 100), { from: 0, to: 99 });
	assert.deepEqual(parseRange('bytes=10-500', 100), { from: 10, to: 99 });
	assert.deepEqual(parseRange('bytes=-10', 100), { from: 90, to: 99 });
	assert.equal(parseRange('bytes=100-', 100), 'bad');
});

test('a series: its folder, its number, its pictures', async () => {
	assert.equal(placeFor('Gra o tron S01E02', 'tmdbid-1399', '', 2011).sub, 'Gra_o_tron (2011) [tmdbid-1399]/Season 01');
	assert.equal(placeFor('Gra o tron (2011) S01E02', '', '').sub, 'Gra_o_tron (2011)/Season 01');
	assert.deepEqual(['Season 01', 'Sezon 2', 'S03', '4', 'Specials', '2nd season', 'Extras', 'Space 1999'].map(seasonOf), [1, 2, 3, 4, 0, 2, null, null]);
	const dirs = ['Gra_o_tron (2011) [tmdbid-1399]', 'Fargo (1996)', 'Alf (1986) [tvdbid-78020]'];
	assert.equal(showFolder('Game of Thrones', dirs, { ids: { tmdb: '1399', tvdb: '121361' } }), dirs[0], 'by the number');
	assert.equal(showFolder('Gra o Tron', dirs), dirs[0], 'by the title');
	assert.equal(showFolder('Fargo', dirs, { year: 2014 }), undefined, 'another series of this name');
	assert.equal(showFolder('Alf', dirs, { ids: { tmdb: '4658', tvdb: '78020' }, year: 1986 }), dirs[2]);
	assert.equal(showFolder('Alf', dirs, { ids: { tvdb: '73041' } }), undefined, 'the same title, another number');
	/** @type {Record<string, { dir: boolean, name: string }[]>} */
	const disk = { '/s': dirs.map((name) => ({ dir: true, name })), [`/s/${dirs[0]}`]: [{ dir: true, name: 'Season 01' }, { dir: false, name: 'poster.jpg' }], [`/s/${dirs[0]}/Season 01`]: [{ dir: false, name: 'GoT S01E02-E03.mkv' }] };
	const ls = async (/** @type {string} */ d) => disk[d] ?? [];
	const at = await resolvePlace('/s', 'Game of Thrones S01E03', ls, 'tmdbid-1399');
	assert.deepEqual([at.sub, at.there, at.known, at.names], [`${dirs[0]}/Season 01`, true, true, ['poster.jpg']]);
	assert.equal((await resolvePlace('/s', 'Game of Thrones S02E01', ls, 'tmdbid-1399')).sub, `${dirs[0]}/Season 02`);
	assert.equal((await resolvePlace('/s', 'Nowy S01E01', ls, 'tmdbid-5', '', { year: 2020 })).sub, 'Nowy (2020) [tmdbid-5]/Season 01');
	assert.equal((await resolvePlace('/s', 'Nowy S01E01', ls, '', 'fargo (1996)')).sub, 'Fargo (1996)/Season 01', 'the folder the person typed');
	const rows = planFiles(['Lisia_Nora (2020) [tmdbid-7]/poster.jpg', 'Lisia_Nora (2020) [tmdbid-7]/season01-poster.jpg', 'Lisia_Nora (2020) [tmdbid-7]/Season 01/01 - Pilot.mkv', 'Lisia_Nora (2020) [tmdbid-7]/Season 01/S01E02.mkv', 'Lisia_Nora (2020) [tmdbid-7]/Season 01/S01E02-poster.jpg'].map((path) => ({ path, size: 1 })));
	assert.deepEqual(rows.map((r) => [r.kind, r.nice, r.of]), [['pic', '', 2], ['other', '', null], ['video', 'Lisia Nora S01E01', null], ['video', 'Lisia Nora S01E02', null], ['other', '', null]]);
});

test('the check of a series says what is wrong or missing', async () => {
	const PICS = [...FULL, 'season01-poster.jpg', 'season02-poster.jpg'];
	const eps = (/** @type {number} */ s, /** @type {number[]} */ list) => list.map((e) => `Lis S0${s}E${String(e).padStart(2, '0')}.mkv`);
	const look = (/** @type {string} */ name, /** @type {string[]} */ files, /** @type {Record<string, string[]>} */ dirs) => checkShow(`/s/${name}`, files.map((n) => entry(n)), Object.entries(dirs).map(([n, f]) => ({ name: n, entries: f.map((x) => entry(x)) })));
	const say = (/** @type {Parameters<typeof look>} */ ...a) => look(...a).flaws.map((x) => `${x.level} ${x.kind}`);
	const good = 'Lis (2020) [tmdbid-7]';
	assert.deepEqual(say(good, PICS, { 'Season 01': eps(1, [1, 2, 3]), 'Season 02': eps(2, [4, 5]) }), [], 'numbers may go on through the seasons');
	assert.match(look(good, PICS, { 'Season 01': eps(1, [1, 4, 5, 7]) }).flaws[0].text, /Sezon 1: brakuje odcinków 2, 3, 6\./);
	assert.deepEqual(say(good, PICS, { 'Season 01': ['Lis S01E01-E03.mkv', 'Lis 1x04.mkv', '05 - Koniec.mkv'] }), []);
	assert.deepEqual(say(good, PICS, { 'Season 01': ['Lis S01E01.mkv', 'Lis S01E01 HD.mkv', 'wywiad z lisem.mkv'] }), ['bad number', 'warn twice']);
	assert.deepEqual(say(good, PICS, { 'Season 01': eps(1, [1]), 'Season 02': [] }), ['warn film']);
	assert.deepEqual(say(good, FULL, { 'Season 00': eps(1, [2]), 'Season 01': eps(1, [1, 3]) }), ['warn number', 'info seasonPoster'], 'the file wins over the folder: nothing is missing');
	assert.deepEqual(say(good, [...PICS, ...eps(1, [1])], {}), ['info season']);
	assert.deepEqual(say(good, PICS, {}), ['bad film']);
	assert.deepEqual(say(good, PICS, { 'Season 01': [...eps(1, [1, 3]), 'Lis S01E02P.mkv'] }), ['bad number'], 'a name the server cannot read, but the episode is there');
	assert.deepEqual(say(good, PICS, { 'Season 01': eps(1, [1, 2]), 'Season 02': eps(1, [1, 2]) }), ['warn number'], 'a wrong season in the names is not the same episode twice');
	const typo = look('Lis (2020) [tvdbi-447248]', PICS, { 'Season 01': eps(1, [1]) });
	assert.deepEqual([typo.flaws[0].kind, typo.should], ['id', 'Lis (2020) [tvdbid-447248]']);
	assert.equal(look('Lisia Nora 2020', PICS, {}).should, 'Lisia_Nora (2020)');
	assert.equal(runs([1, 2, 3, 5, 7, 8]), '1–3, 5, 7, 8');
	/** @type {Record<string, string[]>} */
	const disk = { '/s': ['Razem/', `${good}/`, 'luzem S01E01.mkv'], [`/s/${good}`]: ['Season 01/', ...PICS], [`/s/${good}/Season 01`]: eps(1, [1]), '/s/Razem': ['Sowa (2001) [tmdbid-7]/'], '/s/Razem/Sowa (2001) [tmdbid-7]': ['Season 01/', ...PICS], '/s/Razem/Sowa (2001) [tmdbid-7]/Season 01': ['Sowa S01E01.mkv'] };
	const r = await checkShows('/s', async (d) => ({ entries: (disk[d] ?? []).map((n) => entry(n)) }));
	assert.deepEqual(r.films.map((f) => [f.name, f.flaws.map((x) => x.kind).join()]), [[good, 'twice'], ['luzem S01E01.mkv', 'loose'], ['Sowa (2001) [tmdbid-7]', 'twice']]);
});

test('the number of a series: the only one with this title is enough', async () => {
	const claims = (/** @type {Record<string, any>} */ c) => Object.fromEntries(Object.entries(c).map(([k, value]) => [k, [{ mainsnak: { datavalue: { value } } }]]));
	const entities = { Q1: { labels: { pl: { value: 'Lis' } }, claims: claims({ P4983: '7', P4835: 'lists/lis', P345: 'tt0000007', P580: { time: '+2020-01-01T00:00:00Z' } }) }, Q2: { labels: { pl: { value: 'Lis i spółka' } }, claims: claims({ P4835: '9' }) }, Q3: { labels: { pl: { value: 'Lis' } }, claims: claims({ P345: 'tt0000008' }) } };
	const get = /** @type {any} */ (async (/** @type {string} */ url) => ({ ok: true, json: async () => (new URL(url).searchParams.get('action') === 'query' ? { query: { search: Object.keys(entities).map((title) => ({ title })) } } : { entities }) }));
	const list = await findFilms('Lis', null, get, 'series');
	assert.deepEqual(list.map((f) => [f.tmdb, f.tvdb, f.year]), [['7', null, 2020], [null, '9', null]]);
	assert.equal(sureFilm(list, null, 'series')?.tmdb, '7');
});

test('versions of one film share its folder and only the same version counts as "there"', async () => {
	assert.equal(niceName(parseName('Blade.Runner.1982.Final.Cut.1080p')), 'Blade Runner (1982) - Final Cut');
	assert.equal(niceName(parseName('Uncut Gems 2019 2160p')), 'Uncut Gems (2019)', 'a word of the title is no version');
	assert.equal(placeFor('Blade Runner (1982) - Final Cut', 'imdbid-tt0000001').base, 'Blade Runner (1982) [imdbid-tt0000001] - Final Cut');
	/** @type {Record<string, any[]>} */
	const disk = { '/f': [{ dir: true, name: 'Blade Runner' }], '/f/Blade Runner': [{ dir: true, name: 'Blade_Runner (1982)' }], '/f/Blade Runner/Blade_Runner (1982)': [{ dir: false, name: 'Blade Runner (1982).mkv', size: 5 }] };
	const at = (/** @type {string} */ n) => resolvePlace('/f', n, async (d) => disk[d] ?? []);
	const cut = await at('Blade Runner (1982) - Final Cut'), same = await at('Blade Runner (1982)');
	assert.deepEqual([cut.there, cut.sub, cut.files?.length, cut.files?.[0].size], [false, 'Blade Runner/Blade_Runner (1982)', 1, 5]);
	assert.equal(same.there, true);
});

test('names the server knows and the panel used to get wrong', () => {
	for (const [from, to] of [['Show.2024.03.05.1080p', 'Show 2024-03-05'], ['[Group] Naruto - 120 [1080p]', 'Naruto S01E120'], ['Lisia Nora Sezon 1 Odc. 6', 'Lisia Nora S01E06'], ['Extended Family (2020)', 'Extended Family (2020)']]) assert.equal(niceName(parseName(from)), to, from);
});

test('a library looked at only in part says which folders, not that all is well', async () => {
	/** @type {(answers: Record<string, any>) => (d: string) => Promise<any>} */
	const ls = (answers) => async (d) => ({ entries: [], ...answers[d] });
	const dir = (/** @type {string} */ name) => ({ dir: true, size: 0, name }), file = (/** @type {string} */ name) => ({ dir: false, size: 9, name });
	const film = 'A (2001) [imdbid-tt0000001]';
	assert.deepEqual((await checkLibrary('/f', ls({ '/f': { entries: [dir(film)] }, [`/f/${film}`]: { entries: [file(`${film}.mkv`)] } }))).partial, []);
	assert.deepEqual((await checkLibrary('/f', ls({ '/f': { cut: true } }))).partial, [{ path: '/f', why: 'cut' }]);
	const r = await checkLibrary('/f', ls({
		'/f': { entries: [dir('Box'), dir('Zly'), dir('x')] },
		'/f/Box': { cut: true, entries: [dir(film)] }, [`/f/Box/${film}`]: { entries: [file(`${film}.mkv`)] },
		'/f/Zly': { error: 'Brak dostępu' },
		'/f/x': { entries: [dir('y')] }, '/f/x/y': { entries: [dir('z')] }, '/f/x/y/z': { entries: [dir('w')] }
	}));
	assert.deepEqual(r.partial.map((p) => [p.path, p.why]).sort(), [['/f/Box', 'cut'], ['/f/Zly', 'read'], ['/f/x/y/z', 'deep']]);
	const s = await checkShows('/s', ls({
		'/s': { entries: [dir('S (2001) [tmdbid-1]')] },
		'/s/S (2001) [tmdbid-1]': { entries: [dir('Season 01'), dir('Season 02'), dir('Season 03')] },
		'/s/S (2001) [tmdbid-1]/Season 01': { cut: true, entries: [file('S S01E01.mkv')] },
		'/s/S (2001) [tmdbid-1]/Season 02': { error: 'x' },
		'/s/S (2001) [tmdbid-1]/Season 03': { entries: [dir('w')] }
	}));
	assert.deepEqual(s.partial.map((p) => p.why), ['cut', 'read', 'deep']);
});

test('text glued to the episode number: the server skips such a file, the panel says so and proposes a name', () => {
	for (const l of ['P', 'p', 'x']) assert.match(nameHint(`Włatcy móch S08E01${l}.mkv`, 'tv_shows') ?? '', /brakuje spacji/);
	for (const ok of ['Włatcy móch S08E01.mkv', 'Włatcy móch S08E01 P.mkv', 'Włatcy móch S08E01b.mkv', 'Włatcy móch S08E01v2.mkv']) assert.equal(nameHint(ok, 'tv_shows'), null, ok);
	assert.match(nameHint('Włatcy móch.mkv', 'tv_shows') ?? '', /Brak numeru odcinka/);
	assert.equal(niceName(parseName(freeNumber('Włatcy móch S08E01P'))), 'Włatcy móch S08E01');
	assert.equal(niceName(parseName(freeNumber('Januszogród S01E10Jestem KIEROWNIKIEM'))), 'Januszogród S01E10');
	for (const same of ['Show S01E02E03', 'Show S01E02ep03', 'Show S01E02a', 'Show S01E02v2']) assert.equal(freeNumber(same), same);
	assert.equal(planFiles([{ path: 'Włatcy móch S08E01P.mkv', size: 1 }])[0].nice, 'Włatcy móch S08E01');
});
