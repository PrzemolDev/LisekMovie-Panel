// Updating the panel: the button downloads even with PANEL_AUTO_UPDATE=0, a new version that does not build
// or start is undone, and changes that block an update are backed up before they are taken away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUpdater, explainBlock, explainLast } from '../src/lib/server/update.js';

const git = (/** @type {string} */ cwd, /** @type {string[]} */ ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...a], { cwd, stdio: 'pipe' }).toString().trim();
const freePort = () => new Promise((done) => {
	const s = createServer().listen(0, '127.0.0.1', () => {
		const p = /** @type {import('node:net').AddressInfo} */ (s.address()).port;
		s.close(() => done(p));
	});
});

// A stand-in for the panel: "npm run build" copies src/server.cjs to build/index.js.
const OLD = `const fs = require('node:fs');
fs.appendFileSync('runs', 'old ');
const n = fs.readFileSync('runs', 'utf8').split('old ').length - 1;
require('node:http').createServer((q, r) => r.end('ok')).listen(process.env.PORT, '127.0.0.1');
// Wait until the start script has noted that this version works, then "click the button" or, the second time, stop.
setInterval(() => { if (fs.existsSync('data/update-state.json') && (n === 1 || !JSON.parse(fs.readFileSync('data/update-state.json')).pending)) process.exit(n === 1 ? 75 : 0); }, 50);`;
const NEW = `const fs = require('node:fs');
fs.appendFileSync('runs', 'new ');
require('node:http').createServer((q, r) => r.end('ok')).listen(process.env.PORT, '127.0.0.1');
setInterval(() => { if (!JSON.parse(fs.readFileSync('data/update-state.json')).pending) process.exit(0); }, 50);`;

/** @param {(o: { up: string, mine: string, start: (env?: any) => Promise<import('node:child_process').SpawnSyncReturns<string>>, push: (files: Record<string, string>) => string }) => Promise<void>} body */
async function withClone(body) {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-upd-'));
	try {
		const up = join(dir, 'upstream');
		const mine = join(dir, 'mine');
		for (const d of ['scripts', 'src']) mkdirSync(join(up, d), { recursive: true });
		for (const f of ['check-node.mjs', 'panel.mjs', 'panel-update.mjs']) copyFileSync('scripts/' + f, join(up, 'scripts', f));
		writeFileSync(join(up, 'build.cjs'), "const fs = require('node:fs'); fs.mkdirSync('build', { recursive: true }); fs.copyFileSync('src/server.cjs', 'build/index.js');");
		writeFileSync(join(up, 'package.json'), '{"scripts":{"build":"node build.cjs"}}');
		for (const f of ['.env.example', 'package-lock.json', 'vite.config.js']) writeFileSync(join(up, f), '');
		writeFileSync(join(up, 'src/server.cjs'), OLD);
		writeFileSync(join(up, '.gitignore'), 'build\nnode_modules\n.env\ndata\nruns\n.panel-prev\n');
		git(up, 'init', '-q', '-b', 'main');
		git(up, 'add', '.');
		git(up, 'commit', '-qm', 'one');
		git(dir, '-c', 'core.autocrlf=false', 'clone', '-q', up, mine);
		git(mine, 'config', 'core.autocrlf', 'false');
		mkdirSync(join(mine, 'node_modules'));
		writeFileSync(join(mine, 'node_modules/.package-lock.json'), '{}'); // npm's mark of a finished install
		const port = await freePort();
		await body({
			up,
			mine,
			push(files) {
				for (const [f, t] of Object.entries(files)) writeFileSync(join(up, f), t);
				git(up, 'add', '.');
				git(up, 'commit', '-qm', 'next');
				return git(up, 'rev-parse', 'HEAD');
			},
			start: async (env = {}) => spawnSync(process.execPath, ['scripts/panel.mjs'], { cwd: mine, encoding: 'utf8', timeout: 60000, env: { ...process.env, PANEL_AUTO_UPDATE: '0', PANEL_NO_BROWSER: '1', PORT: String(port), DATA_DIR: 'data', ...env } })
		});
	} finally {
		rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
	}
}
const state = (/** @type {string} */ mine) => JSON.parse(readFileSync(join(mine, 'data/update-state.json'), 'utf8'));
const runs = (/** @type {string} */ mine) => readFileSync(join(mine, 'runs'), 'utf8').trim();

test('update button downloads the new version, start with PANEL_AUTO_UPDATE=0 does not', () =>
	withClone(async ({ mine, start, push }) => {
		const to = push({ 'src/server.cjs': NEW });
		const r = await start();
		assert.equal(r.status, 0, r.stdout + r.stderr);
		assert.equal(runs(mine), 'old new');
		const s = state(mine);
		assert.equal(s.good, to);
		assert.equal(s.pending, null);
		assert.equal(s.last.ok, true);
		assert.equal(existsSync(join(mine, '.panel-prev')), false, 'the old copy goes away once the new version works');
	}));

