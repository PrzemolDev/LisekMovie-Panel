import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, setSetting } from '../src/lib/server/db.js';
import { createNotifier, parseMentions } from '../src/lib/server/notify.js';
import { discordMessage, esc, panelAddress } from '../src/lib/server/discord.js';
import { createHeartbeat } from '../src/lib/server/heartbeat.js';
import { createWeekly, due, weeklyReport } from '../src/lib/server/weekly.js';
import { recordUptime } from '../src/lib/server/uptime.js';

const DISCORD = 'https://discord.com/api/webhooks/1/x';
const ID = '123456789012345678';
const ev = (/** @type {string} */ kind, /** @type {string} */ level) => ({ kind, level, repo: '', label: 'x', title: `${kind} @everyone`, text: '', url: '' });
const settle = () => new Promise((r) => setTimeout(r, 5));
/** Every component of a message, and all its text. @param {any} body */
function look(body) {
	/** @type {any[]} */
	const all = [];
	(function walk(/** @type {any} */ x) {
		if (Array.isArray(x)) return x.forEach(walk);
		if (!x || typeof x !== 'object') return;
		if (x.type) all.push(x);
		Object.values(x).forEach(walk);
	})(body.components);
	return { all, text: all.filter((c) => c.type === 10).map((c) => c.content).join('\n'), links: all.filter((c) => c.type === 2).map((c) => c.url) };
}
/** @param {any} cfg */
function setup(cfg) {
	const db = openDb(':memory:');
	setSetting(db, 'notify', { discord: DISCORD, ...cfg });
	/** @type {any[]} */
	const sent = [];
	const n = createNotifier({ db, collector: {}, fetchImpl: /** @type {any} */ (async (/** @type {string} */ _u, /** @type {any} */ o) => (sent.push(JSON.parse(o.body)), { ok: true })), log: () => {} });
	return { db, sent, n };
}

test('a failure mentions the chosen people, the rest is silent and mentions nobody', async () => {
	const { sent, n, db } = setup({ mention: [ID] });
	n.push([ev('release', 'ok'), ev('host_service', 'bad')]);
	await settle();
	assert.equal(sent.length, 2);
	assert.equal(sent[0].components[0].content, `<@${ID}>`);
	assert.deepEqual(sent[0].allowed_mentions, { parse: [], users: [ID] });
	assert.equal(sent[0].flags, 32768);
	assert.doesNotMatch(look(sent[1]).text, /<@/);
	assert.deepEqual(sent[1].allowed_mentions, { parse: [], users: [] });
	assert.equal(sent[1].flags, 32768 + 4096);
	setSetting(db, 'notify', { discord: DISCORD, silent: false });
	n.push([ev('release', 'ok')]);
	await settle();
	assert.equal(sent[2].flags, 32768);
});

test('quiet hours: a failure and its end come at once, the rest waits', async () => {
	const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Warsaw' }).format(new Date()));
	const quiet = { on: true, from: h, to: (h + 2) % 24 };
	const { sent, n, db } = setup({ quiet });
	n.push([ev('host_down', 'bad'), ev('release', 'ok')]);
	n.push([ev('host_down', 'ok')]);
	await settle();
	assert.deepEqual(sent.map((s) => look(s).text), ['## host\\_down @everyone', '## host\\_down @everyone']);
	const waiting = () => n.history({ security: true }).filter((m) => m.status === 'wait').map((m) => m.kind);
	assert.deepEqual(waiting(), ['release']);
	setSetting(db, 'notify', { discord: DISCORD, quiet, urgentAlways: false });
	n.push([ev('host_down', 'bad')]);
	await settle();
	assert.equal(sent.length, 2);
	assert.deepEqual(waiting(), ['host_down', 'release']);
});

test('people to mention: only Discord IDs', () => {
	assert.deepEqual(parseMentions(''), []);
	assert.deepEqual(parseMentions(`<@${ID}>, ${ID} 98765432109876543`), [ID, '98765432109876543']);
	assert.equal(parseMentions('przemek'), null);
	assert.equal(parseMentions('@everyone'), null);
});

