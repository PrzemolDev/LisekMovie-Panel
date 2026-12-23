// The built panel controlling the very computer this runs on, with nothing made up: the state, a command in the
// terminal, a file sent, taken back, and moved to the Recycle Bin. Only a temporary folder is touched.
// Run after `npm run build`: npm run test:pc-real   (Windows and Linux)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as OTPAuth from 'otpauth';
import { createSession, hashPassword } from '../src/lib/server/auth.js';
import { openDb } from '../src/lib/server/db.js';

const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'lmp-real-')));
const PORT = 5897, base = `http://127.0.0.1:${PORT}`;
const files = join(dir, 'files'), data = join(dir, 'data');
mkdirSync(files);
const SECRET = 'JBSWY3DPEHPK3PXP';
const db = openDb(join(data, 'panel.db'));
const id = Number(db.prepare('INSERT INTO users (name, pw_hash, totp_secret, created_at, role) VALUES (?, ?, ?, ?, ?)').run('tester', await hashPassword('rower-kakao-lampa-91'), SECRET, Date.now(), 'admin').lastInsertRowid);
const Cookie = 'lmp_session=' + createSession(db, id).token;
db.close();
const panel = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], {
	stdio: ['ignore', 'ignore', 'inherit'],
	env: { ...process.env, BODY_SIZE_LIMIT: '40M', DATA_DIR: data, GITHUB_API_URL: 'http://127.0.0.1:1', GITHUB_TOKEN: 'test', PANEL_AUTO_UPDATE: '0', PANEL_PC_AGENT: '', HOST: '127.0.0.1', PORT: String(PORT), ORIGIN: base, PANEL_ACTIONS: '1' }
});
const PC = '/komputer/local';
const get = (/** @type {string} */ p, /** @type {Record<string, string>} */ headers = {}) => fetch(base + p, { headers: { Cookie, ...headers }, redirect: 'manual' });
/** @param {string} p @param {any} body @param {string} type */
const send = (p, body, type = 'application/json') => fetch(base + p, { method: 'POST', headers: { Cookie, Origin: base, 'Content-Type': type }, body });
/** @param {string} p @param {Record<string, string>} fields */
async function act(p, fields = {}) {
	const r = await fetch(base + p, { method: 'POST', headers: { Cookie, Origin: base, Accept: 'application/json', 'x-sveltekit-action': 'true' }, body: new URLSearchParams(fields) });
	const j = await r.json();
	assert.equal(j.type, 'success', `${p}: ${JSON.stringify(j)}`);
	return String(j.data);
}
/** What the terminal prints, until it shows `want`. @param {string} term @param {(text: string) => boolean} want */
async function screen(term, want) {
	const stop = AbortSignal.timeout(45000);
	const r = await fetch(`${base}${PC}/terminal/io?id=${term}`, { headers: { Cookie }, signal: stop });
	assert.equal(r.status, 200, 'terminal stream');
	let raw = '', text = '';
	for await (const chunk of /** @type {any} */ (r.body)) {
		raw += Buffer.from(chunk).toString('latin1');
		text = [...raw.matchAll(/^data: "?([A-Za-z0-9+/=]+)"?$/gm)].map((m) => Buffer.from(m[1], 'base64').toString('utf8')).join('');
		if (want(text)) return text;
	}
	throw new Error('the terminal went quiet: ' + text.slice(-300));
}

let failed = false;
try {
	for (let i = 0; i < 150; i++) {
		try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
	}
	assert.equal((await send(`${PC}/pliki/wyslij?dir=${encodeURIComponent(files)}&name=x&offset=0`, new Uint8Array(3), 'application/octet-stream')).status, 403, 'off at first');
	const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(SECRET) });
	await act(`${PC}/bezpieczenstwo?/on`, { totp: totp.generate() });
	console.log('ok    turned on with a 2FA code');

	let page = '';
	for (let i = 0; i < 60 && !/>\s*online\s*</.test(page); i++) {
		if (i) await new Promise((r) => setTimeout(r, 1000));
		page = await (await get('/komputer', { 'Accept-Language': 'pl' })).text();
	}
	assert.ok(/>\s*online\s*</.test(page), 'this computer is online on the list');
	assert.equal((await get(PC)).status, 200);
	console.log('ok    state of this computer is on the page');

	const opened = await act(`${PC}/terminal?/open`, { cols: '100', rows: '30', shell: process.platform === 'win32' ? 'powershell' : 'bash' });
	const term = JSON.parse(opened)[1];
	const answer = screen(term, (t) => /wynik 42/.test(t));
	await new Promise((r) => setTimeout(r, process.platform === 'win32' ? 8000 : 1500));
	const line = process.platform === 'win32' ? 'Write-Output "wynik $(6*7)"' : 'echo "wynik $((6*7))"';
	assert.equal((await send(`${PC}/terminal/io?id=${term}`, JSON.stringify({ d: line + '\r' }))).status, 200);
	await answer;
	await act(`${PC}/terminal?/close`);
	console.log('ok    a command in the terminal answered');

	const bytes = randomBytes(3_000_000), name = 'próba żółw.bin';
	const q = `dir=${encodeURIComponent(files)}&name=${encodeURIComponent(name)}`;
	for (let at = 0; at < bytes.length; at += 1_000_000) {
		const j = await (await send(`${PC}/pliki/wyslij?${q}&offset=${at}`, bytes.subarray(at, at + 1_000_000), 'application/octet-stream')).json();
		assert.notEqual(j.ok, false, JSON.stringify(j));
	}
	const end = await (await send(`${PC}/pliki/wyslij?${q}&done=${bytes.length}`, '[]')).json();
	assert.equal(end.ok, true, JSON.stringify(end));
	const there = join(files, name);
	assert.ok(readFileSync(there).equals(bytes), 'sent file is the same');
	const p = encodeURIComponent(there);
	const back = await get(`${PC}/pliki/pobierz?p=${p}`);
	assert.equal(back.status, 200);
	assert.ok(Buffer.from(await back.arrayBuffer()).equals(bytes), 'taken file is the same');
	const rest = await get(`${PC}/pliki/pobierz?p=${p}`, { Range: 'bytes=2999990-' });
	assert.equal(rest.status, 206);
	assert.ok(Buffer.from(await rest.arrayBuffer()).equals(bytes.subarray(2999990)));
	console.log('ok    a file was sent, taken back and continued after a break');

	await act(`${PC}/pliki?/mkdir`, { dir: files, name: 'Nowy' });
	assert.ok(existsSync(join(files, 'Nowy')));
	if (process.platform === 'win32') {
		await act(`${PC}/pliki?/trash`, { path: there });
		assert.equal(existsSync(there), false);
		console.log('ok    a file went to the Recycle Bin');
	}
	const log = await (await get('/dziennik', { 'Accept-Language': 'pl' })).text();
	for (const t of ['wynik', 'Pliki: wyślij', 'Pliki: pobierz', 'Sterowanie komputerem: włącz']) assert.ok(log.includes(t), 'in the log: ' + t);
	console.log('ok    all of it is in the event log\npc-real: OK');
} catch (e) {
	failed = true;
	console.error(e);
} finally {
	panel.kill();
	await new Promise((r) => setTimeout(r, 500));
	rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
}
process.exit(failed ? 1 : 0);
