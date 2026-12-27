// The GitHub token pasted in the browser, on the built panel with a stand-in for GitHub: who may, what is tested,
// that it is saved in .env and works at once, and that the browser never gets it back. The same for the TMDB key.
// Run after `npm run build`: npm run test:token
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { Secret, TOTP } from 'otpauth';
import { createSession, hashPassword } from '../src/lib/server/auth.js';
import { openDb } from '../src/lib/server/db.js';

const dir = mkdtempSync(join(tmpdir(), 'lmp-token-'));
const PANEL = 5795, GITHUB = 5796, SECRET = 'JBSWY3DPEHPK3PXP';
const base = `http://127.0.0.1:${PANEL}`;
const GOOD = 'github_pat_good' + 'a'.repeat(30), GOOD2 = 'github_pat_good' + 'b'.repeat(30), WRONG = 'github_pat_wrong' + 'c'.repeat(30);
/** @type {string[]} */
const seen = [];
const github = createServer((req, res) => {
	const auth = req.headers.authorization ?? '';
	seen.push(auth);
	res.writeHead(auth && !auth.includes('good') ? 401 : req.url?.includes('Android') ? 404 : 200, { 'content-type': 'application/json' }).end('{}');
}).listen(GITHUB, '127.0.0.1');
const TMDB = 5797, KEY = 'a1'.repeat(16), BAD_KEY = 'b2'.repeat(16);
const tmdb = createServer((req, res) => {
	const u = new URL(req.url ?? '/', 'http://x'), body = u.pathname === '/search/movie' ? { results: [{ id: 603, release_date: '1999-03-24' }] }
		: u.pathname === '/movie/603' ? { id: 603, title: 'Matrix', original_title: 'The Matrix', original_language: 'en', release_date: '1999-03-24', runtime: 136, overview: 'Haker poznaje prawdę.', poster_path: '/plakat.jpg', external_ids: { imdb_id: 'tt0133093' } } : {};
	if (u.pathname === '/img/w185/plakat.jpg') return void res.writeHead(200, { 'content-type': 'image/jpeg' }).end('picture');
	res.writeHead(u.searchParams.get('api_key') === KEY ? 200 : 401, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}).listen(TMDB, '127.0.0.1');

// The panel runs in its own folder: .env there is the one it writes, never the one of this repository.
writeFileSync(join(dir, '.env'), '# keep me\nGITHUB_TOKEN=\nPORT=1\n');
const db = openDb(join(dir, 'data', 'panel.db'));
const hash = await hashPassword('rower-kakao-lampa-91');
/** @type {Record<string, string>} */
const cookies = {};
for (const role of ['admin', 'operator']) {
	const id = Number(db.prepare('INSERT INTO users (name, pw_hash, totp_secret, created_at, role) VALUES (?, ?, ?, ?, ?)').run(role, hash, SECRET, Date.now(), role).lastInsertRowid);
	cookies[role] = 'lmp_session=' + createSession(db, id).token;
}
const { GITHUB_TOKEN: _a, GITHUB_WRITE_TOKEN: _b, PANEL_DOCKER: _c, TMDB_API_KEY: _d, ...env } = process.env;
const panel = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', resolve('build/index.js')], {
	cwd: dir,
	stdio: ['ignore', 'ignore', 'inherit'],
	env: { ...env, DATA_DIR: join(dir, 'data'), GITHUB_API_URL: `http://127.0.0.1:${GITHUB}`, PANEL_TMDB_API: `http://127.0.0.1:${TMDB}`, PANEL_TMDB_IMAGES: `http://127.0.0.1:${TMDB}/img`, PANEL_NO_COLLECTOR: '1', PANEL_ACTIONS: '1', HOST: '127.0.0.1', PORT: String(PANEL), ORIGIN: base }
});
const get = (/** @type {string} */ path, /** @type {string} */ who) => fetch(base + path, { redirect: 'manual', headers: { Cookie: cookies[who] ?? '', 'Accept-Language': 'pl' } });
const post = async (/** @type {string} */ path, /** @type {Record<string, string>} */ body, /** @type {string} */ who) => {
	const r = await fetch(base + path, { method: 'POST', redirect: 'manual', headers: { Accept: 'application/json', 'x-sveltekit-action': 'true', 'Content-Type': 'application/x-www-form-urlencoded', Origin: base, Cookie: cookies[who] ?? '' }, body: new URLSearchParams(body) });
	const j = await r.json();
	return { status: j.status ?? r.status, text: String(j.data ?? j.error?.message ?? '') };
};
const envText = () => readFileSync(join(dir, '.env'), 'utf8');

