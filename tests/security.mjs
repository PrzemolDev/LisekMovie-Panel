// What the panel refuses, checked on the built panel over plain HTTP, the way an attacker or a wrong role would
// try: no session, an expired one, too low a role, no second check, actions switched off, guessing passwords.
// Every form action of every page is tried, so a new one cannot be forgotten.
// Run after `npm run build`: npm run test:security   (Linux/macOS: the stand-in machine is a script named "ssh")
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import assert from 'node:assert/strict';
import { createSession, hashPassword, hashRecovery } from '../src/lib/server/auth.js';
import { audit, openDb } from '../src/lib/server/db.js';
import { requiredRole } from '../src/lib/roles.js';
import { TOTP, Secret } from 'otpauth';

const dir = mkdtempSync(join(tmpdir(), 'lmp-sec-'));
const ON = 5791, OFF = 5792;
const PASSWORD = 'rower-kakao-lampa-91';

// Two panels with the same people: one with actions on, one with them off.
const bin = join(dir, 'bin'), calls = join(dir, 'calls');
mkdirSync(bin);
writeFileSync(calls, '');
writeFileSync(join(bin, 'ssh'), `#!/bin/sh\nfor c; do :; done\necho "$c" >> '${calls}'\ncase "$c" in live*|follow*) sleep 60;; *) echo '{"ok":true,"agent":99,"time":1,"rootHelper":true}';; esac\n`);
chmodSync(join(bin, 'ssh'), 0o755);
/** @type {Record<string, string>} */
const cookies = {};
for (const port of [ON, OFF]) {
	const d = join(dir, String(port));
	const db = openDb(join(d, 'panel.db'));
	const hash = await hashPassword(PASSWORD);
	for (const role of ['admin', 'operator', 'viewer', 'late', 'boss']) {
		const id = Number(db.prepare('INSERT INTO users (name, pw_hash, totp_secret, created_at, role) VALUES (?, ?, ?, ?, ?)').run(role, hash, 'JBSWY3DPEHPK3PXP', Date.now(), role === 'late' || role === 'boss' ? 'admin' : role).lastInsertRowid);
		cookies[port + role] = 'lmp_session=' + createSession(db, id).token;
		if (role === 'late') db.prepare('UPDATE sessions SET expires_at = ? WHERE user_id = ?').run(Date.now() - 1000, id);
		if (role === 'admin') {
			audit(db, 'admin', 'Terminal: wpisano', 'media-server', 'typed-by-admin');
			db.prepare("INSERT INTO passkeys (id, user_id, public_key, name, created_at) VALUES ('key-1', ?, 'x', 'Laptop', ?)").run(id, Date.now());
			db.prepare('INSERT INTO recovery_codes (user_id, hash) VALUES (?, ?)').run(id, hashRecovery('aaaa-bbbb-cccc'));
		}
	}
	db.close();
	writeFileSync(join(d, 'host_key'), 'not a real key\n');
}
const url = (/** @type {number} */ port) => `http://127.0.0.1:${port}`;
const procs = [ON, OFF].map((port) =>
	spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], {
		stdio: ['ignore', 'ignore', 'inherit'],
		env: { ...process.env, PATH: bin + delimiter + process.env.PATH, DATA_DIR: join(dir, String(port)), LISEK_HOST_SSH: 'user@media-server', GITHUB_API_URL: 'http://127.0.0.1:1', GITHUB_TOKEN: 'test', GITHUB_OAUTH_CLIENT_ID: 'id', GITHUB_OAUTH_CLIENT_SECRET: 'secret', PANEL_NO_COLLECTOR: '1', HOST: '127.0.0.1', PORT: String(port), ORIGIN: url(port), PANEL_ACTIONS: port === ON ? '1' : '0', ...(port === OFF ? { ADDRESS_HEADER: 'X-Forwarded-For' } : {}), PANEL_TERMINAL: '1' }
	})
);
const form = (/** @type {number} */ port, /** @type {string} */ path, /** @type {Record<string, string>} */ body = {}, /** @type {string} */ who = '', /** @type {Record<string, string>} */ headers = {}) =>
	fetch(url(port) + path, { method: 'POST', redirect: 'manual', headers: { Accept: 'application/json', 'x-sveltekit-action': 'true', 'Content-Type': 'application/x-www-form-urlencoded', Origin: url(port), ...(who ? { Cookie: cookies[port + who] } : {}), ...headers }, body: new URLSearchParams(body) });
