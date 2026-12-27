// Updating the panel: the button downloads even with PANEL_AUTO_UPDATE=0, a new version that does not build
// or start is undone, and changes that block an update are backed up before they are taken away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { answers, createSafeUpdate } from '../scripts/panel-update.mjs';
import { createUpdater, explainBlock, explainLast } from '../src/lib/server/update.js';

const git = (/** @type {string} */ cwd, /** @type {string[]} */ ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...a], { cwd, stdio: 'pipe' }).toString().trim();
const freePort = () => new Promise((done) => {
	const s = createServer().listen(0, '127.0.0.1', () => {
		const p = /** @type {import('node:net').AddressInfo} */ (s.address()).port;
		s.close(() => done(p));
	});
});

// A stand-in for the panel: "npm run build" copies src/server.cjs to build/index.js.
const SERVE = `require('node:http').createServer((q, r) => r.end(JSON.stringify({ app: 'lisekmovie-panel', ok: true, mine: q.headers['x-panel-boot'] === process.env.PANEL_BOOT }))).listen(process.env.PORT, '127.0.0.1');`;
const OLD = `const fs = require('node:fs');
fs.appendFileSync('runs', 'old ');
const n = fs.readFileSync('runs', 'utf8').split('old ').length - 1;
${SERVE}
// Wait until the start script has noted that this version works, then "click the button" or, the second time, stop.
setInterval(() => { if (fs.existsSync('data/update-state.json') && (n === 1 || !JSON.parse(fs.readFileSync('data/update-state.json')).pending)) process.exit(n === 1 ? 75 : 0); }, 50);`;
const NEW = `const fs = require('node:fs');
fs.appendFileSync('runs', 'new ');
${SERVE}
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
			start: async (env = {}) => spawnSync(process.execPath, ['scripts/panel.mjs'], { cwd: mine, encoding: 'utf8', timeout: 60000, env: { ...process.env, PANEL_AUTO_UPDATE: '0', PANEL_NO_BROWSER: '1', PANEL_TRIAL_SECONDS: '0', PORT: String(port), DATA_DIR: 'data', ...env } })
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
${SERVE}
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

test('a new version that stops working after a moment, hangs, or is another program: undone', { timeout: 120000 }, () =>
	Promise.all([
		[`${SERVE} setTimeout(() => { console.error('late boom'); process.exit(1); }, 1500);`, /late boom/],
		// Answers once, then goes deaf without stopping.
		[`let n = 0; require('node:http').createServer((q, r) => (n++ ? null : r.end(JSON.stringify({ app: 'lisekmovie-panel', ok: true, mine: true })))).listen(process.env.PORT, '127.0.0.1');`, /przestał odpowiadać/]
	].map(([code, why]) => withClone(async ({ mine, start, push }) => {
		const good = git(mine, 'rev-parse', 'HEAD');
		push({ 'src/server.cjs': String(code) });
		const r = await start({ PANEL_TRIAL_SECONDS: '3' });
		assert.equal(r.status, 0, r.stdout + r.stderr);
		assert.equal(git(mine, 'rev-parse', 'HEAD'), good);
		assert.equal(runs(mine), 'old old');
		assert.match(state(mine).last.detail, /** @type {RegExp} */ (why));
	}))));

test('an answer of 404 or 500, or from another program, is not a working panel', async () => {
	/** @type {(q: any, r: any) => void} */
	let on = () => {};
	const { createServer: http } = await import('node:http');
	const h = http((q, r) => on(q, r));
	await new Promise((r) => h.listen(0, '127.0.0.1', () => r(null)));
	const base = `http://127.0.0.1:${/** @type {any} */ (h.address()).port}`;
	const ask = (/** @type {any} */ o = {}) => answers(base, () => true, { ms: 700, ...o });
	try {
		for (const code of [404, 500, 401]) {
			on = (_q, r) => ((r.statusCode = code), r.end('x'));
			assert.equal(await ask(), false, String(code));
		}
		on = (q, r) => (q.url === '/login' ? ((r.statusCode = 303), r.setHeader('location', '/setup'), r.end()) : ((r.statusCode = 404), r.end()));
		assert.equal(await ask(), true, 'an older panel waiting for its first account');
		assert.equal(await ask({ boot: 'x' }), false, 'but not when a certain start is waited for');
		on = (q, r) => r.end(JSON.stringify({ app: 'lisekmovie-panel', ok: true, mine: q.headers['x-panel-boot'] === 'x' }));
		assert.equal(await ask({ boot: 'x' }), true);
		assert.equal(await ask({ boot: 'y' }), false, 'another panel on this port');
		on = (_q, r) => ((r.statusCode = 503), r.end(JSON.stringify({ app: 'lisekmovie-panel', ok: false })));
		assert.equal(await ask(), false, 'the database cannot be read');
	} finally {
		h.closeAllConnections();
		h.close();
	}
});

