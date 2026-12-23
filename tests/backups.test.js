// Copies of the panel: daily ones, bringing one back, and the file that moves the panel to another computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { BackupError, applyPending, createBackups, envQuote, keepOthersOut, listCopies, onlyMine, seal, unseal } from '../src/lib/server/backups.js';
import { openDb, getSetting, setSetting } from '../src/lib/server/db.js';

const PW = 'rower-kakao-lampa-91';

/** @param {(o: { dir: string, data: string, db: DatabaseSync, make: (o?: any) => ReturnType<typeof createBackups> }) => any} body */
async function withPanel(body) {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-bak-'));
	const data = join(dir, 'data');
	const db = openDb(join(data, 'panel.db'));
	db.prepare("INSERT INTO users (id, name, pw_hash, totp_secret, created_at, role) VALUES (1, 'ola', 'h', 's', 1, 'admin')").run();
	db.exec("INSERT INTO sessions (id, user_id, expires_at) VALUES ('s', 1, 9e15); INSERT INTO trusted_devices (user_id, hash, label, created_at, expires_at) VALUES (1, 'x', 'pc', 1, 9e15); INSERT INTO cache VALUES ('u', 'e', 'body', 1); INSERT INTO invites (code_hash, role, created_by, created_at, expires_at) VALUES ('c', 'admin', 'ola', 1, 9e15);");
	try {
		await body({ dir, data, db, make: (o = {}) => createBackups({ db, dataDir: data, env: {}, envFile: join(dir, '.env'), log() {}, ...o }) });
	} finally {
		try { db.close(); } catch {}
		rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
	}
}
const count = (/** @type {DatabaseSync} */ db, /** @type {string} */ t) => /** @type {any} */ (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).n;

test('one automatic copy a day, the newest 14 stay, and nothing in it lets anyone in', () => withPanel(({ data, db, make }) => {
	let now = Date.UTC(2026, 11, 1, 12);
	const b = make({ now: () => now });
	for (let i = 0; i < 20; i++) {
		b.daily();
		now += 3600e3;
		b.daily();
		now += 23 * 3600e3;
	}
	const list = b.list();
	assert.equal(list.length, 14);
	assert.equal(new Date(list[0].at).toISOString().slice(0, 10), '2026-12-20', 'newest first');
	b.make('manual');
	assert.equal(b.list().filter((c) => c.kind === 'auto').length, 14, 'one by hand does not push out a daily one');
	const c = new DatabaseSync(listCopies(data)[0].file, { readOnly: true });
	assert.equal(count(c, 'users'), 1);
	for (const t of ['sessions', 'trusted_devices', 'invites', 'cache']) assert.equal(count(c, t), 0, t);
	c.close();
	assert.equal(count(db, 'sessions'), 1, 'the running panel is untouched');
	if (process.platform !== 'win32') assert.equal(statSync(listCopies(data)[0].file).mode & 0o77, 0, 'only the owner may read a copy');
}));

test('an empty panel makes no copies', () => withPanel(({ db, make }) => {
	db.exec('DELETE FROM users');
	const b = make();
	b.daily();
	assert.equal(b.list().length, 0);
}));

test('bringing a copy back: the old data returns after the restart, the present state is kept too', () => withPanel(({ data, db, make }) => {
	let now = Date.UTC(2026, 11, 1, 12);
	const b = make({ now: () => now });
	setSetting(db, 'x', 'old');
	const c = /** @type {any} */ (b.make('manual'));
	setSetting(db, 'x', 'new');
	now += 60e3;
	assert.equal(b.restore(c.name, 'ola'), 'manual');
	assert.equal(getSetting(db, 'x', null), 'new', 'nothing changes while the panel runs');
	assert.equal(b.list()[0].kind, 'safety');
	db.close();
	assert.equal(applyPending(data), true);
	assert.equal(applyPending(data), false, 'only once');
	const after = openDb(join(data, 'panel.db'));
	assert.equal(getSetting(after, 'x', null), 'old');
	assert.equal(count(after, 'sessions'), 0, 'everyone signs in again');
	assert.match(/** @type {any} */ (after.prepare('SELECT action, target FROM audit ORDER BY id DESC').get()).target, /manual/);
	after.close();
	const safety = new DatabaseSync(listCopies(data)[0].file, { readOnly: true });
	assert.equal(getSetting(safety, 'x', null), 'new');
	safety.close();
}));

