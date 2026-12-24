import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, getSetting, setSetting } from '../src/lib/server/db.js';
import { createNotifier, parseMentions } from '../src/lib/server/notify.js';
import { createHeartbeat } from '../src/lib/server/heartbeat.js';
import { createWeekly, due, weeklyReport } from '../src/lib/server/weekly.js';
import { recordUptime } from '../src/lib/server/uptime.js';

const DISCORD = 'https://discord.com/api/webhooks/1/x';
const ID = '123456789012345678';
const ev = (/** @type {string} */ kind, /** @type {string} */ level) => ({ kind, level, repo: '', label: 'x', title: `${kind} @everyone`, text: '', url: '' });
const settle = () => new Promise((r) => setTimeout(r, 5));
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
	assert.equal(sent[0].content, `<@${ID}>`);
	assert.deepEqual(sent[0].allowed_mentions, { parse: [], users: [ID] });
	assert.equal(sent[0].flags, undefined);
	assert.equal(sent[1].content, undefined);
	assert.deepEqual(sent[1].allowed_mentions, { parse: [], users: [] });
	assert.equal(sent[1].flags, 4096);
	setSetting(db, 'notify', { discord: DISCORD, silent: false });
	n.push([ev('release', 'ok')]);
	await settle();
	assert.equal(sent[2].flags, undefined);
});

test('quiet hours: a failure and its end come at once, the rest waits', async () => {
	const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Warsaw' }).format(new Date()));
	const quiet = { on: true, from: h, to: (h + 2) % 24 };
	const { sent, n, db } = setup({ quiet });
	n.push([ev('host_down', 'bad'), ev('release', 'ok')]);
	n.push([ev('host_down', 'ok')]);
	await settle();
	assert.deepEqual(sent.map((s) => s.embeds[0].title), ['host_down @everyone', 'host_down @everyone']);
	assert.deepEqual(getSetting(db, 'notify_queue', []).map((/** @type {any} */ e) => e.kind), ['release']);
	setSetting(db, 'notify', { discord: DISCORD, quiet, urgentAlways: false });
	n.push([ev('host_down', 'bad')]);
	await settle();
	assert.equal(sent.length, 2);
	assert.equal(getSetting(db, 'notify_queue', []).length, 2);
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
	assert.match(good.text, /100% czasu\./);
	assert.match(good.text, /174,00/);
	assert.match(good.text, /sprzed 2 dni/);
	assert.match(good.text, /Desktop v0\.5\.0/);
	for (let i = 0; i < 10; i++) recordUptime(db, false, now - i * 60e3);
	db.prepare("INSERT INTO incidents (key, kind, level, title, started_at, seen_at, ended_at) VALUES ('service', 'service', 'bad', 'Serwer LisekMovie nie działał', ?, ?, ?)").run(now - 600e3, now, now);
	const bad = weeklyReport({ ...x, disks: null, dbBackup: null, panelCopy: null, releases: [] });
	assert.match(bad.title, /jest co sprawdzić/);
	assert.match(bad.text, /95,2% czasu \(przerwy razem: 10 min\)/);
	assert.match(bad.text, /Awarie: 1\n {3}• Serwer LisekMovie nie działał/);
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
