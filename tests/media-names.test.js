// Names proposed for uploaded films, where they go, and what is said about names already in a library.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nameHint, niceName, parseName, placeFor, planFiles, resolvePlace } from '../src/lib/media-names.js';
import { kindOf, playsDirectly, toVtt } from '../src/lib/file-kinds.js';
import { parseRange } from '../src/lib/server/file-view.js';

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
		'Sezon 2 Odcinek 3': 'Serial S02E03'
	};
	for (const [from, to] of Object.entries(cases)) assert.equal(niceName(parseName(from, 2026)), to, from);
});

test('folders the server understands, safe on every system', () => {
	assert.deepEqual(placeFor('Rudy Ogon (2024)'), { sub: 'Rudy Ogon (2024)', base: 'Rudy Ogon (2024)' });
	assert.deepEqual(placeFor('Nocny Projektor S02E05'), { sub: 'Nocny Projektor/Season 02', base: 'Nocny Projektor S02E05' });
	assert.deepEqual(placeFor('../a/b: c?'), { sub: 'a b c', base: 'a b c' });
});

test('a batch: subtitles follow their film, extras are left out, the folder helps', () => {
	const rows = planFiles(['Rudy Ogon (2024)/film.mkv', 'Rudy Ogon (2024)/film.pl.srt', 'Rudy Ogon (2024)/plakat.jpg', 'Show/Season 01/S01E01.mkv', 'x/sample.mkv'].map((path) => ({ path, size: 1 })));
	assert.deepEqual(rows.map((r) => [r.kind, r.nice, r.on]), [['video', 'Rudy Ogon (2024)', true], ['subs', '', true], ['other', '', false], ['video', 'Show S01E01', true], ['video', 'Sample', false]]);
	assert.equal(rows[1].of, 0);
	assert.equal(rows[1].tail, '.pl');
	const two = planFiles([{ path: 'A.2020.CD1.avi', size: 1 }, { path: 'A.2020.CD2.avi', size: 1 }]);
	assert.notEqual(two[0].nice, two[1].nice, 'two files never get one name');
});

test('existing folders are reused, films and episodes that are there are noticed', async () => {
	/** @type {Record<string, any[]>} */
	const disk = {
		'/f': [{ dir: true, name: 'rudy ogon (2024)' }, { dir: false, name: 'Lisia.Nora.2019.mkv' }],
		'/f/rudy ogon (2024)': [{ dir: false, name: 'a.mkv' }],
		'/s': [{ dir: true, name: 'Nocny Projektor (2021)' }],
		'/s/Nocny Projektor (2021)': [{ dir: true, name: 'Sezon 2' }],
		'/s/Nocny Projektor (2021)/Sezon 2': [{ dir: false, name: 'np 2x05.mkv' }]
	};
	const ls = async (/** @type {string} */ d) => disk[d] ?? [];
	assert.deepEqual(await resolvePlace('/f', 'Rudy Ogon (2024)', ls), { sub: 'rudy ogon (2024)', base: 'Rudy Ogon (2024)', there: true });
	assert.equal((await resolvePlace('/f', 'Lisia Nora (2019)', ls)).there, true, 'also as a loose file');
	assert.deepEqual(await resolvePlace('/f', 'Nowy (2020)', ls), { sub: 'Nowy (2020)', base: 'Nowy (2020)', there: false });
	assert.deepEqual(await resolvePlace('/s', 'Nocny Projektor S02E05', ls), { sub: 'Nocny Projektor (2021)/Sezon 2', base: 'Nocny Projektor S02E05', there: true });
	assert.equal((await resolvePlace('/s', 'Nocny Projektor S02E06', ls)).there, false);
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