test('a restore cut off before it was ready is thrown away', () => withPanel(({ data, db }) => {
	mkdirSync(join(data, 'restore'));
	writeFileSync(join(data, 'restore', 'panel.db'), 'half');
	db.close();
	assert.equal(applyPending(data), false);
	assert.ok(!existsSync(join(data, 'restore')));
	const same = openDb(join(data, 'panel.db'));
	assert.equal(count(same, 'users'), 1);
	same.close();
}));

test('a damaged copy, one without an administrator and a made-up name are refused; nothing is left prepared', () => withPanel(({ data, db, make }) => {
	const b = make();
	mkdirSync(join(data, 'backups'), { recursive: true });
	writeFileSync(join(data, 'backups', 'panel-2026-12-01-10-00-00-manual.db'), 'not a database, only some text that is long enough');
	assert.throws(() => b.restore('panel-2026-12-01-10-00-00-manual.db', 'ola'), /uszkodzona/);
	assert.throws(() => b.restore('../panel.db', 'ola'), /Nie ma już takiej kopii/);
	db.exec("UPDATE users SET role = 'viewer'");
	const c = /** @type {any} */ (b.make('manual'));
	assert.throws(() => b.restore(c.name, 'ola'), /administratora/);
	assert.ok(!existsSync(join(data, 'restore')));
}));

test('the file for another computer: needs its password, notices any change', () => {
	const f = seal({ format: 1, a: 'ż' }, PW);
	assert.deepEqual(unseal(f, PW), { format: 1, a: 'ż' });
	assert.throws(() => unseal(f, PW + 'x'), BackupError);
	const bad = Buffer.from(f);
	bad[bad.length - 1] ^= 1;
	assert.throws(() => unseal(bad, PW), /uszkodzony/);
	assert.throws(() => unseal(Buffer.from('hello'), PW), /To nie jest plik/);
	assert.ok(!f.includes('format'));
});

