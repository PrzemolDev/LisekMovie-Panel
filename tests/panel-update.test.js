// The update button in Ustawienia (exit code 75) must download a newer panel even with PANEL_AUTO_UPDATE=0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('update button downloads the new version, start with PANEL_AUTO_UPDATE=0 does not', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-upd-'));
	try {
		const up = join(dir, 'upstream');
		const mine = join(dir, 'mine');
		const git = (/** @type {string} */ cwd, /** @type {string[]} */ ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, stdio: 'pipe' });
		for (const d of ['scripts', 'src']) mkdirSync(join(up, d), { recursive: true });
		copyFileSync('scripts/panel.mjs', join(up, 'scripts/panel.mjs'));
		for (const f of ['.env.example', 'src/a.js', 'package.json', 'package-lock.json', 'vite.config.js']) writeFileSync(join(up, f), f.endsWith('.json') ? '{}' : '');
		writeFileSync(join(up, '.gitignore'), 'build\nnode_modules\n.env\n');
		git(up, 'init', '-q', '-b', 'main');
		git(up, 'add', '.');
		git(up, 'commit', '-qm', 'one');
		git(dir, 'clone', '-q', up, mine);
		writeFileSync(join(up, 'NEW'), '');
		git(up, 'add', '.');
		git(up, 'commit', '-qm', 'two');

		// A stand-in for the built panel: the first run "clicks the button", the second one ends normally.
		mkdirSync(join(mine, 'node_modules'));
		mkdirSync(join(mine, 'build'));
		writeFileSync(join(mine, 'build/index.js'), `const fs = require('node:fs');
fs.appendFileSync('build/runs', fs.existsSync('NEW') ? 'new ' : 'old ');
process.exit(fs.readFileSync('build/runs', 'utf8').trim().split(' ').length === 1 ? 75 : 0);`);
		const port = await new Promise((done) => {
			const s = createServer().listen(0, '127.0.0.1', () => {
				const p = /** @type {import('node:net').AddressInfo} */ (s.address()).port;
				s.close(() => done(p));
			});
		});
		execFileSync(process.execPath, ['scripts/panel.mjs'], { cwd: mine, stdio: 'pipe', timeout: 60000, env: { ...process.env, PANEL_AUTO_UPDATE: '0', PANEL_NO_BROWSER: '1', PORT: String(port) } });
		assert.ok(existsSync(join(mine, 'NEW')));
		assert.equal(execFileSync(process.execPath, ['-p', "require('node:fs').readFileSync('build/runs','utf8').trim()"], { cwd: mine }).toString().trim(), 'old new');
	} finally {
		rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
	}
});