/** A folder of a working panel with a newer version upstream, for the steps one by one. @param {(o: any) => Promise<void>} body @param {any} [o] */
const steps = (body, o) =>
	withClone(async (c) => {
		const { DatabaseSync } = await import('node:sqlite');
		const { mine, push } = c;
		mkdirSync(join(mine, 'data'));
		mkdirSync(join(mine, 'build'));
		writeFileSync(join(mine, 'build/index.js'), 'old build');
		const sql = (/** @type {string} */ q) => {
			const d = new DatabaseSync(join(mine, 'data/panel.db'));
			try {
				return /^SELECT/.test(q) ? d.prepare(q).all() : d.exec(q);
			} finally {
				d.close();
			}
		};
		sql("CREATE TABLE t (x, y); INSERT INTO t VALUES ('kept', 1)");
		const from = git(mine, 'rev-parse', 'HEAD');
		const to = push({ 'src/server.cjs': NEW, 'added.txt': 'new file' });
		git(mine, 'fetch', '-q', 'origin');
		const again = (/** @type {any} */ x = o) => createSafeUpdate(mine, 'data', x);
		const build = () => readFileSync(join(mine, 'build/index.js'), 'utf8');
		await body({ ...c, sql, from, to, safe: again(), again, build, merge: () => git(mine, 'merge', '-q', '--ff-only', to) });
	});

test('no space, no copy of the database, or no way to write: the update does not start and nothing changes', async () => {
	/** @param {any} c @param {string} stage @param {RegExp} title */
	const refused = async ({ mine, from, to, safe, build }, stage, title) => {
		assert.equal(await safe.begin(from, to), false);
		const s = safe.read();
		assert.deepEqual([s.pending, s.last.stage, s.last.returned], [null, stage, false]);
		assert.match(explainLast(s.last)?.title ?? '', title);
		assert.equal(git(mine, 'rev-parse', 'HEAD'), from);
		assert.equal(build(), 'old build');
		assert.equal(existsSync(join(mine, '.panel-prev')), false);
	};
	await steps((c) => refused(c, 'space', /za mało miejsca/), { free: () => 50 * 1024 * 1024 });
	await steps(async (c) => {
		// A damaged database: a copy of it would be no copy.
		writeFileSync(join(c.mine, 'data/panel.db'), Buffer.concat([readFileSync(join(c.mine, 'data/panel.db')).subarray(0, 4096), Buffer.alloc(8192, 7)]));
		await refused(c, 'backup', /nie udało się zrobić kopii/);
	});
	await steps(async (c) => {
		mkdirSync(join(c.mine, 'data/update-state.json')); // cannot be replaced by a file
		await refused(c, 'backup', /nie udało się zrobić kopii/);
	});
});

test('switched off while downloading: the old files come back, and the update can be done again', () =>
	steps(async ({ mine, from, to, safe, again, build, merge }) => {
		assert.equal(await safe.begin(from, to), true);
		// Some files are already new, git's lock is left, the version is still the old one.
		writeFileSync(join(mine, 'src/server.cjs'), 'half');
		writeFileSync(join(mine, 'added.txt'), 'new file');
		writeFileSync(join(mine, '.git/index.lock'), '');
		utimesSync(join(mine, '.git/index.lock'), new Date(0), new Date(0));
		await again().recover();
		assert.equal(git(mine, 'status', '--porcelain'), '');
		assert.equal(readFileSync(join(mine, 'src/server.cjs'), 'utf8'), OLD);
		assert.equal(build(), 'old build');
		assert.equal(explainLast(again().read().last)?.title, 'Aktualizacja została przerwana, działa poprzednia wersja');
		assert.equal(await again().begin(from, to), true);
		merge();
	}));

