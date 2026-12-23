import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/lib/server/db.js';
import { createSession, userForSession, sha256 } from '../src/lib/server/auth.js';
import { DEVICE_COOKIE, accountBlock, endSessions, idleMinutes, sessionsOf, setIdle, signIn } from '../src/lib/server/sessions.js';
import { createDelayed } from '../src/lib/server/delayed.js';
import { dayWord, securityChecks } from '../src/lib/server/settings-home.js';
import { CAN } from '../src/lib/roles.js';
import { SETTINGS_FIND, SETTINGS_TABS, settingsTab } from '../src/lib/settings-map.js';

const people = () => {
	const db = openDb(':memory:');
	for (const n of ['a', 'b']) db.prepare("INSERT INTO users (name, pw_hash, totp_secret, created_at, role) VALUES (?,'h','s',0,'admin')").run(n);
	return db;
};
/** A browser: remembers its cookies. */
const browser = () => {
	const jar = /** @type {Record<string, string>} */ ({});
	return { jar, get: (/** @type {string} */ k) => jar[k], set: (/** @type {string} */ k, /** @type {string} */ v) => void (jar[k] = v) };
};

test('a new device is announced once, the first one and a known one are not', () => {
	const db = people();
	/** @type {any[]} */
	const said = [];
	const a = { db, notifier: { push: (/** @type {any[]} */ ev) => said.push(...ev) } };
	const go = (/** @type {any} */ cookies, ip = '192.168.1.20') => signIn(a, { id: 1, name: 'a' }, { cookies, url: new URL('http://localhost'), request: new Request('http://localhost', { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130' } }), ip });
	const laptop = browser(), phone = browser();
	go(laptop);
	go(laptop);
	assert.equal(said.length, 0);
	go(phone, '8.8.8.8');
	assert.equal(said.length, 1);
	assert.match(said[0].text, /internet/);
	assert.doesNotMatch(said[0].text, /8\.8\.8\.8/, 'no address in the message');
	go(phone);
	assert.equal(said.length, 1);
	assert.ok(laptop.jar[DEVICE_COOKIE] !== phone.jar[DEVICE_COOKIE]);
	assert.ok(!JSON.stringify(db.prepare('SELECT * FROM settings').all()).includes(phone.jar[DEVICE_COOKIE]), 'only a hash is kept');
});

test('the list of sign-ins, signing out one or all others, never somebody else', () => {
	const db = people();
	const here = createSession(db, 1, { label: 'Windows, Chrome', ip: '127.0.0.1' }), phone = createSession(db, 1, { label: 'Android' }), other = createSession(db, 2);
	const sid = sha256(here.token);
	const list = sessionsOf(db, 1, sid);
	assert.deepEqual(list.map((s) => [s.label, s.here]), [['Windows, Chrome', true], ['Android', false]]);
	assert.equal(list[0].place, 'ten komputer');
	const theirs = sessionsOf(db, 2, null)[0].id;
	assert.equal(endSessions(db, 1, theirs, sid), 0, 'not another person’s');
	assert.equal(endSessions(db, 1, list[1].id, sid), 1);
	assert.equal(userForSession(db, phone.token), null);
	createSession(db, 1);
	assert.equal(endSessions(db, 1, 'others', sid), 1);
	assert.ok(userForSession(db, here.token) && userForSession(db, other.token));
});

test('signed out after a while without use; a page that refreshes itself does not count as use', () => {
	const db = people();
	const s = createSession(db, 1);
	const back = (/** @type {number} */ min) => db.prepare('UPDATE sessions SET seen_at = ?').run(Date.now() - min * 60000);
	const seen = () => /** @type {any} */ (db.prepare('SELECT seen_at FROM sessions').get()).seen_at;
	back(14);
	setIdle(db, 1, 15);
	assert.equal(idleMinutes(db, 1), 15);
	const before = seen();
	assert.ok(userForSession(db, s.token));
	assert.equal(seen(), before);
	assert.ok(userForSession(db, s.token, { active: true, ip: '10.0.0.5' }));
	assert.ok(seen() > before);
	back(16);
	assert.equal(userForSession(db, s.token, { active: true }), null);
	assert.equal(/** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).n, 0);
	setIdle(db, 1, 0);
	const long = createSession(db, 1);
	back(3 * 24 * 60);
	assert.ok(userForSession(db, long.token), 'without the setting only the 7-day limit works');
});

test('a switched-off account gets nowhere', () => {
	const db = people();
	const s = createSession(db, 1);
	db.prepare('UPDATE users SET disabled_at = 1 WHERE id = 1').run();
	assert.equal(userForSession(db, s.token), null);
	assert.match(accountBlock(db, 1) ?? '', /wyłączone/);
	assert.equal(accountBlock(db, 2), null);
});

test('a dangerous action waits, can be called off, and only one waits at a time', async () => {
	/** @type {string[]} */
	const log = [];
	const d = createDelayed({ wait: 40, audit: (who, what, on, how) => log.push(`${who} ${what} ${how}`) });
	let ran = 0;
	const run = async () => ({ ok: true, text: `ran ${++ran}` });
	const first = Number(d.plan({ label: 'Wyłącz', target: 'm', who: 'a' }, run));
	assert.equal(d.plan({ label: 'Przywróć', target: 'm', who: 'b' }, run), null);
	assert.equal(d.cancel(first + 1, 'b'), false);
	assert.equal(d.cancel(first, 'b'), true);
	await new Promise((r) => setTimeout(r, 60));
	assert.equal(ran, 0);
	assert.match(log.at(-1) ?? '', /^b Wyłącz anulowane/);
	const second = Number(d.plan({ label: 'Wyłącz', target: 'm', who: 'a' }, run));
	d.plan({ label: 'x', target: 'm', who: 'a' }, run);
	await new Promise((r) => setTimeout(r, 60));
	assert.deepEqual([ran, d.get(), d.last()], [1, null, { id: second, ok: true, text: 'ran 1' }]);
	assert.equal(d.cancel(second, 'a'), false);
	d.plan({ label: 'Wyłącz', target: 'm', who: 'a' }, run);
	d.cancelAll('zablokowano akcje');
	await new Promise((r) => setTimeout(r, 60));
	assert.equal(ran, 1);
});

test('the security checklist says what is wrong and leads to where it is fixed', () => {
	const now = new Date(2026, 11, 23, 12).getTime();
	const good = { admin: true, hasPassword: true, hasTotp: true, keys: [{ name: 'Laptop' }, { name: 'Telefon' }], codes: 9, token: true, tokenAlerts: [], reach: /** @type {any} */ ({ level: 'here', why: '' }), copy: now - 3600e3, copyError: null, update: { behind: 0, checkedAt: 1, version: '1' }, now };
	assert.deepEqual(securityChecks(good).map((c) => c.level), Array(7).fill('ok'));
	const bad = securityChecks({ ...good, keys: [], codes: 0, token: false, reach: { level: 'public', why: 'x' }, copy: null, update: { behind: 2, checkedAt: 1, version: '1' } }).filter((c) => c.level !== 'ok');
	assert.equal(bad.length, 6);
	assert.ok(bad.every((c) => c.href && c.button));
	assert.equal(securityChecks({ ...good, admin: false }).length, 3, 'others see only their own account');
	assert.equal(securityChecks({ ...good, hasPassword: false }).length, 6, 'no recovery codes without a password');
	assert.deepEqual([now, now - 864e5, now - 3 * 864e5].map((t) => dayWord(t, now)), ['dziś', 'wczoraj', '3 dni temu']);
});

test('the table of roles and the addresses of settings', () => {
	const need = Object.fromEntries(CAN.map((c) => [c.label, c.need]));
	assert.equal(need['Ponowne uruchomienie serwera'], 'operator');
	assert.equal(need['Wyłączenie maszyny'], 'admin');
	assert.equal(need['Oglądanie stron i wykresów'], 'viewer');
	assert.deepEqual(['konto', 'aktualizacja', 'dziennik', 'nic', null].map(settingsTab), ['konto', 'kopie', 'zaawansowane', null, null]);
	for (const [, href] of SETTINGS_FIND) {
		const id = /zakladka=(\w+)/.exec(href)?.[1];
		if (id) assert.ok(SETTINGS_TABS.some(([t]) => t === id), href);
	}
});