test('heartbeat: pings the address, and never shows it in an error', async () => {
	const db = openDb(':memory:');
	/** @type {string[]} */
	const urls = [];
	let answer = () => Promise.resolve({ ok: true, status: 200 });
	const h = createHeartbeat({ db, now: () => 7, fetchImpl: /** @type {any} */ ((/** @type {string} */ u) => (urls.push(u), answer())) });
	assert.equal(await h.ping(), null);
	assert.equal(urls.length, 0, 'nothing is sent without an address');
	setSetting(db, 'notify', { heartbeat: 'https://hc-ping.com/secret' });
	assert.equal(await h.ping(), null);
	assert.deepEqual(h.last(), { at: 7, error: null });
	answer = () => Promise.reject(new Error('fetch https://hc-ping.com/secret failed'));
	assert.doesNotMatch(String(await h.ping()), /secret/);
	answer = () => Promise.resolve({ ok: false, status: 404 });
	assert.match(String(await h.ping()), /nie zna/);
});

test('weekly report: when it is due', () => {
	const at = { day: 0, hour: 18 };
	const tz = 'Europe/Warsaw';
	const t = (/** @type {string} */ s) => Date.parse(s);
	assert.equal(due(at, null, tz, t('2026-12-27T16:59:00Z')), null, '17:59 in Warsaw');
	assert.equal(due(at, null, tz, t('2026-12-27T17:00:00Z')), '2026-12-27');
	assert.equal(due(at, '2026-12-27', tz, t('2026-12-27T20:00:00Z')), null, 'once');
	assert.equal(due(at, '2026-12-20', tz, t('2026-12-28T08:00:00Z')), '2026-12-27', 'the panel was off on Sunday');
	assert.equal(due(at, '2026-12-20', tz, t('2026-12-30T08:00:00Z')), null, 'too late');
	assert.equal(due(at, null, tz, t('2026-12-28T08:00:00Z')), null, 'a new panel does not make up for a missed day');
});

