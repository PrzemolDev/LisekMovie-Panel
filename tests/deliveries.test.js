// Notifications that do not get through: kept, tried again, shown, and never sent twice once confirmed (audit, point 02).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getSetting, openDb, setSetting } from '../src/lib/server/db.js';
import { createNotifier } from '../src/lib/server/notify.js';
import { KEEP_ROWS, MAX_WAITING, retryDelay } from '../src/lib/server/deliveries.js';
import { ownAlerts } from '../src/lib/server/own-alerts.js';
import { createBackups } from '../src/lib/server/backups.js';
import { createWeekly } from '../src/lib/server/weekly.js';

const DISCORD = 'https://discord.com/api/webhooks/1/tajne', HOOK = 'https://hook.example.com/tajne';
const MIN = 60e3, HOUR = 3600e3;
const NOON = Date.parse('2026-12-27T11:00:00Z');
const ev = (/** @type {string} */ title, /** @type {any} */ o = {}) => ({ kind: 'release', level: 'ok', repo: '', label: 'x', title, text: '', url: '', ...o });
const settle = () => new Promise((r) => setTimeout(r, 5));

/**
 * A notifier with a clock of its own and an "internet" that answers what the test says.
 * @param {{ db?: any, cfg?: any, mailer?: any, at?: number }} [o]
 */
function setup({ db = openDb(':memory:'), cfg = { discord: DISCORD }, mailer, at = NOON } = {}) {
	if (cfg) setSetting(db, 'notify', cfg);
	const t = {
		db, now: at,
		/** @type {(url: string, body: any) => any} */
		answer: () => 200,
		/** @type {{ url: string, body: any, text: string, headers: any }[]} */
		sent: [],
		/** @type {any} */ n: null,
		/** @type {any} */ feed: null
	};
	t.n = createNotifier({
		db, mailer, now: () => t.now, log: () => {},
		collector: { subscribe: (/** @type {any} */ f) => (t.feed = f) },
		fetchImpl: /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ o) => {
			const body = JSON.parse(o.body);
			t.sent.push({ url, body, text: o.body, headers: o.headers });
			const a = await t.answer(url, body);
			if (a instanceof Error) throw a;
			const { status, headers = {} } = typeof a === 'number' ? { status: a } : a;
			return new Response(status === 204 ? null : '{}', { status, headers });
		})
	});
	return t;
}
const all = (/** @type {any} */ t) => t.n.history({ security: true, limit: 10000 });

