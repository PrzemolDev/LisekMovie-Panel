// The library as a whole: problems, the same film twice, what each app does with a file, when a disk runs out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compatibility, factsOf, findTwice, groupIssues, notTwice, realGaps, happened, issueKey, outlook, wayFor } from '../src/lib/library.js';

let nr = 0;
/** @param {any} o @returns {any} */
const item = ({ v = {}, a = {}, subs = [], ...o } = {}) => ({ id: `i${++nr}`, title: 'Film', type: 'movie', year: 2020, season: null, episode: null, series: null, library: 'Filmy', path: `/f/Film (2020)/Film ${nr}.mkv`, size: 1000 + nr, container: 'matroska,webm', duration: 6000, bitrate: 8000, state: null, versionOf: null, probed: true, probeError: null, streams: [{ t: 'video', c: 'h264', w: 1920, h: 1080, b: 8, ...v }, { t: 'audio', c: 'aac', ch: 2, l: 'pol', d: true, ...a }, ...subs], ...o });
/** @param {any} m @param {string} app */
const way = (m, app) => wayFor(m, app).way;

test('what the server does with a file on each app, as its own rules say', () => {
	const plain = item();
	assert.deepEqual(['desktop', 'androidtv', 'android', 'ios', 'web'].map((a) => way(plain, a)), ['direct', 'direct', 'direct', 'light', 'light'], 'MKV has to be repacked for an iPhone and a browser');
	assert.equal(way(item({ container: 'mov,mp4,m4a', path: '/f/a.mp4' }), 'ios'), 'direct');
	assert.equal(way(item({ a: { c: 'dts', ch: 6 } }), 'android'), 'light');
	const hdr = item({ v: { c: 'hevc', b: 10, x: 'smpte2084' } });
	assert.deepEqual(['desktop', 'ios', 'androidtv'].map((a) => way(hdr, a)), ['direct', 'unknown', 'unknown'], 'whether HDR is changed depends on a setting of the server');
	assert.equal(way(item({ v: { c: 'hevc', b: 10, dv: 5 } }), 'desktop'), 'convert');
	assert.equal(way(item({ v: { c: 'vc1' } }), 'android'), 'convert');
	assert.equal(way(item({ v: { c: 'h264', i: 'tt' } }), 'web'), 'convert');
	assert.equal(way(item({ probed: false }), 'desktop'), 'unknown');
	assert.equal(way(item({ streams: null }), 'desktop'), 'unknown');
});

test('what was really played settles it, and the choice of a viewer says nothing about the file', () => {
	const seen = item({ v: { c: 'hevc', b: 10 } }), twin = item({ v: { c: 'hevc', b: 10 } }), other = item({ v: { c: 'av1' } });
	/** @param {any} o @returns {any} */
	const play = (o) => ({ id: seen.id, title: '', path: '', app: 'androidtv', platform: '', device: 'tv', method: 'direct_play', reasons: null, n: 2, stalls: 0, dropped: 0, seconds: 10, last: 5, ...o });
	const r = compatibility([seen, twin, other], [play({}), play({ method: 'transcode', reasons: ['bitrate_above_limit'], last: 9 })]);
	assert.deepEqual(r.map((x) => [x.apps.androidtv.way, x.apps.androidtv.by]), [['direct', 'seen'], ['direct', 'alike'], ['unknown', 'rule']]);
	assert.equal(happened(play({ method: 'transcode', reasons: ['bitrate_above_limit', 'video_codec_not_supported'] })), 'convert');
	assert.equal(compatibility([seen], [play({ method: 'transcode', reasons: ['video_codec_not_supported'], last: 9 }), play({})])[0].apps.androidtv.way, 'convert', 'the newest counts');
});

test('the same film twice, versions and different cuts are not mixed up', () => {
	const a = item({ path: '/f/A (2020) [imdbid-tt1234567]/A (2020) [imdbid-tt1234567].mkv', size: 50, title: 'A' }), b = item({ path: '/f/A (2020)/A.mkv', size: 30, title: 'A' });
	const [t] = findTwice([a, b, item({ title: 'B' })]);
	assert.deepEqual([t.how, t.extra, t.copies.map((m) => m.id)], ['copies', 30, [a.id, b.id]], 'once with a number and once without');
	assert.equal(findTwice([a, { ...b, versionOf: a.id }])[0].how, 'versions');
	assert.equal(findTwice([a, { ...b, path: "/f/A (2020)/A (2020) - Director's Cut.mkv" }])[0].how, 'versions');
	assert.equal(findTwice([a, { ...b, size: 50 }])[0].how, 'same');
	assert.equal(findTwice([a, { ...b, state: 'missing' }]).length, 0);
	const e = (/** @type {any} */ o) => item({ type: 'episode', series: 'Dark (2017)', season: 1, episode: 2, ...o });
	assert.deepEqual(findTwice([e({}), e({}), e({ episode: 3 }), e({ series: 'Lost' }), e({ episode: null }), e({ episode: null })]).map((x) => x.title), ['Dark S01E02']);
});

test('problems by kind, the worst first, hidden ones stay hidden', () => {
	/** @param {any} o @returns {any} */
	const i = (o) => ({ kind: 'missing_artwork', title: 'A', library: 'Filmy', path: '/f/a.mkv', details: {}, since: 1, ...o });
	const all = [i({ details: { missing: ['poster', 'logo'] } }), i({ kind: 'unreadable' }), i({ kind: 'something_new', path: null }), i({ kind: 'numbering_gap', details: { season: 2, missing: [3, 4] } })];
	const g = groupIssues(all);
	assert.equal(g[0].kind, 'unreadable');
	assert.equal(g.find((x) => x.kind === 'something_new')?.label, 'something new', 'a kind the panel does not know is still shown');
	assert.match(g.find((x) => x.kind === 'missing_artwork')?.list[0].more ?? '', /plakatu, logo/);
	assert.match(g.find((x) => x.kind === 'numbering_gap')?.list[0].more ?? '', /Sezon 2, brakuje: 3, 4/);
	assert.equal(groupIssues(all, new Set([issueKey(all[1])])).length, 3);
});

