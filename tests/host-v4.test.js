import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanupInfo, commandOk, diagnoseUpdate, diskForecast, explainAgent, folderKind } from '../src/lib/server/host.js';

const unix = { skip: process.platform === 'win32' };

test('allowlist: only known verbs, one plain argument, no path tricks', () => {
	assert.ok(commandOk('status'));
	assert.ok(commandOk('unit-restart fwupd-refresh.service'));
	assert.ok(commandOk('clean cargo-dev:lisek/target'));
	assert.ok(!commandOk('rm -rf /'));
	assert.ok(!commandOk('bash'));
	assert.ok(!commandOk('clean ../../etc'));
	assert.ok(!commandOk('clean a b'));
	assert.ok(!commandOk('unit-restart x;reboot'));
	assert.ok(!commandOk('unit-restart $(id)'));
	assert.ok(!commandOk('status '));
});

test('update diagnosis: the usual causes and their fixes', () => {
	const d = (/** @type {string} */ s) => diagnoseUpdate(s);
	assert.equal(d('Compiling x\nerror: failed to write: No space left on device (os error 28)').fix, 'cleanup');
	assert.equal(d('error: Your local changes to the following files would be overwritten by merge').fix, 'git-stash');
	assert.equal(d('error: could not compile `lisek` (signal: 9, SIGKILL: kill)').fix, 'lowmem');
	assert.equal(d('fatal: unable to access: Could not resolve host: github.com').fix, 'retry');
	assert.equal(d('error[E0308]: mismatched types\nerror: could not compile `lisek-server`').cause, 'compile');
	assert.equal(d('sudo: a terminal is required to read the password').cause, 'sudo');
	assert.equal(d('').cause, 'unknown');
	assert.ok(d('a\nerror: No space left on device\nb').lines.some((l) => l.includes('No space')));
});

test('cleanup catalog: labels, safety and root flags; media is never an item', () => {
	assert.equal(cleanupInfo('cargo-dev:lisek/target').safe, true);
	assert.equal(cleanupInfo('cargo:lisek/target').safe, false);
	assert.equal(cleanupInfo('journal').root, true);
	assert.equal(cleanupInfo('media').safe, false);
	assert.equal(cleanupInfo('whatever').text, '');
	assert.equal(explainAgent('protected unit').includes('nie wyłącza'), true);
	// Short answers of the helper come out in plain words, also before the server is installed.
	assert.match(explainAgent('no /var/lib/lisekmovie/.env'), /nie ma pliku ustawień serwera \(\/var\/lib\/lisekmovie\/\.env\)/);
	assert.match(explainAgent('SERVICE not set in /etc/lisek-panel.conf'), /nie zna usługi serwera/);
	assert.match(explainAgent('less than 1 GB free'), /mniej niż 1 GB/);
	assert.equal(explainAgent('something new'), 'something new');
});

test('folder kinds', () => {
	assert.equal(folderKind('/home/lisek/lisek/target/release'), 'build');
	assert.equal(folderKind('/var/log/journal'), 'logs');
	assert.equal(folderKind('/usr/lib'), 'system');
	assert.equal(folderKind('/mnt/dysk/Filmy'), 'media');
	assert.equal(folderKind('/home/lisek/notes'), 'other');
});

test('disk forecast: needs 3 h of data, then days until full', () => {
	const h = (/** @type {number} */ n, /** @type {number} */ grow) => Array.from({ length: n }, (_, i) => ({ t: i * 600e3, diskUsed: 100e9 + i * grow, diskMount: '/' }));
	assert.equal(diskForecast(h(10, 1e8), { mount: '/', avail: 1e9 }), null);
	const f = diskForecast(h(40, 1e8), { mount: '/', avail: 14.4e9 }); // 100 MB / 10 min = 14.4 GB a day
	assert.ok(f && f.days != null && Math.abs(f.days - 1) < 0.01);
	assert.equal(diskForecast(h(40, 0), { mount: '/', avail: 1e9 })?.days, null);
});

