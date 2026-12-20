import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/lib/server/db.js';
import { trustDevice, trustedUser, trustedOf, forgetTrusted } from '../src/lib/server/trusted.js';
import { issueReauthToken, deviceLabel } from '../src/lib/server/passkeys.js';
import { checkReauth } from '../src/lib/server/reauth.js';
import { checkTotp, verifyPassword } from '../src/lib/server/auth.js';

function db1() {
	const db = openDb(':memory:');
	db.prepare("INSERT INTO users (id, name, pw_hash, totp_secret, totp_last, created_at, role) VALUES (1, 'a', 'x', 'JBSWY3DPEHPK3PXP', 0, 0, 'admin'), (2, 'b', '', '', 0, 0, 'viewer')").run();
	return db;
}

test('remembered computer: token works for its user only, until forgotten', () => {
	const db = db1();
	const t = trustDevice(db, 1, 'Windows, Edge');
	assert.equal(trustedUser(db, t.token)?.userId, 1);
	assert.equal(trustedUser(db, 'wrong'), null);
	assert.equal(trustedOf(db, 1).length, 1);
	assert.equal(forgetTrusted(db, 1), 1);
	assert.equal(trustedUser(db, t.token), null);
});

test('passkey confirmation token: once, for the same person', () => {
	const db = db1();
	const tok = issueReauthToken(2);
	assert.match(tok, /^pk:/);
	assert.equal(checkReauth(db, { id: 1, name: 'a' }, tok), 'Potwierdzenie kluczem dostępu wygasło. Spróbuj jeszcze raz.', 'not for another person');
	const tok2 = issueReauthToken(2);
	assert.equal(checkReauth(db, { id: 2, name: 'b' }, tok2), null);
	assert.notEqual(checkReauth(db, { id: 2, name: 'b' }, tok2), null, 'used once');
	assert.match(String(checkReauth(db, { id: 2, name: 'b' }, '123456')), /nie ma kodu 2FA/);
});

test('passkey-only account: no password and no 2FA code can sign in', async () => {
	assert.equal(await verifyPassword('', ''), false);
	assert.equal(checkTotp('', 'b', '123456'), null);
});

test('device label from the browser', () => {
	assert.equal(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0'), 'Windows, Edge');
	assert.equal(deviceLabel(''), 'Klucz dostępu');
});