test('a new version that crashes at the start is undone, and not downloaded again by itself', () =>
	withClone(async ({ mine, start, push }) => {
		const good = git(mine, 'rev-parse', 'HEAD');
		const bad = push({ 'src/server.cjs': "require('node:fs').appendFileSync('runs', 'crash '); throw new Error('boom at start');" });
		let r = await start();
		assert.equal(r.status, 0, r.stdout + r.stderr);
		assert.equal(runs(mine), 'old crash old');
		assert.equal(git(mine, 'rev-parse', 'HEAD'), good);
		let s = state(mine);
		assert.deepEqual([s.bad, s.good, s.last.stage, s.last.returned], [bad, good, 'start', true]);
		assert.match(s.last.detail, /boom at start/);
		assert.match(explainLast(s.last)?.title ?? '', /wrócił do poprzedniej/);
		// Updating on start stays with the working version…
		r = await start({ PANEL_AUTO_UPDATE: '1' });
		assert.equal(runs(mine), 'old crash old old', r.stdout);
		const u = createUpdater({ root: mine, dataDir: join(mine, 'data'), log: () => {} });
		await u.check();
		assert.equal(u.get().held, true);
		// …until a corrected one comes.
		push({ 'src/server.cjs': NEW });
		await u.check();
		assert.equal(u.get().held, false);
		r = await start({ PANEL_AUTO_UPDATE: '1' });
		assert.equal(runs(mine), 'old crash old old new', r.stdout + r.stderr);
		s = state(mine);
		assert.equal(s.last.ok, true);
	}));

test('a new version that does not build is undone, with the reason', () =>
	withClone(async ({ mine, start, push }) => {
		const good = git(mine, 'rev-parse', 'HEAD');
		push({ 'build.cjs': "require('node:fs').rmSync('build', { recursive: true, force: true }); console.error('ENOSPC: no space left on device'); process.exit(1);", 'src/server.cjs': NEW });
		const r = await start();
		assert.equal(r.status, 0, r.stdout + r.stderr);
		assert.equal(runs(mine), 'old old');
		assert.equal(git(mine, 'rev-parse', 'HEAD'), good);
		const s = state(mine);
		assert.equal(s.last.stage, 'build');
		assert.match(explainLast(s.last)?.text ?? '', /zabrakło miejsca/);
	}));

test('changed files block the update; the repair keeps a full copy and unblocks it', () =>
	withClone(async ({ mine, start, push }) => {
		push({ 'src/server.cjs': NEW, 'brand-new.txt': 'theirs' });
		writeFileSync(join(mine, 'vite.config.js'), 'my edit');
		writeFileSync(join(mine, 'brand-new.txt'), 'mine');
		writeFileSync(join(mine, 'notes.txt'), 'my notes');
		rmSync(join(mine, 'package-lock.json'));
		const u = createUpdater({ root: mine, dataDir: join(mine, 'data'), log: () => {} });
		await u.check();
		const b = /** @type {any} */ (u.get().block);
		assert.deepEqual([b.files.sort(), b.untracked, b.commits, b.busy], [['package-lock.json', 'vite.config.js'], ['brand-new.txt'], 0, null]);
		assert.match(explainBlock(b).title, /zmienione pliki/);
		const r = await u.clearBlock();
		assert.equal(readFileSync(join(r.dir, 'files/vite.config.js'), 'utf8'), 'my edit');
		assert.equal(readFileSync(join(r.dir, 'files/brand-new.txt'), 'utf8'), 'mine');
		assert.match(readFileSync(join(r.dir, 'changes.patch'), 'utf8'), /\+my edit/);
		assert.equal(readFileSync(join(mine, 'notes.txt'), 'utf8'), 'my notes', 'files that block nothing are left alone');
		await u.check();
		assert.equal(u.get().block, null);
		// The stand-in has no real libraries to install.
		utimesSync(join(mine, 'node_modules'), new Date(Date.now() + 60e3), new Date(Date.now() + 60e3));
		// The patch brings the edits back.
		git(mine, 'apply', '--check', join(r.dir, 'changes.patch'));
		const s = await start({ PANEL_AUTO_UPDATE: '1' });
		assert.equal(runs(mine), 'new', s.stdout + s.stderr);
	}));

test('own commits block the update; the repair keeps them on a branch', () =>
	withClone(async ({ mine, push }) => {
		push({ 'src/server.cjs': NEW });
		writeFileSync(join(mine, 'mine.txt'), 'x');
		git(mine, 'add', '.');
		git(mine, 'commit', '-qm', 'my own');
		const own = git(mine, 'rev-parse', 'HEAD');
		const u = createUpdater({ root: mine, dataDir: join(mine, 'data'), log: () => {} });
		await u.check();
		assert.equal(u.get().block?.commits, 1);
		const r = await u.clearBlock();
		assert.equal(git(mine, 'rev-parse', /** @type {string} */ (r.branch)), own);
		git(mine, 'merge', '--ff-only', '-q', 'origin/main');
		assert.equal(readFileSync(join(mine, 'src/server.cjs'), 'utf8'), NEW);
	}));