test('facts in the same shape as from ffprobe', () => {
	const f = factsOf(item({ v: { c: 'hevc', w: 3840, h: 1600, b: 10, dv: 8 }, subs: [{ t: 'subtitle', c: 'subrip', l: 'pol', fc: true }] }));
	assert.ok(f);
	assert.deepEqual([f.res, f.video, f.hdr, f.container, f.audio[0].lang, f.subs[0]], ['4K', 'HEVC', 'Dolby Vision', 'MKV', 'pl', { lang: 'pl', title: '', codec: 'SRT', forced: true }]);
	assert.equal(factsOf(item({ probed: false })), null);
});

test('the future of a disk is told only from enough days', () => {
	const GB = 1e9, notes = (/** @type {number} */ days, /** @type {number} */ per) => /** @type {[number, number][]} */ (Array.from({ length: days * 24 }, (_, h) => [h * 36e5, 500 * GB + (h / 24) * per * GB]));
	const disk = { size: 1000 * GB, free: 400 * GB };
	assert.equal(outlook(notes(2, 10), disk), null);
	const o = outlook(notes(20, 5), disk);
	assert.ok(o);
	assert.deepEqual([Math.round(o.left ?? 0), o.in30, o.in90], [80, 75, 100]);
	assert.equal(outlook(notes(20, 0), disk)?.left, null);
	assert.equal(outlook([], disk), null);
});

test('a slip in a name is not called the same film twice', () => {
	const rc = ['/s/Randy (2012)/Season 01/Randy S01E05-E06 A.mkv', '/s/Randy (2012)/Season 02/Randy S01E05-E06 B.mkv'];
	assert.equal(notTwice(rc), 'season', 'season 2 with S01 in the names');
	assert.equal(notTwice(['/s/A/Season 01/A S01E05.mkv', '/s/B/Season 01/A S01E05 B.mkv']), null);
	assert.equal(notTwice(['/f/C.K (1986) [imdbid-tt0092713]/C.K (1986)-part-1 [imdbid-tt0092713].mkv', '/f/C.K (1986) [imdbid-tt0092713]/C.K (1986)-part-2 [imdbid-tt0092713].mkv']), 'parts');
	assert.equal(notTwice(['/f/Thunderball (1965) [imdbid-tt0093428]/a.ts', '/f/The_Living_Daylights (1987) [imdbid-tt0093428]/b.ts']), 'number');
	assert.equal(notTwice(['/f/Top_Gun_Maverick (2022) [imdbid-tt1745960]/a.mkv', '/f/Top_Gun_Maverick_60FPS (2022) [imdbid-tt1745960]/b.mkv']), null, 'really the same film');
	const members = (/** @type {string[]} */ p) => ({ members: p.map((path) => ({ path })) }), i = (/** @type {any} */ o) => ({ title: 'A', library: 'S', path: '/x', since: 1, ...o });
	assert.deepEqual(groupIssues([i({ kind: 'duplicate_episode', details: { season: 1, episode: 5, ...members(rc) } })]).map((g) => [g.kind, g.list[0].more]), [['wrong_season', 'S01E05']]);
	const e = (/** @type {number} */ n) => item({ type: 'episode', season: 1, episode: 5, series: 'Randy (2012)', path: rc[n], size: 10 + n });
	assert.equal(findTwice([e(0), e(1)])[0].how, 'season');
});

test('a poster is only called missing when it is', () => {
	const i = (/** @type {string[]} */ missing) => ({ kind: 'missing_artwork', title: 'A', library: 'F', path: '/f/' + missing.join(), details: { missing }, since: 1 });
	assert.deepEqual(groupIssues([i(['logo']), i(['backdrop', 'logo']), i(['poster', 'logo'])]).map((g) => [g.kind, g.list.length]), [['missing_artwork', 1], ['missing_extras', 2]]);
});

test('a season that counts on, or a file with an unreadable name, is no gap', () => {
	const ep = (/** @type {number} */ season, /** @type {number} */ episode) => item({ type: 'episode', season, episode, path: `/s/A (2000)/Season 0${season}/A S0${season}E${episode}.mkv` });
	const gap = (/** @type {number} */ season, /** @type {number[]} */ missing) => ({ kind: 'numbering_gap', title: 'A', library: 'S', path: '/s/A (2000)/Season 01/A S01E1.mkv', details: { season, missing }, since: 1 });
	const bad = { kind: 'no_episode_number', title: 'x', library: 'S', path: '/s/A (2000)/Season 02/A S02E05P.mkv', details: {}, since: 1 };
	const items = [ep(1, 1), ep(1, 2), ep(1, 3), ep(2, 4), ep(2, 6), ep(3, 2)];
	assert.deepEqual(realGaps([gap(2, [1, 2, 3, 5]), bad], items).map((x) => x.kind), ['no_episode_number'], 'counts on from 3, and 5 is there under a bad name');
	assert.deepEqual(realGaps([gap(2, [1, 2, 3, 5])], items)[0].details.missing, [5]);
	assert.deepEqual(realGaps([gap(3, [1])], items)[0].details.missing, [1], 'numbers that begin again');
});