/** The answer of a form action: its status and its data as text. @param {Response} r */
const answer = async (r) => {
	const t = await r.text();
	try {
		const j = JSON.parse(t);
		return { type: j.type, status: j.status ?? r.status, text: String(j.data ?? j.error?.message ?? ''), to: j.location };
	} catch {
		return { type: 'other', status: r.status, text: t, to: r.headers.get('location') };
	}
};

/** Every form action in the code: [route, action]. @returns {[string, string][]} */
function allActions(folder = 'src/routes', route = '') {
	return readdirSync(folder, { withFileTypes: true }).flatMap((e) => {
		if (e.isDirectory()) return allActions(join(folder, e.name), `${route}/${e.name}`);
		if (e.name !== '+page.server.js') return [];
		const after = readFileSync(join(folder, e.name), 'utf8').split('export const actions = {')[1] ?? '';
		return [...after.matchAll(/^\t(\w+): (?:async )?\(/gm)].map((m) => /** @type {[string, string]} */ ([route || '/', m[1]]));
	});
}
const ACTIONS = allActions().filter(([r]) => !/^\/(login|setup)/.test(r));
const path = (/** @type {[string, string]} */ [route, action]) => route.replace('[owner]', 'o').replace('[repo]', 'r').replace('[id]', '1') + (action === 'default' ? '' : `?/${action}`);

try {
	for (const port of [ON, OFF])
		for (let i = 0; i < 100; i++) {
			try { await fetch(url(port) + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
		}
	assert.equal((await fetch(url(OFF) + '/login')).status, 200, 'behind a proxy the health check of the container still gets a page');
	assert.ok(ACTIONS.length > 50, `found the form actions (${ACTIONS.length})`);

	// 1. Nobody signed in, or a session that ran out: no action, no page, no API.
	for (const who of ['', 'late']) {
		for (const a of ACTIONS) {
			const x = await answer(await form(ON, path(a), {}, who));
			assert.equal(x.to, '/login', `${path(a)} without a session (${who || 'none'}): ${x.status} ${x.text.slice(0, 200)}`);
		}
		for (const p of ['/', '/ustawienia', '/dziennik', '/dziennik/csv', '/maszyna/pliki/pobierz?p=/etc/passwd', '/maszyna/terminal/zapis?f=x'])
			assert.equal((await fetch(url(ON) + p, { redirect: 'manual', headers: who ? { Cookie: cookies[ON + who] } : {} })).status, 303, `${p} without a session`);
		assert.equal((await fetch(url(ON) + '/api/events', { headers: who ? { Cookie: cookies[ON + who] } : {} })).status, 401);
	}

	// What an administrator typed in the terminal is not for the others, neither on the page nor in the export.
	for (const who of ['viewer', 'operator', 'admin'])
		for (const p of ['/dziennik', '/dziennik/csv', '/ustawienia'])
			assert.equal((await (await fetch(url(ON) + p, { headers: { Cookie: cookies[ON + who] } })).text()).includes('typed-by-admin'), who === 'admin', `${p} as ${who}`);

	// 2. Too low a role: every action that needs more is refused, with the reason.
	for (const who of ['viewer', 'operator']) {
		let refused = 0;
		for (const a of ACTIONS) {
			const need = requiredRole(a[0], a[1]);
			if (need === 'viewer' || need === who) continue;
			const x = await answer(await form(ON, path(a), {}, who));
			assert.equal(x.status, 403, `${path(a)} as ${who}`);
			assert.match(x.text, /Twoja rola/, `${path(a)} as ${who} says why`);
			refused++;
		}
		assert.ok(refused > 20);
	}
	for (const p of ['/maszyna/terminal/zapis?f=x', '/maszyna/terminal/io?id=x'])
		assert.equal((await fetch(url(ON) + p, { headers: { Cookie: cookies[ON + 'operator'] } })).status, 403, p);

	// 3. An administrator's session alone is not enough for what cannot be taken back or lets someone in.
	const GUARDED = /** @type {[string, Record<string, string>][]} */ ([
		['/maszyna/system?/power', { what: 'reboot' }], ['/maszyna/system?/power', { what: 'poweroff' }], ['/maszyna/system?/upgrade', { which: 'all' }],
		['/maszyna/system?/mbRestore', { name: 'lisek-machine-20261220-120000.tar.gz' }], ['/maszyna/serwer?/restore', { name: 'lisekmovie-db-20261220-120000-1.0.sql.gz' }],
		['/maszyna/siec?/sshPassword', { on: 'off' }], ['/maszyna/uslugi?/act', { a: 'unit-disable', unit: 'cups.service' }],
		['/maszyna/pliki?/purge', { root: '/srv/film', id: '20261220-120000-1', confirm: 'tak' }],
		['/ustawienia?/invite', { role: 'admin' }], ['/ustawienia?/setRole', { id: '3', role: 'admin' }], ['/ustawienia?/removeUser', { id: '3' }],
		['/ustawienia?/backupRestore', { name: 'x' }], ['/ustawienia?/importFile', {}], ['/ustawienia?/passkeyRemove', { id: 'key-1' }], ['/ustawienia?/ghLink', {}],
		['/ustawienia?/setDisabled', { id: '3', on: '0' }], ['/ustawienia?/lock', { on: '0' }], ['/ustawienia?/totpStart', {}], ['/maszyna?/act', { action: 'server-stop' }], ['/wydania?/release', { repo: 'o/r' }],
		['/ustawienia?/token', { which: 'write', token: 'github_pat_' + 'x'.repeat(30) }]
	]);
	writeFileSync(calls, '');
	for (const [p, body] of GUARDED) {
		const x = await answer(await form(ON, p, body, 'admin'));
		assert.equal(x.status, 403, `${p} without a second check`);
		assert.match(x.text, /2FA/, `${p} says what is missing`);
	}
	assert.doesNotMatch(readFileSync(calls, 'utf8'), /power|restore|upgrade|ssh-password|unit-disable|purge|server-stop/, 'the machine was not asked to do anything');
	assert.equal((await answer(await form(ON, '/ustawienia?/backupRestore', { name: 'x', totp: 'pk:made-up' }, 'admin'))).status, 403, 'a made-up passkey confirmation');
	let r = await fetch(url(ON) + '/login/github?link=1', { redirect: 'manual', headers: { Cookie: cookies[ON + 'admin'] } });
	assert.match(r.headers.get('location') ?? '', /^\/ustawienia/, 'linking a GitHub account starts only after a second check');
	r = await fetch(url(ON) + '/api/passkey', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url(ON), Cookie: cookies[ON + 'admin'] }, body: '{"op":"add-options"}' });
	assert.equal(r.status, 400, 'no new passkey without a second check');

	// 3b. With the right code the machine still waits 30 seconds, and an administrator can call it off.
	let shift = -1;
	/** Each code works once: the previous, the present and the next one are accepted. */
	const freshCode = () => new TOTP({ secret: Secret.fromBase32('JBSWY3DPEHPK3PXP') }).generate({ timestamp: Date.now() + 30000 * shift++ });
	let x = await answer(await form(ON, '/maszyna/system?/power', { what: 'poweroff', totp: freshCode() }, 'boss'));
	assert.ok(x.type === 'success' && /30 sekund/.test(x.text), `power: ${x.text}`);
	const waiting = (/** @type {string} */ who, /** @type {any} */ body) => fetch(url(ON) + '/api/waiting', { ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}), headers: { 'Content-Type': 'application/json', Origin: url(ON), Cookie: cookies[ON + who] } });
	const { waiting: one } = await (await waiting('viewer')).json();
	assert.ok(one.left > 25000 && one.left <= 30000, `waits ${one.left} ms`);
	assert.equal((await waiting('operator', { cancel: one.id })).status, 403);
	assert.equal((await (await waiting('admin', { cancel: one.id })).json()).ok, true);
	assert.equal((await (await waiting('admin')).json()).waiting, null);

	// 3c. "Lock all actions": at once, for everybody, and only a second check takes it back.
	x = await answer(await form(ON, '/ustawienia?/lock', { on: '1' }, 'boss'));
	assert.equal(x.type, 'success');
	x = await answer(await form(ON, '/maszyna?/act', { action: 'restart' }, 'boss'));
	assert.ok(x.status === 403 && /zablokowane/.test(x.text), `locked: ${x.text}`);
	x = await answer(await form(ON, '/ustawienia?/lock', { on: '0', totp: freshCode() }, 'boss'));
	assert.equal(x.type, 'success', x.text);
	assert.doesNotMatch(readFileSync(calls, 'utf8'), /power|restart/, 'the machine was not asked');

	// 3d. A switched-off account is out at once; the last administrator cannot be switched off by mistake.
	x = await answer(await form(ON, '/ustawienia?/setDisabled', { id: '3', on: '0', totp: freshCode() }, 'boss'));
	assert.equal(x.type, 'success', x.text);
	assert.equal((await fetch(url(ON) + '/', { redirect: 'manual', headers: { Cookie: cookies[ON + 'viewer'] } })).status, 303);

	// 4. Actions switched off: nothing on the machine changes, whoever asks.
	writeFileSync(calls, '');
	for (const [p, body] of [...GUARDED.filter(([p]) => p.startsWith('/maszyna')), ['/maszyna?/act', { action: 'restart' }], ['/maszyna/serwer?/backup', {}], ['/maszyna/terminal?/unlock', { password: PASSWORD, totp: '000000' }]]) {
		x = await answer(await form(OFF, /** @type {string} */ (p), /** @type {any} */ (body), 'admin'));
		assert.ok(x.type === 'failure' && x.status >= 400, `${p} with actions off`);
	}
	assert.doesNotMatch(readFileSync(calls, 'utf8'), /power|restart|backup |restore|upgrade|ssh-password|unit-disable|purge|term /, 'actions off: the machine was not asked');

	// 5. Another website cannot use the open session.
	assert.equal((await form(ON, '/ustawienia?/checkUpdate', {}, 'admin', { Origin: 'https://evil.example' })).status, 403);
	r = await fetch(url(ON) + '/login', { headers: { Accept: 'text/html' } });
	const csp = r.headers.get('content-security-policy') ?? '';
	assert.match(csp, /script-src 'self'/);
	assert.doesNotMatch(csp.split(';').find((x) => x.includes('script-src')) ?? '', /unsafe/);
	assert.doesNotMatch(await (await fetch(url(ON) + '/login?gh=%3Cscript%3Ealert(1)%3C/script%3E')).text(), /<script>alert/, 'text from the address is shown as text');

	// 6. Guessing: many guesses at the same moment do not get around the limit, and the log shows them.
	const tries = await Promise.all(Array.from({ length: 25 }, (_, i) => form(ON, '/login', { name: 'admin', password: 'wrong-' + i, code: '000000' }).then(answer)));
	assert.equal(tries.filter((x) => x.status === 400).length, 5, 'five guesses are looked at, the rest wait');
	assert.equal(tries.filter((x) => x.status === 429).length, 20);
	const db = openDb(join(dir, String(ON), 'panel.db'));
	const log = /** @type {any[]} */ (db.prepare("SELECT user, result FROM audit WHERE action = 'logowanie'").all());
	assert.equal(log.length, 5);
	assert.ok(log.every((l) => l.user === 'admin' && /^odrzucone/.test(l.result)));
	assert.ok(log.some((l) => /zablokowane/.test(l.result)));

	// 7. The way back in when everything is lost: a one-time link made at the panel's own computer.
	const out = execFileSync(process.execPath, ['--no-warnings', 'scripts/rescue.mjs'], { encoding: 'utf8', env: { ...process.env, DATA_DIR: join(dir, String(ON)), PORT: String(ON) } });
	const code = /zaproszenie=([A-Z0-9-]{14})/.exec(out)?.[1] ?? '';
	assert.ok(code, 'the program prints a link');
	const page = await fetch(`${url(ON)}/setup?zaproszenie=${code}`, { redirect: 'manual' });
	assert.equal(page.status, 200, 'the link opens the account page');
	const inv = /** @type {any} */ (db.prepare('SELECT role, expires_at FROM invites WHERE used_at IS NULL').get());
	assert.equal(inv.role, 'admin');
	assert.ok(inv.expires_at < Date.now() + 3601e3, 'for an hour');
	assert.equal(/** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM users').get()).n, 5, 'nobody was removed');
	db.close();
	console.log(`security: OK (${ACTIONS.length} form actions)`);
} finally {
	for (const p of procs) p.kill('SIGKILL');
	rmSync(dir, { recursive: true, force: true });
}
