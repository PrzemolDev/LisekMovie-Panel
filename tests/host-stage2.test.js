import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setupCommand, commandOk, diagnoseUpdate, envArg, pathArg } from '../src/lib/server/host.js';
import { ENV_FIELDS, backupInfo } from '../src/lib/server/machine.js';

const unix = { skip: process.platform === 'win32' };
// The helper ignores a test config when it runs as root, so these run as a normal user only.
const asUser = { skip: process.platform === 'win32' || process.getuid?.() === 0 };

test('allowlist: a second argument only for env-set and power', () => {
	assert.ok(commandOk('db-backups'));
	assert.ok(commandOk('db-restore lisekmovie-db-20261219-143012-1.0.0-panel.sql.gz'));
	assert.ok(commandOk(`env-set LISEK_LOG_LEVEL ${envArg('debug')}`));
	assert.ok(commandOk('power reboot 04:30'));
	assert.ok(!commandOk('power reboot 04:30 now'));
	assert.ok(!commandOk('db-restore a b'));
	assert.ok(!commandOk('apt-upgrade all;reboot'));
	assert.ok(!commandOk(`env-set LISEK_LOG_LEVEL ${envArg('a b')} x`));
	assert.match(envArg('a b/c+d'), /^v[A-Za-z0-9_-]+$/);
	assert.equal(envArg(''), 'v');
});

test('backup names: date, version and kind', () => {
	const b = backupInfo('lisekmovie-db-20261219-143012-1.0.0-beta+ab6ac22-panel.sql.gz');
	assert.equal(b.kind, 'panel');
	assert.equal(b.version, '1.0.0-beta+ab6ac22');
	assert.equal(new Date(/** @type {number} */ (b.at)).getMinutes(), 30);
	assert.equal(backupInfo('lisekmovie-db-20261219-143012-1.0.0.sql.gz').kind, 'update');
	assert.equal(backupInfo('lisekmovie-db-20261219-143012-x-before-restore.sql.gz').kind, 'before-restore');
	assert.equal(backupInfo('other.sql.gz').at, null);
});

test('settings rules: panel and helper agree on what is allowed', () => {
	const f = Object.fromEntries(ENV_FIELDS.map((x) => [x.key, x.re]));
	assert.ok(f.LISEK_BIND_ADDR.test('0.0.0.0:8080'));
	assert.ok(!f.LISEK_BIND_ADDR.test('0.0.0.0:8080 ; reboot'));
	assert.ok(f.LISEK_CORS_ORIGINS.test(''));
	assert.ok(f.LISEK_CORS_ORIGINS.test('https://a.pl,http://b.pl:8080'));
	assert.ok(!f.LISEK_FFMPEG.test('ffmpeg'));
	assert.ok(f.TZ.test('Europe/Warsaw'));
	assert.ok(!('DATABASE_URL' in f) && !('LISEK_SECRET_KEY' in f));
});

test('update diagnosis: rollback and a failed backup', () => {
	assert.equal(diagnoseUpdate('➜ Wracam do poprzedniej wersji (1.0)…\n✔ Poprzednia wersja znowu działa. Żadne Twoje dane nie zostały usunięte.').cause, 'rollback');
	assert.equal(diagnoseUpdate('! Poprzednia wersja też nie wystartowała.').cause, 'rollback-failed');
	assert.equal(diagnoseUpdate('! Kopia bazy danych nie powiodła się (szczegóły w /tmp/x).').cause, 'backup');
});

/** The root helper as a normal user, with a test config (root ignores LISEK_ROOT_CONF). */
function helper(/** @type {string} */ conf, /** @type {string[]} */ args) {
	const r = spawnSync('bash', ['deploy/host-agent/lisek-panel-root.sh', ...args], { env: { ...process.env, LISEK_ROOT_CONF: conf } });
	return JSON.parse(r.stdout.toString().trim().split('\n').pop() || '{}');
}

test('root helper: .env settings change with a backup, refuse secrets and bad values, undo', asUser, () => {
	const T = mkdtempSync(join(tmpdir(), 'lmp-root-'));
	try {
		mkdirSync(join(T, 'data'));
		const env = join(T, 'data/.env');
		writeFileSync(env, 'DATABASE_URL=postgres://u:secret@localhost/db\nLISEK_LOG_LEVEL=info\nLISEK_SECRET_KEY=abc\n', { mode: 0o600 });
		const conf = join(T, 'root.conf');
		writeFileSync(conf, `SERVICE=lisekmovie-server.service\nDATA_DIR=${join(T, 'data')}\nBACKUP_DIR=${join(T, 'backups')}\nUPDATE_LOCK=${join(T, 'lock')}\n`);
		const get = helper(conf, ['env-get']);
		assert.equal(get.values.LISEK_LOG_LEVEL, 'info');
		assert.equal(get.values.TZ, null);
		assert.ok(!JSON.stringify(get).includes('secret') && !JSON.stringify(get).includes('abc'), 'secrets never leave the machine');
		assert.equal(helper(conf, ['env-set', 'DATABASE_URL', envArg('postgres://x')]).message, 'key not allowed');
		assert.equal(helper(conf, ['env-set', 'LISEK_BIND_ADDR', envArg('0.0.0.0:80\nLISEK_SECRET_KEY=x')]).ok, false);
		assert.equal(helper(conf, ['env-set', 'LISEK_LOG_LEVEL', envArg('debug')]).ok, true);
		assert.equal(helper(conf, ['env-set', 'TZ', envArg('Europe/Warsaw')]).ok, true);
		assert.equal(helper(conf, ['env-set', 'LISEK_CORS_ORIGINS', envArg('')]).ok, true);
		const now = readFileSync(env, 'utf8');
		assert.match(now, /^LISEK_LOG_LEVEL=debug$/m);
		assert.match(now, /^TZ=Europe\/Warsaw$/m);
		assert.match(now, /^LISEK_SECRET_KEY=abc$/m);
		assert.equal(readdirSync(join(T, 'backups/env')).length, 3);
		assert.equal(helper(conf, ['env-get']).undo, 3);
		helper(conf, ['env-undo']);
		helper(conf, ['env-undo']);
		assert.equal(helper(conf, ['env-undo']).ok, true);
		assert.equal(readFileSync(env, 'utf8'), 'DATABASE_URL=postgres://u:secret@localhost/db\nLISEK_LOG_LEVEL=info\nLISEK_SECRET_KEY=abc\n');
		assert.equal(helper(conf, ['env-undo']).message, 'nothing to undo');
	} finally {
		rmSync(T, { recursive: true, force: true });
	}
});