test('moving the panel: accounts, settings and machine keys arrive, only known names reach .env', () => withPanel(async ({ data, db, make }) => {
	setSetting(db, 'x', 'from the old computer');
	writeFileSync(join(data, 'host_key'), 'PRIVATE');
	const old = make({ env: { GITHUB_TOKEN: 'tok', SMTP_URL: "smtps://a:b#c'd@mail", PANEL_STATUS_TITLE: 'Mój serwer', PORT: '3999', NODE_OPTIONS: '--evil' } });
	const file = old.exportFile(PW);
	assert.ok(!readdirSync(join(data, 'backups')).some((f) => f.endsWith('.tmp')));
	const inside = unseal(file, PW);
	assert.deepEqual(Object.keys(inside.settings).sort(), ['GITHUB_TOKEN', 'PANEL_STATUS_TITLE', 'SMTP_URL']);

	const dir2 = mkdtempSync(join(tmpdir(), 'lmp-bak2-'));
	const data2 = join(dir2, 'data');
	const db2 = openDb(join(data2, 'panel.db'));
	try {
		writeFileSync(join(dir2, '.env'), '# note\nGITHUB_TOKEN=\nPORT=3000\n');
		writeFileSync(join(data2, 'host_key'), 'WAS HERE');
		const fresh = createBackups({ db: db2, dataDir: data2, env: {}, envFile: join(dir2, '.env'), log() {} });
		assert.throws(() => fresh.importFile(file, 'wrong-password-1', 'x'), /Hasło do pliku/);
		inside.settings.NODE_OPTIONS = '--require=/tmp/evil.js';
		inside.files['../evil'] = 'eA==';
		const r = fresh.importFile(seal(inside, PW), PW, 'pierwsze uruchomienie');
		assert.deepEqual(r, { how: 'manual', byHand: [] });
		db2.close();
		assert.ok(applyPending(data2));
		const env = readFileSync(join(dir2, '.env'), 'utf8');
		assert.match(env, /^# note\n/);
		assert.deepEqual({ ...parseEnv(env) }, { GITHUB_TOKEN: 'tok', PORT: '3000', SMTP_URL: "smtps://a:b#c'd@mail", PANEL_STATUS_TITLE: 'Mój serwer' });
		assert.equal(readFileSync(join(data2, 'host_key'), 'utf8'), 'PRIVATE');
		assert.equal(readFileSync(join(data2, 'host_key.old'), 'utf8'), 'WAS HERE');
		assert.ok(!existsSync(join(dir2, 'evil')));
		const moved = openDb(join(data2, 'panel.db'));
		assert.equal(getSetting(moved, 'x', null), 'from the old computer');
		assert.equal(count(moved, 'users'), 1);
		moved.close();
	} finally {
		try { db2.close(); } catch {}
		rmSync(dir2, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
	}
}));

test('values for .env survive reading them back', () => {
	for (const v of ['abc', 'a b', 'a#b', "it's", '`x` "y"', 'C:\\new folder', 'Lisek <a@b.c>']) {
		const q = envQuote(v);
		assert.equal(parseEnv(`A=${q}\nB=1`).A, v, v);
	}
	assert.equal(envQuote('a\nB=1'), null);
	assert.equal(envQuote('\'`"'), null);
});

test('a key stays readable for its owner after locking it', () => {
	const f = join(mkdtempSync(join(tmpdir(), 'lmp-key-')), 'k');
	writeFileSync(f, 'k');
	onlyMine(f);
	assert.equal(readFileSync(f, 'utf8'), 'k');
	rmSync(f);
});

test('other accounts of the computer cannot get at the data folder, the panel still can', { skip: process.platform !== 'win32' }, () => {
	const disk = mkdtempSync(join(tmpdir(), 'lmp-rights-'));
	const dir = join(disk, 'data');
	mkdirSync(dir);
	const rights = (/** @type {string} */ f) => execFileSync('icacls', [f], { encoding: 'latin1' });
	const old = join(dir, 'panel.db');
	writeFileSync(old, 'old');
	// *S-1-5-11 is "Authenticated Users", what a folder on a second disk usually lets in.
	execFileSync('icacls', [disk, '/grant', '*S-1-5-11:(OI)(CI)M'], { stdio: 'ignore' });
	const open = rights(old).split('\n').length;
	assert.equal(keepOthersOut(dir), true);
	assert.equal(keepOthersOut(dir), true, 'the next start does it again');
	writeFileSync(join(dir, 'new.db'), 'new');
	mkdirSync(join(dir, 'backups'));
	writeFileSync(join(dir, 'backups', 'copy.db'), 'copy');
	for (const f of [dir, old, join(dir, 'new.db'), join(dir, 'backups', 'copy.db')]) assert.equal((rights(f).match(/:\((?:OI|I|F)\)/g) ?? []).length, 3, rights(f));
	assert.ok(rights(old).split('\n').length < open, rights(old));
	assert.equal(readFileSync(old, 'utf8'), 'old');
	writeFileSync(old, 'changed');
	const env = join(dir, '.env');
	writeFileSync(env, 'A=1');
	assert.equal(keepOthersOut(env), true);
	assert.equal(readFileSync(env, 'utf8'), 'A=1');
	assert.equal(keepOthersOut(join(dir, 'nothing')), false);
	rmSync(disk, { recursive: true });
});
