// File manager: path and name checks, path arguments, and the agent refusing bad file commands.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanName, cleanPath, rootOf } from '../src/lib/server/files.js';
import { commandOk, pathArg, pathOf } from '../src/lib/server/host.js';

const unix = { skip: process.platform === 'win32' };

test('paths from the browser: absolute, no "..", no control characters', () => {
	assert.equal(cleanPath('/srv/media/Filmy/'), '/srv/media/Filmy');
	assert.equal(cleanPath('/srv/media/Ząbek (2020)'), '/srv/media/Ząbek (2020)');
	for (const p of ['srv/media', '/srv/../etc', '/srv/a\nb', '', null, '/' + 'a'.repeat(1001)]) assert.equal(cleanPath(p), null, String(p));
});

test('names: one path part, not hidden panel folders', () => {
	assert.equal(cleanName('  Film (1977).mkv '), 'Film (1977).mkv');
	for (const n of ['', '.', '..', 'a/b', '.lisek-trash', 'x\ty', 'ą'.repeat(200)]) assert.equal(cleanName(n), null, n);
});

test('root of a path: longest matching folder wins, no prefix tricks', () => {
	const roots = /** @type {any[]} */ ([{ path: '/srv/media' }, { path: '/srv/media/Filmy' }, { path: '/var/backups/lisekmovie' }]);
	assert.equal(rootOf(roots, '/srv/media/Filmy/a.mkv')?.path, '/srv/media/Filmy');
	assert.equal(rootOf(roots, '/srv/media/Seriale')?.path, '/srv/media');
	assert.equal(rootOf(roots, '/srv/mediax/a'), null);
	assert.equal(rootOf(roots, '/etc/passwd'), null);
});

test('path arguments survive the trip and pass the command check', () => {
	const p = '/srv/media/Gwiezdne wojny (1977)/Ząbek; rm -rf $HOME.mkv';
	assert.equal(pathOf(pathArg(p)), p);
	assert.ok(commandOk(`fs-ls ${pathArg('/srv/media')}`));
	assert.ok(commandOk(`fs-rename ${pathArg(p)} ${pathArg('/nowy.mkv')}`));
	assert.ok(commandOk(`fs-put ${pathArg('/srv/up')} ${pathArg('/a.bin')} 33554432`));
	assert.ok(commandOk('fs-roots'));
	for (const c of ['fs-put pAAA pBBB x', 'fs-ls pAAA pBBB', 'fs-trash pA;B']) assert.equal(commandOk(c), false, c);
});

test('agent: refuses file commands with plain or broken paths', unix, () => {
	const H = mkdtempSync(join(tmpdir(), 'lmp-fs-'));
	try {
		const run = (/** @type {string} */ cmd) => {
			const r = spawnSync('bash', ['deploy/host-agent/lisek-host-agent.sh'], { env: { ...process.env, HOME: H, SSH_ORIGINAL_COMMAND: cmd, ROOT_HELPER: '/nonexistent' } });
			return JSON.parse(r.stdout.toString().trim().split('\n').pop() || '{}');
		};
		for (const c of ['fs-ls ../etc', 'fs-put pAAA pBBB 1x', 'fs-rename pAAA', 'fs-get pAAA pBBB pCCC']) assert.equal(run(c).ok, false, c);
		// Valid shape, but no helper here (or /srv not an allowed folder): a refusal, not a crash.
		assert.equal(run(`fs-ls ${pathArg('/srv')}`).ok, false);
	} finally {
		rmSync(H, { recursive: true, force: true });
	}
});

test('database backups: only an administrator changes the folder or takes files out of it', async () => {
	const { backupBlock } = await import('../src/lib/server/files.js');
	const roots = /** @type {any[]} */ ([{ kind: 'media', path: '/media/Filmy' }, { kind: 'upload', path: '/srv/wgrane' }, { kind: 'backup', path: '/srv/kopie' }]);
	const op = { role: 'operator' };
	assert.equal(await backupBlock(op, ['/media/Filmy/a.mkv', '/srv/wgrane'], roots), null);
	assert.match((await backupBlock(op, ['/srv/kopie/baza.sql.gz', '/srv/wgrane'], roots)) ?? '', /administrator/);
	assert.match((await backupBlock(op, ['/srv/wgrane/a', '/srv/kopie'], roots)) ?? '', /administrator/);
	assert.ok(await backupBlock(op, ['/srv'], roots), 'a folder that holds the backups');
	assert.ok(await backupBlock(op, ['/srv/wgrane/a'], []), 'unknown folders are refused, not allowed');
	assert.equal(await backupBlock({ role: 'admin' }, ['/srv/kopie/baza.sql.gz'], roots), null);
});
