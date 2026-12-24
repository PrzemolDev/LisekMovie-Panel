import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as OTPAuth from 'otpauth';
import { openDb } from '../src/lib/server/db.js';
import * as auth from '../src/lib/server/auth.js';

test('argon2id hash and verify', async () => {
	const h = await auth.hashPassword('rower-kakao-lampa-91');
	assert.match(h, /^\$argon2id\$/);
	assert.ok(await auth.verifyPassword('rower-kakao-lampa-91', h));
	assert.ok(!(await auth.verifyPassword('zle-haslo-123456', h)));
	assert.ok(!(await auth.verifyPassword('x', 'not-a-hash')));
});

test('password rules', () => {
	assert.ok(auth.passwordProblem('krotkie', 'a'));
	assert.ok(auth.passwordProblem('przemol-haslo-123', 'przemol'));
	assert.equal(auth.passwordProblem('rower-kakao-lampa-91', 'przemol'), null);
});

test('TOTP accepts current code once', () => {
	const secret = auth.newTotpSecret();
	const code = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) }).generate();
	const step = auth.checkTotp(secret, 'a', code, 0);
	assert.ok(step);
	assert.equal(auth.checkTotp(secret, 'a', code, step), null, 'replay is refused');
	assert.equal(auth.checkTotp(secret, 'a', '000000x', 0), null);
});

test('recovery codes are unique and normalised', () => {
	const codes = auth.newRecoveryCodes();
	assert.equal(new Set(codes).size, 10);
	assert.match(codes[0], /^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/);
	assert.equal(auth.hashRecovery(codes[0].toUpperCase().replace(/-/g, ' ')), auth.hashRecovery(codes[0]));
});

test('sessions store only a hash and expire', () => {
	const db = openDb(':memory:');
	db.prepare("INSERT INTO users (name, pw_hash, totp_secret, created_at) VALUES ('a','h','s',0)").run();
	const s = auth.createSession(db, 1);
	assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE id = ?').get(s.token).n, 0, 'raw token is not stored');
	assert.equal(auth.userForSession(db, s.token).name, 'a');
	auth.deleteSession(db, s.token);
	assert.equal(auth.userForSession(db, s.token), null);
	db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, 1, 1)').run('x');
	assert.equal(auth.userForSession(db, 'x'), null);
});

test('login limiter blocks after 5 failures', () => {
	const l = auth.createLimiter(5, 60000);
	for (let i = 0; i < 5; i++) l.fail(['ip:1']);
	assert.ok(l.blocked(['ip:1']) > 0);
	assert.equal(l.blocked(['ip:2']), 0);
	l.reset(['ip:1']);
	assert.equal(l.blocked(['ip:1']), 0);
});

test('second check: after 5 wrong codes even the right one has to wait', async () => {
	const { checkReauth } = await import('../src/lib/server/reauth.js');
	const db = openDb(':memory:');
	const secret = auth.newTotpSecret();
	db.prepare("INSERT INTO users (id, name, pw_hash, totp_secret, created_at) VALUES (77,'limit','h',?,0)").run(secret);
	const me = { id: 77, name: 'limit' };
	const code = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) }).generate();
	for (let i = 0; i < 5; i++) assert.match(checkReauth(db, me, 'abcdef') ?? '', /Zły albo już użyty/);
	assert.match(checkReauth(db, me, code) ?? '', /Za dużo złych kodów/);
});

test('database: waits for another program that is writing', () => {
	const db = openDb(':memory:');
	assert.equal(/** @type {any} */ (db.prepare('PRAGMA busy_timeout').get()).timeout, 5000);
	db.close();
});