try {
	for (let i = 0; i < 100; i++) {
		try { await get('/login', ''); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
	}
	// The wizard's page is under /setup, which is open without an account: it must refuse by itself.
	for (const who of ['', 'operator']) for (const a of ['token', 'tokenTest']) assert.equal((await post(`/setup/github?/${a}`, { token: GOOD }, who)).status, 403, `${a} as ${who || 'nobody'}`);
	assert.equal((await get('/setup/github', '')).headers.get('location'), '/login');
	assert.equal((await get('/setup/github', 'operator')).headers.get('location'), '/');
	assert.match(await (await get('/setup/github', 'admin')).text(), /Pomiń/);

	let r = await post('/setup/github?/token', { token: WRONG }, 'admin');
	assert.equal(r.status, 400);
	assert.match(r.text, /nie przyjął/);
	r = await post('/setup/github?/token', { token: GOOD + '\nPANEL_ACTIONS=1' }, 'admin');
	assert.match(r.text, /nie wygląda/);
	r = await post('/setup/github?/tokenTest', { token: GOOD }, 'admin');
	assert.match(r.text, /nie widzi części/);
	assert.equal(envText(), '# keep me\nGITHUB_TOKEN=\nPORT=1\n', 'nothing is saved by a test or a wrong token');

	r = await post('/setup/github?/token', { token: GOOD }, 'admin');
	assert.equal(r.status, 200, r.text);
	assert.equal(envText(), `# keep me\nGITHUB_TOKEN=${GOOD}\nPORT=1\n`);
	assert.equal((await post('/setup/github?/token', { token: GOOD2 }, 'admin')).status, 409, 'the wizard does not change a token');

	// Settings: changing it, or giving one for actions, needs the second check.
	for (const which of ['read', 'write']) assert.equal((await post('/ustawienia?/token', { which, token: GOOD2 }, 'admin')).status, 403, which);
	assert.equal((await post('/ustawienia?/token', { which: 'read', token: GOOD2 }, 'operator')).status, 403);
	seen.length = 0;
	assert.equal((await post('/ustawienia?/tokenTest', { which: 'read', token: '' }, 'admin')).status, 200);
	assert.ok(seen.length && seen.every((a) => a === `Bearer ${GOOD}`), 'an empty field tests the token in use');
	const totp = new TOTP({ secret: Secret.fromBase32(SECRET) }).generate();
	r = await post('/ustawienia?/token', { which: 'write', token: GOOD2, totp }, 'admin');
	assert.equal(r.status, 200, r.text);
	assert.match(envText(), new RegExp(`^GITHUB_WRITE_TOKEN=${GOOD2}$`, 'm'));

	const page = await (await get('/ustawienia?zakladka=repozytoria', 'admin')).text();
	assert.match(page, /Zapisz token/);
	assert.match(page, /osobny/, 'the token for actions is in use without a restart');
	for (const p of ['/ustawienia?zakladka=repozytoria', '/dziennik', '/']) assert.doesNotMatch(await (await get(p, 'admin')).text(), /github_pat_good/, `${p} does not show a token`);
	const log = /** @type {any[]} */ (db.prepare("SELECT target, result FROM audit WHERE action = 'Token GitHuba' ORDER BY id").all());
	assert.deepEqual(log.map((l) => l.target), ['do czytania', 'do akcji']);
	assert.ok(!JSON.stringify(db.prepare('SELECT * FROM audit').all()).includes('github_pat_'), 'no token in the log');

	// The TMDB key: only an administrator, only one that works, in .env and never on a page.
	assert.equal((await post('/ustawienia?/tmdb', { do: 'save', key: KEY }, 'operator')).status, 403);
	assert.match((await post('/ustawienia?/tmdb', { do: 'save', key: 'abc' }, 'admin')).text, /nie wygląda/);
	assert.match((await post('/ustawienia?/tmdb', { do: 'save', key: BAD_KEY }, 'admin')).text, /nie przyjęło/);
	assert.doesNotMatch(envText(), /TMDB/, 'a wrong key is not saved');
	assert.equal((await post('/ustawienia?/tmdb', { do: 'save', key: KEY }, 'admin')).status, 200);
	assert.match(envText(), new RegExp(`^TMDB_API_KEY=${KEY}$`, 'm'));
	assert.match((await post('/ustawienia?/tmdb', { do: 'test', key: '' }, 'admin')).text, /działa/, 'an empty field tests the key in use');
	const found = await (await get('/maszyna/pliki/numer?q=Matrix&y=1999', 'admin')).text();
	assert.match(found, /Haker poznaje/, 'the key works without a restart');
	assert.equal(await (await get('/maszyna/pliki/plakat?p=%2Fplakat.jpg', 'admin')).text(), 'picture');
	for (const p of ['/ustawienia?zakladka=filmy', '/dziennik']) assert.ok(!(await (await get(p, 'admin')).text()).includes(KEY), `${p} does not show the key`);
	assert.ok(!found.includes(KEY) && !JSON.stringify(db.prepare('SELECT * FROM audit').all()).includes(KEY), 'no key in answers or the log');
	assert.equal((await post('/ustawienia?/tmdb', { do: 'remove' }, 'admin')).status, 200);
	assert.doesNotMatch(envText(), new RegExp(KEY));
	console.log('token: OK');
} finally {
	db.close();
	panel.kill('SIGKILL');
	github.closeAllConnections();
	github.close();
	tmdb.closeAllConnections();
	tmdb.close();
	await new Promise((r) => setTimeout(r, 300));
	rmSync(dir, { recursive: true, force: true });
}