/** Run the agent as if through ssh, with a fake home. */
function agent(/** @type {string} */ home, /** @type {string} */ cmd) {
	const r = spawnSync('bash', ['deploy/host-agent/lisek-host-agent.sh'], { env: { ...process.env, HOME: home, SSH_ORIGINAL_COMMAND: cmd, ROOT_HELPER: '/nonexistent' } });
	return JSON.parse(r.stdout.toString().trim().split('\n').pop() || '{}');
}

test('agent: refuses extra arguments, path tricks and folders that are not Cargo builds', unix, () => {
	const H = mkdtempSync(join(tmpdir(), 'lmp-agent-'));
	try {
		mkdirSync(join(H, 'lisek/target/release/incremental'), { recursive: true });
		mkdirSync(join(H, 'lisek/target/debug'), { recursive: true });
		writeFileSync(join(H, 'lisek/Cargo.toml'), '[package]\n');
		writeFileSync(join(H, 'lisek/target/debug/big'), Buffer.alloc(200000));
		mkdirSync(join(H, 'Filmy'), { recursive: true });
		writeFileSync(join(H, 'Filmy/film.mkv'), 'x');
		assert.equal(agent(H, 'clean a b').ok, false);
		assert.equal(agent(H, 'clean ../etc').ok, false);
		assert.equal(agent(H, 'clean cargo:Filmy').ok, false);
		assert.ok(existsSync(join(H, 'Filmy/film.mkv')));
		const scan = agent(H, 'cleanup-scan');
		assert.ok(scan.items.some((/** @type {any} */ i) => i.id === 'cargo-dev:lisek/target'));
		assert.ok(!scan.items.some((/** @type {any} */ i) => /Filmy/.test(i.id)));
		assert.equal(agent(H, 'clean cargo-dev:lisek/target').ok, true);
		assert.ok(!existsSync(join(H, 'lisek/target/debug')));
		assert.ok(existsSync(join(H, 'lisek/target/release')));
		assert.ok(existsSync(join(H, 'Filmy/film.mkv')));
		assert.equal(agent(H, 'unit-disable ssh.service').ok, false); // no root helper here
	} finally {
		rmSync(H, { recursive: true, force: true });
	}
});

test('root helper: valid bash, refuses unknown verbs, bad and protected unit names', unix, () => {
	execFileSync('bash', ['-n', 'deploy/host-agent/lisek-panel-root.sh']);
	const run = (/** @type {string[]} */ a) => JSON.parse(spawnSync('bash', ['deploy/host-agent/lisek-panel-root.sh', ...a]).stdout.toString().trim() || '{}');
	assert.equal(run(['sh', '-c', 'id']).ok, false);
	assert.equal(run(['unit-restart', 'x;reboot.service']).ok, false);
	assert.equal(run(['unit-disable', 'ssh.service']).message, 'protected unit');
	assert.equal(run(['unit-disable', 'wg-quick@wg0.service']).message, 'protected unit');
	assert.equal(run(['clean', 'media']).ok, false);
	assert.equal(run(['version']).helper, 12);
	assert.equal(run(['server-update', ';id']).ok, false);
});

test('root helper: a hand-installed Node.js is used only when nobody but root can change it', unix, () => {
	const src = readFileSync('deploy/host-agent/lisek-panel-root.sh', 'utf8');
	const fn = src.slice(src.indexOf('updater_path() {'), src.indexOf('server_update() {'));
	const dir = mkdtempSync(join(tmpdir(), 'lisek-node-'));
	const path = (/** @type {boolean} */ safe) =>
		execFileSync('bash', ['-c', `id() { echo 1000; }; root_safe() { ${safe ? 'true' : 'false'}; }; ${fn} PATH=/usr/bin:/bin; updater_path`], { env: { PATH: process.env.PATH, LISEK_LOCAL_BIN: dir } }).toString();
	try {
		assert.equal(path(true), '/usr/bin:/bin'); // no Node.js there
		writeFileSync(join(dir, 'node'), '');
		assert.equal(path(true), `${dir}:/usr/bin:/bin`);
		assert.equal(path(false), '/usr/bin:/bin');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('server update: a missing or old Node.js gets its own explanation', () => {
	assert.equal(diagnoseUpdate('✖ Node.js - jest za stary\n').cause, 'node');
	assert.equal(diagnoseUpdate('error: could not compile lisek-server').cause, 'compile');
});