test('switched off while building: the build is done from the start; after three cut starts the old version is back', () =>
	steps(async ({ mine, from, to, safe, again, build, merge }) => {
		await safe.begin(from, to);
		merge();
		safe.pulled();
		writeFileSync(join(mine, 'build/index.js'), 'half a build');
		await again().recover();
		assert.equal(existsSync(join(mine, 'build/index.js')), false, 'half a build is not used');
		writeFileSync(join(mine, 'build/index.js'), 'new build');
		again().built();
		await again().recover();
		assert.equal(build(), 'new build', 'a finished build is not done again');
		await again().recover();
		assert.equal(git(mine, 'rev-parse', 'HEAD'), to);
		await again().recover();
		assert.equal(git(mine, 'rev-parse', 'HEAD'), from);
		assert.equal(build(), 'old build');
		assert.equal(again().read().bad, to);
	}));

test('switched off while going back: the next start finishes it', () =>
	steps(async ({ mine, from, to, safe, again, build, merge }) => {
		await safe.begin(from, to);
		merge();
		writeFileSync(join(mine, 'build/index.js'), 'new build');
		const s = safe.read();
		writeFileSync(join(mine, 'data/update-state.json'), JSON.stringify({ ...s, pending: { ...s.pending, back: { stage: 'start', detail: 'boom' } } }));
		git(mine, 'reset', '-q', '--hard', from); // the code is back, the build is not
		await again().recover();
		assert.equal(build(), 'old build');
		const { last, pending, bad } = again().read();
		assert.deepEqual([pending, bad, last.stage, last.returned, last.detail], [null, to, 'start', true, 'boom']);
	}));

test('an update cut off under the launcher of 1.3.0 is finished by the new one', () =>
	steps(async ({ mine, from, to, again, merge }) => {
		merge();
		writeFileSync(join(mine, 'data/update-state.json'), JSON.stringify({ good: from, pending: { from, to }, bad: null }));
		await again().recover();
		assert.equal(existsSync(join(mine, 'build/index.js')), false);
		assert.equal(again().read().pending.tries, 1);
		again().healthy();
		assert.deepEqual([again().read().good, again().read().pending], [to, null]);
	}));

test('going back: the database returns only when the old version could not use it', () =>
	steps(async ({ mine, from, to, safe, sql, merge }) => {
		await safe.begin(from, to);
		merge();
		sql("CREATE TABLE extra (z); INSERT INTO t VALUES ('written by the new one', 2)");
		assert.equal(await safe.goBack('start', 'boom'), true);
		assert.equal(sql('SELECT * FROM t').length, 2, 'new tables do not harm the old version, so nothing is lost');

		await safe.begin(from, to);
		merge();
		sql('ALTER TABLE t DROP COLUMN y');
		assert.equal(await safe.goBack('start', 'boom'), true);
		assert.deepEqual(sql('SELECT x, y FROM t WHERE y = 1').length, 1);
		assert.match(safe.read().last.detail, /Przywrócono bazę/);
		assert.ok(readdirSync(join(mine, 'data/before-update')).some((f) => f.startsWith('failed-')), 'the newer one is kept');
	}));

test('files edited during the update do not stop the way back, and are kept as a patch', () =>
	steps(async ({ mine, from, to, safe, merge }) => {
		await safe.begin(from, to);
		merge();
		writeFileSync(join(mine, 'src/server.cjs'), 'my edit');
		assert.equal(await safe.goBack('start', 'boom'), true);
		assert.equal(git(mine, 'rev-parse', 'HEAD'), from);
		const dir = join(mine, 'data/panel-changes');
		assert.match(readFileSync(join(dir, readdirSync(dir)[0], 'changes.patch'), 'utf8'), /\+my edit/);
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