test('root helper: power, updates and restore refuse bad arguments', unix, () => {
	const conf = '/nonexistent';
	assert.equal(helper(conf, ['power', 'halt']).ok, false);
	assert.equal(helper(conf, ['power', 'reboot', '25:00']).message, 'bad time');
	assert.equal(helper(conf, ['power', 'reboot', '4:30;id']).ok, false);
	const r = spawnSync('bash', ['deploy/host-agent/lisek-panel-root.sh', 'db-restore', '../../etc/shadow'], { env: { ...process.env, LISEK_ROOT_CONF: conf } });
	assert.match(r.stdout.toString(), /bad backup name/);
	assert.notEqual(r.status, 0);
	const u = spawnSync('bash', ['deploy/host-agent/lisek-panel-root.sh', 'apt-upgrade', 'everything'], { env: { ...process.env, LISEK_ROOT_CONF: conf } });
	assert.match(u.stdout.toString(), /bad option/);
});

test('roles: viewers change nothing, operators only safe things, the rest is for administrators', async () => {
	const { requiredRole, canDo, roleBlock } = await import('../src/lib/roles.js');
	const f = (/** @type {Record<string, string>} */ o) => (/** @type {string} */ n) => (o[n] != null ? [o[n]] : []);
	assert.equal(requiredRole('/logout', 'default'), 'viewer');
	assert.equal(requiredRole('/api/mode', ''), 'viewer');
	assert.equal(requiredRole('/maszyna', 'act', f({ action: 'restart' })), 'operator');
	assert.equal(requiredRole('/maszyna', 'act', f({ action: 'server-stop' })), 'admin');
	assert.equal(requiredRole('/maszyna/serwer', 'backup'), 'operator');
	assert.equal(requiredRole('/maszyna/serwer', 'restore'), 'admin');
	assert.equal(requiredRole('/maszyna/serwer', 'save'), 'admin');
	assert.equal(requiredRole('/maszyna/system', 'upgrade', f({ which: 'security' })), 'operator');
	assert.equal(requiredRole('/maszyna/system', 'upgrade', f({ which: 'all' })), 'admin');
	assert.equal(requiredRole('/maszyna/system', 'power', f({ what: 'reboot' })), 'admin');
	assert.equal(requiredRole('/ustawienia', 'invite'), 'admin');
	assert.equal(requiredRole('/ustawienia', 'password'), 'viewer');
	assert.equal(requiredRole('/maszyna/dysk', 'clean', () => ['cargo-dev:lisek/target', 'journal']), 'admin');
	assert.equal(requiredRole('/nowa-strona', 'cokolwiek'), 'admin', 'anything unknown needs an administrator');
	assert.ok(canDo('admin', 'operator') && !canDo('operator', 'admin') && !canDo('viewer', 'operator'));
	assert.ok(!canDo('nonsense', 'operator'));
	assert.match(String(roleBlock('viewer', 'operator')), /Podgląd.*Operator/);
});

test('version 13: a checksum only for an upload, two paths and a name only for a file put in its place', () => {
	const a = pathArg('/srv/a b'), sum = 'a'.repeat(64);
	assert.ok(commandOk(`fs-put ${a} ${a} 5 ${sum}`));
	assert.ok(commandOk(`fs-put ${a} ${a} 5`));
	for (const bad of [`fs-put ${a} ${a} 5 zz`, `fs-put ${a} ${a} 5 ${sum} x`, `fs-read ${a} 5 5 ${sum}`, `fs-place ${a} ${a}`, `fs-place ${a} ${a} 5`, `fs-place ${a} ${a} ${a} ${a}`, `fs-tree ${a} ${a}`]) assert.equal(commandOk(bad), false, bad);
	for (const ok of [`fs-place ${a} ${a} ${a}`, `fs-same ${a} ${a}`, `fs-tree ${a}`, 'lib-media 1000', 'lib-issues', 'lib-sizes', 'lib-plays', 'db-test lisekmovie-db-20261219-143012-1.0.0-panel.sql.gz']) assert.ok(commandOk(ok), ok);
});

test('the command that renews the agent fits the way the panel is installed', () => {
	assert.equal(setupCommand('', 'C:\\panel'), 'npm run host-setup');
	assert.equal(setupCommand('--root', '/home/x/panel'), 'npm run host-setup -- --root');
	assert.match(setupCommand('--root', '/opt/lisekmovie-panel/app'), /^cd \/opt && sudo runuser -u lisekpanel .*host-setup\.mjs --root$/);
});
