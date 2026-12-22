// The program that connects the panel to the server's machine (scripts/connect.mjs): the parts without a machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { envText, parseTarget, report } from '../scripts/connect-text.mjs';
import { allowKey, dropKey, ensureKey, rootInstall } from '../scripts/host-install.mjs';

test('address: what people really paste', () => {
	assert.deepEqual(parseTarget(' 192.168.1.20 '), { user: '', host: '192.168.1.20', port: 22 });
	assert.deepEqual(parseTarget('lisek@192.168.1.20'), { user: 'lisek', host: '192.168.1.20', port: 22 });
	assert.deepEqual(parseTarget('ssh lisek@media-server -p 2222'), { user: 'lisek', host: 'media-server', port: 2222 });
	assert.deepEqual(parseTarget('ssh -p 2222 lisek@media-server'), { user: 'lisek', host: 'media-server', port: 2222 });
	assert.deepEqual(parseTarget('192.168.1.20:2200'), { user: '', host: '192.168.1.20', port: 2200 });
	assert.deepEqual(parseTarget('http://192.168.1.20:8096/web'), { user: '', host: '192.168.1.20', port: 22 }, 'the web port is not the ssh port');
	for (const bad of ['', 'ala ma kota', '-oProxyCommand=x', 'a@-host', 'host;reboot', 'host:99999']) assert.equal(parseTarget(bad), null, bad);
});

test('.env: new values, the old ones stay as comments', () => {
	assert.equal(envText('PORT=3000\nLISEK_HOST_SSH=a@old\n', { LISEK_HOST_SSH: 'b@new', PANEL_ACTIONS: '1' }), 'PORT=3000\n# previous value: LISEK_HOST_SSH=a@old\nLISEK_HOST_SSH=b@new\nPANEL_ACTIONS=1\n');
});

test('summary: works, or what is missing and what to do', () => {
	const good = { status: { rootHelper: true, service: { running: true } }, diag: { ffmpeg: '/usr/bin/ffmpeg' }, server: { ok: true, url: 'http://192.168.1.20:8096', error: null }, terminal: true, termOk: true, failed: '', statsError: null };
	assert.equal(report(good).ok, true);
	const empty = report({ ...good, status: { rootHelper: true, service: { running: false } }, server: { ...good.server, ok: false } });
	assert.deepEqual(empty.missing, ['serwer LisekMovie'], 'no server yet: only that, not also "cannot reach it"');
	const nosudo = report({ ...good, status: { rootHelper: false, service: { running: true } }, failed: 'nie ma praw administratora' });
	assert.deepEqual([nosudo.ok, nosudo.missing, nosudo.next], [false, ['pomocnik na maszynie'], ['nie ma praw administratora']]);
	assert.equal(report({ ...good, status: null, diag: null }).ok, false);
});

test('root helper: names that could carry a command are refused', () => {
	assert.throws(() => rootInstall("x'; reboot; '", 'lisek'));
	assert.throws(() => rootInstall('lisek-server.service', 'a b'));
	assert.match(rootInstall('lisek-server.service', 'lisek'), /SERVICE=%s/);
});

test('authorized_keys: other keys stay, a repeated run leaves one line, and the key can be taken off', { skip: process.platform === 'win32' }, () => {
	const home = mkdtempSync(join(tmpdir(), 'lmp-key-'));
	try {
		mkdirSync(join(home, '.ssh'));
		const f = join(home, '.ssh/authorized_keys');
		writeFileSync(f, 'ssh-ed25519 AAAAOTHER someone'); // no line end at the end, as people paste it
		const sh = (/** @type {string} */ s) => execFileSync('bash', ['-s'], { input: 'set -e\n' + s, env: { ...process.env, HOME: home } });
		const pub = 'ssh-ed25519 AAAAPANEL lisekmovie-panel';
		for (let i = 0; i < 2; i++) sh(allowKey(`'command="'"$HOME"'/.lisek-panel/agent.sh",restrict'`, pub));
		assert.equal(readFileSync(f, 'utf8'), `ssh-ed25519 AAAAOTHER someone\ncommand="${home}/.lisek-panel/agent.sh",restrict ${pub}\n`);
		sh(dropKey(pub));
		assert.equal(readFileSync(f, 'utf8'), 'ssh-ed25519 AAAAOTHER someone\n');
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test('the script for the machine is valid bash', { skip: process.platform === 'win32' }, () => {
	assert.equal(spawnSync('bash', ['-n', 'deploy/host-agent/prepare-machine.sh']).status, 0);
});

test('Windows: a key that others may read is closed again', { skip: process.platform !== 'win32' }, () => {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-acl-'));
	try {
		const key = join(dir, 'k');
		ensureKey(key, 'lisekmovie-panel');
		const usable = () => spawnSync('ssh-keygen', ['-y', '-f', key], { stdio: 'ignore' }).status === 0;
		assert.equal(usable(), true);
		execFileSync('icacls', [key, '/grant', '*S-1-1-0:R'], { stdio: 'ignore' });
		ensureKey(key, 'lisekmovie-panel');
		assert.doesNotMatch(execFileSync('icacls', [key], { encoding: 'utf8' }), /Everyone|Wszyscy/);
		assert.equal(usable(), true);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
