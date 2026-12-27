// "Do dodania": what is still being written waits, sure films are ready, conflicts wait for a person, nothing goes in by itself unless allowed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/lib/server/db.js';
import { createInbox, readTree, settled } from '../src/lib/server/inbox.js';
import { asVersion, judge, oddLength, versus } from '../src/lib/add-plan.js';
import { addChecks, createCoverage, listTransfers, noteTransfer } from '../src/lib/server/transfers.js';
import { fromProbe, polish } from '../src/lib/media-facts.js';

const probe = (lang = 'pol', w = 1920) => ({ format: { format_name: 'matroska', duration: '6000' }, streams: [{ codec_type: 'video', codec_name: 'h264', width: w, height: Math.round(w * 9 / 16), pix_fmt: 'yuv420p' }, { codec_type: 'audio', codec_name: 'ac3', channels: 6, tags: { language: lang, title: lang === 'pol' ? 'Lektor' : '' } }] });

test('a file that is still being written waits, and its folder with it', () => {
	const f = (/** @type {string} */ path, mtime = 100, size = 5) => ({ path, mtime, size });
	const now = [f('a.mkv'), f('b.mkv', 950), f('Serial/1.mkv'), f('Serial/2.mkv.part'), f('c.mkv', 100, 6), f('new.mkv')];
	const before = new Map(now.filter((x) => x.path !== 'new.mkv').map((x) => [x.path, `${x.path === 'c.mkv' ? 5 : x.size}|${x.mtime}`]));
	const r = settled(now, before, 1000);
	assert.deepEqual([r.ready.map((x) => x.path), r.waiting], [['a.mkv'], 5]);
	assert.deepEqual(readTree(['5\t1.5\tA/b\tc.mkv', '1\t2\ta.mkv']).map((x) => x.path), ['a.mkv']);
});

test('ready, needs a look, there, broken', () => {
	const facts = fromProbe(probe()), p = polish(facts), film = { tag: 'imdbid-tt1', runtime: 100 };
	const v = { nice: 'Matrix (1999)', size: 5, type: 'movies', facts, polish: p, id: 'imdbid-tt1', films: [film], files: [] };
	assert.deepEqual([judge(v).state, judge(v).sure], ['ready', true]);
	for (const [change, text] of /** @type {[any, RegExp][]} */ ([[{ nice: 'Matrix' }, /rok/], [{ id: '' }, /Wybierz, który to film/], [{ id: '', films: [] }, /Nie znam numeru/], [{ wrong: 'Inny (2000)' }, /Inny \(2000\)/], [{ films: [{ ...film, runtime: 180 }] }, /180 min/], [{ files: [{ name: 'x', size: 1 }] }, /inna wersja/], [{ type: 'tv_shows' }, /numer odcinka/]])) {
		const r = judge({ ...v, ...change });
		assert.deepEqual([r.state, r.sure], ['look', false], JSON.stringify(change));
		assert.ok(r.notes.some((n) => text.test(n.text)), `${text}: ${JSON.stringify(r.notes)}`);
	}
	assert.equal(judge({ ...v, there: true }).state, 'there');
	assert.equal(judge({ ...v, facts: null }).state, 'bad');
	assert.equal(judge({ ...v, size: 0 }).state, 'bad');
	const en = fromProbe(probe('eng'));
	assert.deepEqual([judge({ ...v, facts: en, polish: polish(en) }).state, judge({ ...v, facts: en, polish: polish(en) }).sure], ['ready', false], 'no Polish: said, but not by itself');
	assert.ok(oddLength(600, 100) && !oddLength(5700, 100) && !oddLength(null, 100));
	assert.equal(asVersion('Matrix (1999)', { ...(/** @type {any} */ (facts)), res: '4K' }, ['4K']), 'Matrix (1999) - 4K 2');
	assert.equal(versus({ facts, name: 'a', size: 1 }, { facts: null, name: 'b', size: 1 }).verdict, 'unknown');
});

/** A machine in memory. @param {{ old?: any[], files?: Record<string, any> }} [o] */
function machine({ old = [], files = { 'Nocny.Projektor.2021.mkv': probe() } } = {}) {
	/** @type {string[]} */
	const calls = [];
	const p = (/** @type {string} */ a) => Buffer.from(a.slice(1), 'base64url').toString();
	return { calls, config: { configured: true }, get: () => ({ ok: true, status: { rootHelper: true, agent: 13 } }), call: async (/** @type {string} */ cmd) => {
		const [verb, ...a] = cmd.split(' ');
		calls.push([verb, ...a.map(p)].join(' '));
		if (verb === 'fs-roots') return { ok: true, roots: [{ kind: 'media', label: 'Filmy', path: '/m', exists: true }, { kind: 'upload', label: 'Wgrane', path: '/u', exists: true }] };
		if (verb === 'lib-types') return { ok: true, libraries: [{ name: 'Filmy', type: 'movies', paths: ['/m'] }] };
		if (verb === 'fs-tree') return { ok: true, now: 10000, files: Object.keys(files).map((f) => `5\t100\t${f}`) };
		if (verb === 'fs-ls') return p(a[0]) === '/m' ? { ok: true, entries: old } : { ok: false, message: 'not found' };
		if (verb === 'fs-probe') { const f = files[p(a[0]).replace('/u/', '')]; return f ? { ok: true, probe: f } : { ok: true, size: 5, probe: probe() }; }
		return { ok: true };
	} };
}
const wiki = async (/** @type {any} */ url) => new Response(JSON.stringify(String(url).includes('list=search') ? { query: { search: [{ title: 'Q1' }] } } : { entities: { Q1: { labels: { pl: { value: 'Nocny Projektor' } }, claims: { P345: [{ mainsnak: { datavalue: { value: 'tt7654321' } } }], P577: [{ mainsnak: { datavalue: { value: { time: '+2021-01-01T00:00:00Z' } } } }] } } } }));