test('weekly report: a good week, a bad week, and one message a week', async () => {
	const now = Date.parse('2026-12-27T18:00:00Z');
	const db = openDb(':memory:');
	for (let i = 0; i < 200; i++) recordUptime(db, true, now - i * 60e3);
	const x = { db, disks: [{ mount: '/', avail: 174 * 1073741824, pct: 20 }], dbBackup: now - 864e5 * 2, panelCopy: now - 3600e3, releases: [{ label: 'Desktop', tag: 'v0.5.0' }], now };
	const good = weeklyReport(x);
	assert.match(good.title, /wszystko w porządku/);
	assert.match(good.text, /100% czasu \(bez przerw/);
	assert.match(good.text, /174,00/);
	assert.match(good.text, /panel mierzy od 27 grudnia/, 'three hours are not a week');
	assert.match(good.text, /sprzed 2 dni/);
	assert.match(good.text, /Desktop v0\.5\.0/);
	for (let i = 0; i < 10; i++) recordUptime(db, false, now - i * 60e3);
	db.prepare("INSERT INTO incidents (key, kind, level, title, started_at, seen_at, ended_at) VALUES ('service', 'service', 'bad', 'Serwer LisekMovie nie działał', ?, ?, ?)").run(now - 600e3, now, now);
	const bad = weeklyReport({ ...x, disks: null, dbBackup: null, panelCopy: null, releases: [] });
	assert.match(bad.title, /jest co sprawdzić/);
	assert.match(bad.text, /95,2% czasu \(przerwy razem: 10 min;/);
	assert.match(bad.text, /Awarie: 1\n {3}• Serwer LisekMovie nie działał \(10 min\)/);
	assert.match(bad.text, /Nie ma żadnej kopii bazy/);
	const quietAbout = weeklyReport({ ...x, disks: undefined, dbBackup: undefined });
	assert.doesNotMatch(quietAbout.text, /Maszyna|bazy/, 'no machine in the panel: nothing about it');

	setSetting(db, 'notify', { discord: DISCORD });
	/** @type {any[]} */
	const out = [];
	const w = createWeekly({ db, build: async () => good, notify: (e) => out.push(...e), now: () => now });
	await w.check();
	await w.check();
	assert.equal(out.length, 1);
});

test('a card Discord refuses goes out as a plain message, once', async () => {
	const db = openDb(':memory:');
	setSetting(db, 'notify', { discord: DISCORD, mention: [ID] });
	/** @type {any[]} */
	const calls = [];
	const n = createNotifier({ db, collector: {}, log: () => {}, fetchImpl: /** @type {any} */ (async (/** @type {string} */ u, /** @type {any} */ o) => (calls.push([u, JSON.parse(o.body)]), { ok: calls.length > 1, status: 400, text: async () => 'bad' })) });
	n.push([ev('host_down', 'bad')]);
	await settle();
	assert.deepEqual(calls.map((c) => c[0]), [`${DISCORD}?wait=true&with_components=true`, `${DISCORD}?wait=true`]);
	assert.equal(calls[1][1].content, `<@${ID}>`);
	assert.equal(calls[1][1].embeds[0].title, 'host_down @everyone');
	assert.equal(calls[1][1].components, undefined);
	assert.deepEqual(n.lastError(), {});
});

test("Discord cards keep to Discord's limits and show outside text as it is", () => {
	const many = Array.from({ length: 50 }, (_, i) => ({ ...ev('ci_failed', 'bad'), title: `${i} ${'*'.repeat(300)}`, text: 'x'.repeat(3000), url: 'https://github.com/a/b' }));
	for (const m of [discordMessage(many, {}), discordMessage(many.slice(0, 1), { mention: [ID] })]) {
		const { all, text } = look(m.body);
		assert.ok(all.length <= 40 && text.length <= 4000, `${all.length} parts, ${text.length} characters`);
	}
	assert.match(look(discordMessage(many, {}).body).text, /i jeszcze \d+/);
	assert.equal(esc('[x](https://a.pl/b_c) <@1> **b**'), '\\[x\\](https://a.pl/b_c) \\<@1\\> \\*\\*b\\*\\*');
});

test('buttons: a page of the panel only when others can open its address', () => {
	assert.equal(panelAddress({ ORIGIN: 'http://localhost:3131', HOST: '10.8.0.1', PORT: '3131' }), 'http://10.8.0.1:3131');
	assert.equal(panelAddress({ ORIGIN: 'https://panel.example.com', HOST: '127.0.0.1' }), 'https://panel.example.com');
	assert.equal(panelAddress({ ORIGIN: 'http://localhost:3000', HOST: '127.0.0.1' }), '');
	assert.equal(panelAddress({ HOST: '0.0.0.0', PORT: '3000' }), '');
	const e = { ...ev('host_down', 'bad'), page: '/maszyna', pageButton: 'Otwórz Maszynę' };
	assert.deepEqual(look(discordMessage([e], { panel: 'http://10.8.0.1:3131' }).body).links, ['http://10.8.0.1:3131/maszyna']);
	assert.deepEqual(look(discordMessage([e], {}).body).links, []);
});

test('weekly report on Discord: days, disks, only the newest versions', () => {
	const now = Date.parse('2026-12-24T17:00:00Z');
	const db = openDb(':memory:');
	const add = db.prepare('INSERT INTO uptime (h, up, total) VALUES (?, ?, 60)');
	for (let h = 0; h < 30 * 24; h++) add.run(now - h * 3600e3, h < 2 ? 0 : 60);
	db.prepare("INSERT INTO incidents (key, kind, level, title, started_at, seen_at, ended_at) VALUES ('down', 'down', 'bad', 'Brak połączenia z maszyną', ?, ?, ?)").run(now - 7200e3, now, now);
	const releases = ['v0.4.7', 'v0.4.6', 'v0.4.5'].map((tag) => ({ label: 'Desktop', tag, url: `https://github.com/a/b/releases/${tag}` }));
	const e = weeklyReport({ db, disks: [{ mount: '/', avail: 174 * 1024 ** 3, pct: 11 }, { mount: '/mnt/16TB', avail: 4751 * 1024 ** 3, pct: 66 }], dbBackup: now, panelCopy: now, releases, now });
	const { all, text } = look(discordMessage([e], { panel: 'http://10.8.0.1:3131', image: 'https://a.pl/i.png' }).body);
	assert.ok(all.length <= 40);
	assert.match(text, /18–24 grudnia 2026/);
	assert.match(text, /\*\*Jedna rzecz do sprawdzenia:\*\* Brak połączenia z maszyną \(2 godz\.\)/);
	assert.match(text, /\n🟩🟩🟩🟩🟩🟩🟧\n-# od piątku do dzisiaj · 1 awaria · przerwy razem: 2 godz\.\n/);
	assert.match(text, /\*\*System\*\* · wolne 174\u00a0GB/);
	assert.match(text, /\*\*16TB\*\* · wolne 4,6\u00a0TB/);
	assert.match(text, /\[v0\.4\.7\]\(\S+\) i 2 wcześniejsze/);
	assert.doesNotMatch(text, /v0\.4\.6|mierzy od/);
	assert.match(e.text, /Desktop v0\.4\.7\./);
});