test('line endings alone (Windows) do not count as changes', () =>
	withClone(async ({ mine, start, push }) => {
		push({ 'src/server.cjs': NEW });
		writeFileSync(join(mine, 'src/server.cjs'), OLD.replace(/\n/g, '\r\n'));
		const u = createUpdater({ root: mine, dataDir: join(mine, 'data'), log: () => {} });
		await u.check();
		assert.equal(u.get().block, null);
		const r = await start({ PANEL_AUTO_UPDATE: '1' });
		assert.equal(runs(mine), 'new', r.stdout + r.stderr);
	}));

test('the database is copied before an update', () =>
	withClone(async ({ mine, start, push }) => {
		const { DatabaseSync } = await import('node:sqlite');
		mkdirSync(join(mine, 'data'));
		const db = new DatabaseSync(join(mine, 'data/panel.db'));
		db.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (x); INSERT INTO t VALUES ('kept')");
		db.close();
		push({ 'src/server.cjs': NEW });
		await start({ PANEL_AUTO_UPDATE: '1' });
		const [copy] = readdirSync(join(mine, 'data/before-update'));
		const c = new DatabaseSync(join(mine, 'data/before-update', copy), { readOnly: true });
		assert.equal(/** @type {any} */ (c.prepare('SELECT x FROM t').get()).x, 'kept');
		c.close();
	}));

test('a panel that crashes while working is started again by itself; one that never worked is not', () =>
	withClone(async ({ mine, start, push }) => {
		// Works, crashes once after it has been noted as working, then (second start) closes normally.
		push({ 'src/server.cjs': `const fs = require('node:fs');
fs.appendFileSync('runs', 'run ');
const n = fs.readFileSync('runs', 'utf8').split('run ').length - 1;
require('node:http').createServer((q, r) => r.end('ok')).listen(process.env.PORT, '127.0.0.1');
setInterval(() => { if (fs.existsSync('data/update-state.json')) setTimeout(() => process.exit(n === 1 ? 3 : 0), 1500); }, 300);` });
		let r = await start({ PANEL_AUTO_UPDATE: '1' });
		assert.equal(r.status, 0, r.stdout + r.stderr);
		assert.equal(runs(mine), 'run run');
		assert.match(r.stdout, /Uruchamiam go ponownie/);
		writeFileSync(join(mine, 'build/index.js'), "require('node:fs').appendFileSync('runs', 'broken '); process.exit(3);");
		r = await start();
		assert.equal(r.status, 3, 'a panel that cannot start says so instead of trying for ever');
		assert.equal(runs(mine), 'run run broken');
	}));

test('an old Node.js gets as far as the plain message: nothing it lacks is imported by name first', () => {
	assert.doesNotMatch(readFileSync('scripts/check-node.mjs', 'utf8'), /^import /m);
	const panel = readFileSync('scripts/panel.mjs', 'utf8');
	assert.equal(/^import .*$/m.exec(panel)?.[0], "import './check-node.mjs';");
	assert.doesNotMatch(panel, /import \{[^}]*parseEnv/);
});

test('an install that was cut off half-way is done again at the next start', { skip: process.platform === 'win32' }, () => {
	const dir = mkdtempSync(join(tmpdir(), 'lisek-cut-'));
	try {
		mkdirSync(join(dir, 'scripts'));
		mkdirSync(join(dir, 'bin'));
		mkdirSync(join(dir, 'src'));
		mkdirSync(join(dir, 'node_modules')); // left by the first try, without npm's mark
		for (const f of ['check-node.mjs', 'panel.mjs', 'panel-update.mjs']) copyFileSync('scripts/' + f, join(dir, 'scripts', f));
		for (const f of ['.env.example', 'package-lock.json', 'package.json', 'vite.config.js']) writeFileSync(join(dir, f), '');
		writeFileSync(join(dir, 'bin/npm'), '#!/bin/sh\necho "npm $*" >> calls.txt\nexit 1\n', { mode: 0o755 });
		const r = spawnSync(process.execPath, ['scripts/panel.mjs'], { cwd: dir, encoding: 'utf8', timeout: 30000, env: { ...process.env, PATH: join(dir, 'bin') + ':' + process.env.PATH, PANEL_AUTO_UPDATE: '0', PANEL_NO_BROWSER: '1' } });
		assert.equal(r.status, 1);
		assert.match(readFileSync(join(dir, 'calls.txt'), 'utf8'), /^npm ci /);
		assert.match(r.stderr, /ma internet/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