test('found, told once, and put in its place only after a click', async (t) => {
	t.mock.method(globalThis, 'fetch', wiki);
	const db = openDb(':memory:'), host = machine();
	/** @type {any[]} */
	const told = [];
	const box = createInbox({ db, host, off: () => null, notify: (e) => told.push(...e) });
	await box.look();
	assert.equal(box.get().found.length, 0, 'the first look only remembers');
	await box.look();
	await box.look();
	const [f] = box.get().found;
	assert.deepEqual([f.state, f.sure, f.files[0].sub, f.files[0].name], ['ready', true, 'Nocny Projektor/Nocny_Projektor (2021) [imdbid-tt7654321]', 'Nocny Projektor (2021) [imdbid-tt7654321].mkv']);
	assert.equal(told.length, 1);
	assert.ok(!host.calls.some((c) => c.startsWith('fs-place')), 'off by default');
	await box.place(f.files, 'ola');
	assert.ok(host.calls.includes(`fs-place /u/Nocny.Projektor.2021.mkv /m/${f.files[0].sub} /${f.files[0].name}`));
	const { rows } = listTransfers(db);
	assert.deepEqual([rows[0].user, rows[0].kind, rows[0].state, rows[0].checks], ['ola', 'inbox', 'ok', { content: 'all', opens: true }]);
});

test('automatic only when turned on, only for sure ones, never when changes are locked', async (t) => {
	t.mock.method(globalThis, 'fetch', wiki);
	const run = async (/** @type {any} */ o, off = /** @type {string|null} */ (null)) => {
		const host = machine(o), box = createInbox({ db: openDb(':memory:'), host, off: () => off });
		box.setAuto(true);
		await box.look();
		await box.look();
		await new Promise((r) => setTimeout(r, 30));
		return host.calls.filter((c) => c.startsWith('fs-place')).length;
	};
	assert.equal(await run({}), 1);
	assert.equal(await run({}, 'zablokowane'), 0);
	assert.equal(await run({ files: { 'Nocny.Projektor.2021.mkv': probe('eng') } }), 0, 'no Polish: ask');
	assert.equal(await run({ files: { 'Nocny.Projektor.2021.mkv': probe(), 'x/Nocny Projektor (2021).avi': probe() } }), 0, 'two files, one film: ask');
	assert.equal(await run({ old: ['f\t5\t0\to\t644\tNocny Projektor (2021).mkv'] }), 0, 'already there');
});

test('only from the folder for uploads into a library', () => {
	const box = createInbox({ db: openDb(':memory:'), host: machine(), off: () => null });
	const roots = [{ kind: 'media', path: '/m' }, { kind: 'upload', path: '/u' }, { kind: 'backup', path: '/b' }], ok = { from: '/u/a.mkv', root: '/m', sub: 'A/B', name: 'a.mkv', title: 'A' };
	assert.ok(box.check(ok, roots));
	for (const bad of [{ from: '/m/a.mkv' }, { from: '/u/../m/a' }, { root: '/b' }, { root: '/x' }, { sub: '../x' }, { name: 'a/b' }, { name: '.lisek-x' }, { name: 'a\nb' }, { title: null }]) assert.equal(box.check({ ...ok, ...bad }, roots), null, JSON.stringify(bad));
});

test('the history: honest about what was compared, searchable, own rows only', () => {
	const c = createCoverage();
	c.piece('a', 0, 10, true); c.piece('a', 10, 5, true);
	assert.equal(c.done('a', 15), 'all');
	c.piece('b', 0, 10, true); c.piece('b', 10, 5, false);
	assert.equal(c.done('b', 15), 'part');
	c.piece('c', 10, 5, true);
	assert.equal(c.done('c', 15), null, 'the beginning was sent before the panel started');
	const db = openDb(':memory:'), t = { user: 'ola', kind: /** @type {const} */ ('upload'), title: '100% Wilk', path: '/m/w', size: 5, state: /** @type {const} */ ('ok') };
	const id = noteTransfer(db, t);
	noteTransfer(db, { ...t, title: 'Inny', state: 'bad' });
	assert.equal(addChecks(db, id, 'jan', { server: true }), false);
	assert.equal(addChecks(db, id, 'ola', { server: true }), true);
	assert.deepEqual(listTransfers(db, { q: '0% w' }).rows.map((r) => [r.title, r.checks]), [['100% Wilk', { server: true }]]);
	assert.deepEqual(listTransfers(db, { state: 'bad' }).rows.map((r) => r.title), ['Inny']);
	assert.equal(listTransfers(db, { limit: 1 }).more, true);
});