test('a service that is down for a moment: the message waits and arrives, also after a restart', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-'));
	try {
		const file = join(dir, 'panel.db');
		const a = setup({ db: openDb(file) });
		a.answer = () => 503;
		a.n.push([ev('Nowa wersja')]);
		await settle();
		let [m] = all(a);
		assert.equal(m.status, 'wait');
		assert.equal(m.attempts, 1);
		assert.match(m.error, /503/);
		assert.equal(m.nextAt, NOON + MIN);
		a.now += 30e3;
		await a.n.flush();
		assert.equal(a.sent.length, 1, 'not before its time');
		a.db.close();

		const b = setup({ db: openDb(file), cfg: null, at: NOON + MIN });
		await b.n.flush();
		assert.equal(b.sent.length, 1);
		[m] = all(b);
		assert.deepEqual([m.status, m.attempts, m.error, m.sentAt], ['sent', 2, null, NOON + MIN]);
		await b.n.flush();
		assert.equal(b.sent.length, 1, 'a delivered message is not sent again');
		b.db.close();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('one channel fails: only that one is tried again', async () => {
	const t = setup({ cfg: { discord: DISCORD, webhook: HOOK, webhookSecret: 's' } });
	t.answer = (url) => (url.startsWith(HOOK) ? new Error('fetch failed https://hook.example.com/tajne') : 200);
	t.n.push([ev('a')]);
	await settle();
	assert.deepEqual(Object.keys(t.n.lastError()), ['webhook']);
	assert.doesNotMatch(JSON.stringify(all(t)), /tajne/, 'the address is a secret');
	t.answer = () => 200;
	t.now += MIN;
	await t.n.flush();
	assert.equal(t.sent.filter((s) => s.url.startsWith(DISCORD)).length, 1);
	const hooks = t.sent.filter((s) => s.url.startsWith(HOOK));
	assert.equal(hooks.length, 2);
	assert.equal(hooks[0].headers['X-LisekMovie-Delivery'], hooks[1].headers['X-LisekMovie-Delivery'], 'the other side can tell it is the same message');
	assert.ok(hooks[1].headers['X-LisekMovie-Signature']);
	assert.equal(hooks[1].body.events[0].at, new Date(NOON).toISOString());
	assert.deepEqual(t.n.lastError(), {});
});

test('"please wait" from the service is respected, by new messages too', async () => {
	const t = setup();
	t.answer = () => ({ status: 429, headers: { 'retry-after': '120' } });
	t.n.push([ev('a')]);
	await settle();
	assert.equal(all(t)[0].nextAt, NOON + 120e3);
	t.answer = () => 200;
	t.now += MIN;
	t.n.push([ev('b')]);
	await settle();
	assert.equal(t.sent.length, 1);
	t.now += MIN;
	await t.n.flush();
	assert.equal(t.sent.length, 2, 'both in one message');
	assert.ok(all(t).every((/** @type {any} */ m) => m.status === 'sent'));
});

test('a deleted webhook: failed at once with the reason, and it can be sent by hand after the address is right', async () => {
	const t = setup();
	t.answer = () => 404;
	t.n.push([ev('a')]);
	t.n.push([ev('b')]);
	await settle();
	assert.ok(all(t).every((/** @type {any} */ m) => m.status === 'failed' && /zły adres/.test(m.error) && m.nextAt == null));
	const tries = t.sent.length;
	t.now += 5 * HOUR;
	await t.n.flush();
	assert.equal(t.sent.length, tries, 'not tried again by itself');
	assert.match(ownAlerts(/** @type {any} */ ({ tokens: { alerts: () => [] }, backups: { error: () => null }, notifier: t.n }))[0].title, /nie dochodzą: Discord/);
	const still = await t.n.retry(all(t)[0].id, { security: true });
	assert.equal(still.sent, 0);
	assert.match(String(still.error), /zły adres/);
	t.answer = () => 200;
	assert.deepEqual(await t.n.retry('all', { security: true }), { sent: 2, left: 0, error: null });
	assert.deepEqual(t.n.trouble(), []);
	assert.match(String((await t.n.retry(all(t)[0].id, { security: true })).error), /już doszła/);
	assert.equal(t.sent.length, tries + 2);
});

test('a long outage: tries get rarer and stop after a day', async () => {
	const t = setup();
	t.answer = () => new Error('fetch failed');
	t.n.push([ev('a')]);
	await settle();
	for (let i = 0; i < 26 * 60; i++) {
		t.now += MIN;
		await t.n.flush();
	}
	const [m] = all(t);
	assert.equal(m.status, 'failed');
	assert.match(m.error, /przez dobę/);
	assert.ok(m.attempts > 20 && m.attempts < 50, String(m.attempts));
	assert.deepEqual([0, 2 * MIN, 30 * MIN, 2 * HOUR, 9 * HOUR].map(retryDelay), [MIN, 5 * MIN, 15 * MIN, 30 * MIN, HOUR]);
});

test('after an outage everything arrives, in order, nothing left out, with the time it happened', async () => {
	const t = setup();
	t.answer = () => new Error('fetch failed');
	for (let i = 0; i < 25; i++) {
		t.n.push([ev(`Zdarzenie numer ${i}.`, { text: 'x'.repeat(400) })]);
		await settle();
		t.now += MIN;
	}
	t.sent.length = 0;
	t.answer = () => 200;
	t.n.push([ev('Ostatnie.')]);
	await settle();
	const got = t.sent.map((s) => s.text).join('\n');
	const order = Array.from({ length: 25 }, (_, i) => got.indexOf(`Zdarzenie numer ${i}\\\\.`) >= 0 ? got.indexOf(`Zdarzenie numer ${i}\\\\.`) : got.indexOf(`Zdarzenie numer ${i}.`));
	assert.ok(order.every((x, i) => x >= 0 && (!i || x > order[i - 1])), order.join());
	assert.doesNotMatch(got, /i jeszcze/, 'no message is hidden behind a number');
	assert.match(got, /27 grudnia/);
	assert.ok(all(t).every((/** @type {any} */ m) => m.status === 'sent'));
});

test('one event the other side cannot take does not stop the others', async () => {
	const t = setup({ cfg: { webhook: HOOK } });
	t.answer = () => 503;
	for (const x of ['a', 'zły', 'b']) t.n.push([ev(x)]);
	await settle();
	t.answer = (_u, b) => (b.events.some((/** @type {any} */ e) => e.title === 'zły') ? 422 : 200);
	t.now += MIN;
	await t.n.flush();
	assert.deepEqual(all(t).map((/** @type {any} */ m) => [m.title, m.status]), [['b', 'sent'], ['zły', 'failed'], ['a', 'sent']]);
});

test('the panel is closed while it sends: the message is not lost', async () => {
	const db = openDb(':memory:');
	const a = setup({ db });
	a.answer = () => new Promise(() => {});
	a.n.push([ev('a')]);
	await settle();
	assert.equal(all(a)[0].status, 'sending');
	const b = setup({ db });
	await b.n.flush();
	assert.equal(b.sent.length, 1);
	assert.equal(all(b)[0].status, 'sent');
});

test('two flushes at once send a message once', async () => {
	const t = setup();
	t.answer = async () => (await settle(), 200);
	t.n.push([ev('a')]);
	await Promise.all([t.n.flush(), t.n.flush(), t.n.flush()]);
	assert.equal(t.sent.length, 1);
});

test('quiet hours: the rest goes out by itself in the morning, and by hand at once', async () => {
	const quiet = { on: true, from: 22, to: 8 };
	const t = setup({ cfg: { discord: DISCORD, quiet }, at: Date.parse('2026-12-27T22:30:00Z') });
	t.n.push([ev('a'), ev('b')]);
	await settle();
	assert.equal(t.sent.length, 0);
	assert.ok(all(t).every((/** @type {any} */ m) => m.afterQuiet && m.attempts === 0));
	await t.n.retry(all(t)[1].id, { security: true });
	assert.equal(t.sent.length, 1);
	t.now = Date.parse('2026-12-28T07:00:00Z');
	await t.n.flush();
	assert.equal(t.sent.length, 2);
});

test('a panel up to 1.3.0 left messages for the morning: they are still sent', async () => {
	const db = openDb(':memory:');
	setSetting(db, 'notify', { discord: DISCORD, webhook: HOOK });
	setSetting(db, 'notify_queue', [ev('stara')]);
	const t = setup({ db, cfg: null });
	await t.n.flush();
	assert.equal(t.sent.length, 2);
	assert.equal(getSetting(db, 'notify_queue', null), null);
	setup({ db, cfg: null });
	assert.equal(all(t).length, 2, 'taken over once');
});

const snap = (/** @type {string} */ conclusion, /** @type {number} */ id) => {
	const x = { id, name: 'CI', status: 'completed', conclusion, created: new Date(NOON).toISOString(), sha: 'abc', title: 't', url: 'https://github.com/a/b', attempt: 1 };
	return { repos: [{ full_name: 'o/r', label: 'A', workflows: [{ name: 'CI', counted: true, latest: x, result: x }], releases: [] }] };
};

test('an event is saved together with "already announced", and announced once', async () => {
	const t = setup();
	t.n.start();
	await t.feed(snap('success', 1));
	await t.feed(snap('failure', 2));
	await t.feed(snap('failure', 2));
	await settle();
	assert.equal(all(t).filter((/** @type {any} */ m) => m.kind === 'ci_failed').length, 1);
	// The same news again, as after a crash between the two writes of older panels.
	setSetting(t.db, 'notify_seen', { seeded: true, wf: { 'o/r|CI': { id: 1, state: 'ok' } }, releases: {} });
	await t.feed(snap('failure', 2));
	await settle();
	assert.equal(t.sent.length, 1);
});

test('red, then skipped, then green: "works again" is still said', async () => {
	const t = setup();
	t.n.start();
	for (const [i, c] of ['success', 'failure', 'skipped', 'success'].entries()) await t.feed(snap(c, i + 1));
	await settle();
	assert.deepEqual(all(t).map((/** @type {any} */ m) => m.kind), ['ci_fixed', 'ci_failed']);
});

test('the weekly report survives a service that is down, and is not doubled', async () => {
	const t = setup({ at: Date.parse('2026-12-27T17:05:00Z') });
	t.answer = () => 503;
	const w = createWeekly({ db: t.db, now: () => t.now, notify: (e) => t.n.push(e), build: async () => /** @type {any} */ (ev('Raport', { kind: 'weekly' })) });
	await w.check();
	await settle();
	setSetting(t.db, 'weekly_sent', '2026-12-20');
	await w.check();
	assert.equal(all(t).length, 1);
	t.answer = () => 200;
	t.now += MIN;
	await t.n.flush();
	assert.equal(all(t)[0].status, 'sent');
});

test('the history keeps its size, and waiting messages give way only when there are far too many', async () => {
	const t = setup();
	for (let i = 0; i < KEEP_ROWS + 60; i++) t.n.push([ev(`n${i}`)]);
	await t.n.flush();
	t.n.push([ev('x')]);
	await t.n.flush();
	t.n.push([]);
	assert.equal(all(t).length, KEEP_ROWS);
	t.now += 31 * 24 * HOUR;
	t.n.push([]);
	assert.equal(all(t).length, 0);
	t.answer = () => new Error('fetch failed');
	t.n.push([ev('ważne', { kind: 'host_down', level: 'bad' })]);
	t.n.push(Array.from({ length: MAX_WAITING + 5 }, (_, i) => ev(`w${i}`)));
	await settle();
	const list = all(t);
	assert.equal(list.filter((/** @type {any} */ m) => m.status === 'wait').length, MAX_WAITING);
	assert.equal(list.find((/** @type {any} */ m) => m.title === 'ważne').status, 'wait');
});

test('a removed channel, a missing mailbox and a refused e-mail say so', async () => {
	const t = setup({ cfg: { discord: DISCORD, email: 'a@example.com' } });
	t.answer = () => 503;
	t.n.push([ev('a')]);
	await settle();
	setSetting(t.db, 'notify', { email: 'a@example.com' });
	await t.n.flush();
	const by = Object.fromEntries(all(t).map((/** @type {any} */ m) => [m.channel, m]));
	assert.match(by.discord.error, /usunięto z ustawień/);
	assert.match(by.email.error, /SMTP_URL/);
	for (const [err, status, re] of /** @type {[any, string, RegExp][]} */ ([[{ responseCode: 550 }, 'failed', /550/], [{ code: 'EAUTH', responseCode: 535 }, 'failed', /login/], [{ code: 'ECONNECTION' }, 'wait', /połączenia/], [{ responseCode: 421 }, 'wait', /później/]])) {
		const m = setup({ cfg: { email: 'a@example.com' }, mailer: () => Promise.reject(Object.assign(new Error('user@secret'), err)) });
		m.n.push([ev('a')]);
		await settle();
		assert.equal(all(m)[0].status, status);
		assert.match(all(m)[0].error, re);
		assert.doesNotMatch(all(m)[0].error, /secret/);
	}
});

test('account messages are only for administrators', async () => {
	const t = setup();
	t.answer = () => 404;
	t.n.push([ev('Nowe logowanie', { kind: 'security', level: 'warn' })]);
	await settle();
	assert.equal(t.n.history({ security: false }).length, 0);
	const [m] = all(t);
	assert.equal((await t.n.retry(m.id, { security: false })).sent, 0);
	assert.equal(t.sent.length, 1);
});

test('the database cannot be written: an alarm still goes out', async () => {
	const t = setup();
	t.db.exec("CREATE TRIGGER full BEFORE INSERT ON deliveries BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END");
	t.n.push([ev('Dysk pełny', { kind: 'host_warn', level: 'bad' }), ev('b')]);
	await settle();
	assert.equal(t.sent.length, 1);
	assert.match(t.sent[0].text, /Dysk pełny/);
});

test('a copy of the panel does not send old messages when it is brought back', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-'));
	try {
		const t = setup({ db: openDb(join(dir, 'panel.db')) });
		t.db.prepare("INSERT INTO users (name, pw_hash, totp_secret, created_at, role) VALUES ('a', 'x', '', 0, 'admin')").run();
		t.answer = () => 503;
		t.n.push([ev('a')]);
		await settle();
		const copy = createBackups({ db: t.db, dataDir: dir, hostKey: '' }).make('manual');
		const db = openDb(/** @type {any} */ (copy).file);
		assert.equal(/** @type {any} */ (db.prepare('SELECT status FROM deliveries').get()).status, 'failed');
		db.close();
		assert.equal(all(t)[0].status, 'wait', 'the running panel goes on');
		t.db.close();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
