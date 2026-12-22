// Starts the built panel against the fake GitHub API and checks the basics end to end.
// Run after `npm run build`: npm run test:smoke
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const data = mkdtempSync(join(tmpdir(), 'lmp-'));
const MOCK = 5281, PANEL = 5290;
const procs = [
	spawn(process.execPath, ['tools/mock-github.mjs', '--port', String(MOCK)], { stdio: 'inherit' }),
	spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], {
		stdio: 'inherit',
		env: { ...process.env, DATA_DIR: data, GITHUB_API_URL: `http://127.0.0.1:${MOCK}`, GITHUB_TOKEN: 'test', PANEL_SETUP_CODE: 'SMOKE12345', HOST: '127.0.0.1', PORT: String(PANEL), ORIGIN: `http://127.0.0.1:${PANEL}`, PANEL_LAN: '1' }
	})
];
const base = `http://127.0.0.1:${PANEL}`;
const get = (/** @type {string} */ p, /** @type {RequestInit} */ o = {}) => fetch(base + p, { redirect: 'manual', ...o });

try {
	for (let i = 0; i < 50; i++) {
		try { await get('/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
	}
	let r = await get('/');
	assert.equal(r.status, 303, 'not logged in: redirect');
	assert.match(r.headers.get('location') ?? '', /\/setup$/, 'no account yet: go to the setup wizard');
	r = await get('/setup', { headers: { 'Accept-Language': 'pl-PL,pl;q=0.9,en;q=0.8' } });
	assert.equal(r.status, 200);
	const html = await r.text();
	assert.match(html, /Kod pierwszego uruchomienia/, 'Polish system: Polish page');
	assert.match(html, /<html lang="pl"/);
	const en = await (await get('/setup', { headers: { 'Accept-Language': 'en-GB,en;q=0.9' } })).text();
	assert.match(en, /First-run code/, 'English system: English page');
	assert.match(en, /<html lang="en"/);
	const chosen = await (await get('/setup', { headers: { 'Accept-Language': 'en-GB', Cookie: 'lmp_lang=pl' } })).text();
	assert.match(chosen, /Kod pierwszego uruchomienia/, 'language picked in Settings wins over the system');
	assert.match(r.headers.get('content-security-policy') ?? '', /default-src 'self'/);
	assert.equal(r.headers.get('x-frame-options'), 'DENY');
	r = await get('/api/events');
	assert.equal(r.status, 401, 'API needs login');
	r = await get('/setup?/start', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base }, body: 'code=WRONG&name=a&password=x&password2=x' });
	assert.equal(r.status, 400, 'wrong setup code is refused');
	r = await get('/setup?/start', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'https://evil.example' }, body: 'code=SMOKE12345' });
	assert.equal(r.status, 403, 'cross-site form post is refused');
	r = await get('/setup?/start', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: `http://localhost:${PANEL}` }, body: 'code=WRONG' });
	assert.equal(r.status, 403, 'the address in Origin must be the one the request came to');
	// The same panel opened by its other address, as a phone does (PANEL_HOST=0.0.0.0): the form works there.
	r = await fetch(`http://localhost:${PANEL}/setup?/start`, { method: 'POST', redirect: 'manual', headers: { Accept: 'text/html', 'Content-Type': 'application/x-www-form-urlencoded', Origin: `http://localhost:${PANEL}` }, body: 'code=WRONG&name=a&password=x&password2=x' });
	assert.equal(r.status, 400, 'opened by another own address: the form is read');
	for (let i = 0; i < 3; i++) await get('/setup?/start', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base }, body: 'code=WRONG&name=a' });
	r = await get('/setup?/start', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base }, body: 'code=SMOKE12345&name=a' });
	assert.equal(r.status, 429, 'setup codes cannot be tried without end');
	// Asked to close, it closes (Windows has no such signal: it ends the program at once).
	if (process.platform !== 'win32') {
		const closed = new Promise((done) => procs[1].once('exit', done));
		procs[1].kill('SIGTERM');
		const code = await Promise.race([closed, new Promise((done) => setTimeout(() => done('still running'), 8000).unref())]);
		assert.equal(code, 0, 'closes when asked to');
	}
	console.log('smoke: OK');
} finally {
	await Promise.all(procs.map((p) => p.exitCode !== null || p.signalCode !== null ? null : new Promise((res) => { p.once('exit', res); p.kill('SIGKILL'); })));
	try {
		rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
	} catch (e) {
		// Windows can keep the SQLite file locked for a moment; a leftover temp dir is harmless.
		console.warn('smoke: could not remove temp dir:', e.message);
	}
}
process.exit(process.exitCode ?? 0);
