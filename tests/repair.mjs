// Repairs end to end in a real browser: the built panel talks to a stand-in machine (a fake `ssh` that
// keeps its state in a file), and every repair button in Diagnostyka is pressed the way a person would.
// Run after `npm run build`: npm run test:repair   (Linux/macOS: the stand-in is a script named "ssh")
// Screenshots go to test-results/repair/.
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import * as OTPAuth from 'otpauth';

const dir = mkdtempSync(join(tmpdir(), 'lmp-repair-'));
const MOCK = 5681, PANEL = 5690;
const base = `http://localhost:${PANEL}`;
const outDir = 'test-results/repair';
mkdirSync(outDir, { recursive: true });

// The machine: a stopped server, a failed service, a full disk and boot partition, a failed update.
const stateFile = join(dir, 'machine.json');
const machine = () => JSON.parse(readFileSync(stateFile, 'utf8'));
/** @param {Record<string, any>} o */
const set = (o) => {
	writeFileSync(stateFile + '.new', JSON.stringify({ ...machine(), ...o }));
	renameSync(stateFile + '.new', stateFile);
};
writeFileSync(stateFile, JSON.stringify({ running: false, used: 97, boot: 92, failed: ['cups.service'], cleaned: [], update: { state: 'done', exit: 1 }, stashed: false, db: 0, clients: 2, stubborn: false, calls: [] }));
const bin = join(dir, 'bin');
mkdirSync(bin);
writeFileSync(join(bin, 'ssh'), `#!${process.execPath}
const fs = require('node:fs');
const f = ${JSON.stringify(stateFile)};
const m = JSON.parse(fs.readFileSync(f, 'utf8'));
const [verb, arg] = process.argv.at(-1).split(' ');
const say = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const now = Math.floor(Date.now() / 1000);
const ALL = [['cargo-dev:src/server/target', 3e9, false], ['journal', 9e8, true], ['autoremove', 4e8, true], ['docker', 2e9, true], ['trash', 1e8, false]];
if (!/^(status|live|follow)/.test(verb)) m.calls.push([verb, arg].filter(Boolean).join(' '));
const G = 1e9;
switch (verb) {
	case 'status':
		say({ agent: 99, time: now, hostname: 'media-server', machineKey: 'k1', cpu: 7, cores: 4, load: [0.2, 0.2, 0.1], uptime: 90000, rootHelper: true,
			mem: { total: 8 * G, available: 5 * G, swapTotal: 0, swapFree: 0 }, temps: [{ chip: 'coretemp', label: 'Package', c: 51 }], net: { rx: 1000, tx: m.sending ? now * 5e6 : 1000 },
			disks: [{ mount: '/', fs: 'ext4', size: 100 * G, used: m.used * G, avail: (100 - m.used) * G }, { mount: '/boot', fs: 'ext4', size: G, used: m.boot * 1e7, avail: (100 - m.boot) * 1e7 }],
			service: { name: 'lisek-server.service', manager: 'system', state: m.running ? 'active' : 'inactive', running: m.running, canRestart: true, seconds: m.running ? 3600 : null, restarts: 0, result: 'success' },
			system: { failedUnits: m.failed.length, clients: m.running ? m.clients : 0, port: 8096 }, update: { ...m.update, started: now - 600, finished: now - 60, available: true }, job: null });
		break;
	case 'diag': say({ ok: true, http: m.running && !m.db ? 200 : null, httpTime: 0.02, db: m.db, dri: 'renderD128', ffmpeg: true, hwaccels: 'vaapi', ntp: 'yes', dns: true, internet: true }); break;
	case 'units': say({ ok: true, root: true, failed: m.failed.map((unit) => ({ unit, description: unit, since: '', result: 'exit-code', exitCode: 1, enabled: 'enabled', log: '' })) }); break;
	case 'server-start': case 'restart': if (!m.stubborn) m.running = true; say({ ok: true, message: 'ok' }); break;
	case 'unit-restart': m.failed = m.failed.filter((u) => u !== arg); if (arg === 'postgresql.service') m.db = 0; say({ ok: true, message: 'ok' }); break;
	case 'cleanup-scan': say({ ok: true, root: true, items: ALL.filter(([id]) => !m.cleaned.includes(id)).map(([id, bytes, root]) => ({ id, bytes, root })) }); break;
	case 'clean': m.cleaned.push(arg); if (arg === 'autoremove') m.boot = 40; else m.used -= 12; say({ ok: true, message: 'ok' }); break;
	case 'update-log': say({ ok: true, text: 'error: Your local changes to the following files would be overwritten by merge: src/main.rs' }); break;
	case 'git-stash': m.stashed = true; say({ ok: true, message: 'ok' }); break;
	case 'update': m.update = m.stashed ? { state: 'done', exit: 0 } : { state: 'done', exit: 1 }; say({ ok: true, message: 'ok' }); break;
	case 'live': case 'follow-logs': case 'follow-update': case 'follow-job': setInterval(() => {}, 1e3); break;
	default: say({ ok: false, message: 'unsupported' }); process.unsupported = true;
}
// Reading and unknown commands never write, and a write is one step, so parallel calls do not spoil the file.
if (!process.unsupported && !/^(status|live|follow|diag|units|cleanup-scan|update-log)/.test(verb)) { fs.writeFileSync(f + process.pid, JSON.stringify(m)); fs.renameSync(f + process.pid, f); }
`);
chmodSync(join(bin, 'ssh'), 0o755);
writeFileSync(join(dir, 'host_key'), 'not a real key\n');

const procs = [
	spawn(process.execPath, ['tools/mock-github.mjs', '--port', String(MOCK)], { stdio: 'ignore' }),
	spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], {
		stdio: ['ignore', 'ignore', 'inherit'],
		env: { ...process.env, PATH: bin + delimiter + process.env.PATH, DATA_DIR: dir, LISEK_HOST_SSH: 'user@media-server', GITHUB_API_URL: `http://127.0.0.1:${MOCK}`, GITHUB_TOKEN: 'test', PANEL_SETUP_CODE: 'REPAIR1234', HOST: '127.0.0.1', PORT: String(PANEL), ORIGIN: base, PANEL_ACTIONS: '1', PANEL_AUTO_UPDATE: '0' }
	})
];

try {
	for (let i = 0; i < 100; i++) {
		try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
	}
	const browser = await chromium.launch();
	const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'pl-PL', reducedMotion: 'reduce' });
	const page = await ctx.newPage();
	/** @type {string[]} */
	const errors = [];
	page.on('pageerror', (e) => errors.push(e.message));
	const shot = (/** @type {string} */ name, full = false) => page.screenshot({ path: `${outDir}/${name}.png`, fullPage: full });
	const phone = () => page.setViewportSize({ width: 390, height: 844 });
	const desk = () => page.setViewportSize({ width: 1440, height: 900 });
	/** Nothing may stick out sideways and buttons must be easy to hit on a phone. @param {string} where */
	const fits = async (where) => {
		const r = await page.evaluate(() => {
			const d = document.querySelector('dialog[open]');
			const small = [...(d ?? document).querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height > 0 && b.getBoundingClientRect().height < 40 && !b.closest('.help')).map((b) => b.textContent?.trim());
			return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, dialog: d ? d.scrollWidth - d.clientWidth : 0, small };
		});
		assert.ok(r.page <= 1 && r.dialog <= 1, `${where}: sticks out sideways (${JSON.stringify(r)})`);
		assert.deepEqual(r.small, [], `${where}: buttons too small`);
	};

	await page.goto(base + '/setup');
	await page.fill('#code', 'REPAIR1234');
	await page.fill('#name', 'tester');
	await page.check('input[name=how][value=password]');
	await page.fill('#password', 'repair-password-123');
	await page.fill('#password2', 'repair-password-123');
	await page.click('form[action="?/start"] button');
	await page.waitForSelector('#totp');
	const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32((await page.textContent('code'))?.replace(/\s/g, '') ?? '') });
	await page.fill('#totp', totp.generate());
	await page.click('form[action="?/confirm"] button');
	await page.waitForURL(/\/setup\/kody/);

	const open = page.locator('dialog[open]');
	/** Press a repair button and wait for the description of what it will do. @param {string} label */
	const ask = async (label) => {
		await page.locator('.rp button', { hasText: label }).first().click();
		await open.locator('h3', { hasText: 'Co zrobi panel' }).waitFor({ timeout: 15000 });
	};
	/** Agree and wait for the verdict. @param {RegExp} verdict */
	const agree = async (verdict) => {
		await open.locator('button.primary').click();
		await page.locator('.done').filter({ hasText: verdict }).waitFor({ timeout: 70000 });
		assert.equal(await open.count(), 0, 'the dialog closes after a repair');
	};
	const diag = async () => {
		await page.goto(base + '/maszyna/diagnostyka');
		await page.locator('.rp button, .done, .verdict').first().waitFor();
		await page.waitForFunction(() => !document.querySelector('.loading'), null, { timeout: 30000 });
	};

	await diag();
	await shot('1-diagnostics', true);
	await phone();
	await fits('diagnostics on a phone');
	await shot('1-diagnostics-phone', true);

	// Asking what a repair will do changes nothing.
	await ask('Uruchom serwer');
	await fits('repair dialog on a phone');
	await shot('2-dialog-phone');
	await open.locator('button', { hasText: 'Anuluj' }).click();
	assert.ok(!machine().calls.includes('server-start'), 'nothing runs without consent');
	await desk();

	await ask('Uruchom serwer');
	await agree(/Pomogło: serwer znowu odpowiada/);
	assert.ok(machine().running);
	await shot('3-server-helped', true);

	await ask('Napraw usługi');
	assert.match((await open.textContent()) ?? '', /cups\.service/, 'names the services first');
	await agree(/Pomogło: naprawione usługi: 1/);
	assert.ok(machine().calls.includes('unit-restart cups.service'));

	// The disk: only safe things are offered, Docker is not ticked, and system items need the 2FA code.
	await ask('Zwolnij miejsce');
	assert.equal(await open.locator('input[value="trash"]').count(), 0, 'things that cannot be made again are not offered');
	assert.equal(await open.locator('input[value="docker"]').isChecked(), false);
	await shot('4-disk');
	await phone();
	await fits('disk dialog on a phone');
	await shot('4-disk-phone');
	await desk();
	await open.locator('input[name=totp]').fill('000000');
	await open.locator('button.primary').click();
	await open.locator('[role=alert]').waitFor();
	assert.deepEqual(machine().cleaned, [], 'a wrong code removes nothing');
	// The code used for signing in is spent: the next one is accepted a step early.
	await open.locator('input[name=totp]').fill(totp.generate({ timestamp: Date.now() + 30000 }));
	await agree(/Pomogło: dysk był zajęty w 97%/);
	assert.ok(!machine().cleaned.includes('docker'));

	// The same with a passkey instead of the code: here and on the disk page.
	const cdp = await ctx.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
	const spent = Date.now() + 30000;
	await page.waitForTimeout(31000); // a code works once: wait for the next one
	await page.goto(base + '/ustawienia?zakladka=konto');
	await page.click('button:has-text("Dodaj klucz")');
	await page.fill('.addkey input[name=totp]', totp.generate({ timestamp: spent + 30000 }));
	await page.click('.addkey button.primary');
	await page.waitForSelector('.keys li');
	const useKey = page.locator('button', { hasText: 'potwierdź kluczem dostępu' });
	set({ used: 97, cleaned: [] });
	await diag();
	await ask('Zwolnij miejsce');
	await shot('4-disk-passkey');
	await phone();
	await fits('disk dialog with a passkey on a phone');
	await desk();
	await open.locator('button', { hasText: 'potwierdź kluczem dostępu' }).click();
	await page.locator('.done').filter({ hasText: /Pomogło: dysk był zajęty w 97%/ }).waitFor({ timeout: 70000 });
	await page.goto(base + '/maszyna/dysk');
	// Ticked while a new check runs, which then puts the items in other rows: the tick must stay with its item,
	// or the wrong thing would be deleted.
	const offered = (/** @type {number} */ n) => page.waitForFunction((n) => document.querySelectorAll('input[name=id]').length === n && !(/** @type {any} */ (document.querySelector('form[action="?/scan"] button')).disabled), n);
	set({ cleaned: [] });
	await page.click('form[action="?/scan"] button');
	await offered(5);
	set({ cleaned: ['cargo-dev:src/server/target', 'journal', 'autoremove'] });
	await page.click('form[action="?/scan"] button', { noWaitAfter: true });
	await page.check('input[name=id][value=docker]');
	await offered(2);
	assert.deepEqual(await page.locator('input[name=id]:checked').evaluateAll((l) => l.map((/** @type {any} */ e) => e.value)), ['docker'], 'the tick stays with the item');
	await page.click('button:has-text("Usuń zaznaczone")');
	await shot('4-disk-page-passkey', true);
	await useKey.click();
	for (let i = 0; i < 100 && !machine().cleaned.includes('docker'); i++) await page.waitForTimeout(100);
	assert.ok(machine().cleaned.includes('docker'), 'a passkey is enough to clean system items');
	await diag();

	await ask('Odłóż zmiany i zaktualizuj');
	await open.locator('.w', { hasText: 'Raczej nikt teraz nie ogląda' }).waitFor();
	await shot('5-update');
	await agree(/Aktualizacja ruszyła/);
	assert.deepEqual(machine().calls.filter((/** @type {string} */ c) => /^(git-stash|update)$/.test(c)), ['git-stash', 'update']);

	// The database, and a repair that does not help must say so.
	set({ db: 2 });
	await diag();
	await page.click('form[action="?/check"] button');
	await ask('Uruchom bazę ponownie');
	await agree(/Pomogło: baza danych znowu działa/);

	await diag();
	const rows = page.locator('#historia tbody tr');
	assert.ok((await rows.count()) >= 4, 'failures are in the history');
	assert.match((await rows.filter({ hasText: 'Serwer LisekMovie nie działał' }).textContent()) ?? '', /Uruchom serwer[\s\S]*tester/, 'what helped and who did it');
	await shot('6-history', true);
	await phone();
	await fits('history on a phone');
	await shot('6-history-phone', true);
	await desk();

	// Someone is watching: every dialog that interrupts says so before the click.
	set({ sending: true });
	await page.waitForTimeout(1100);
	await page.goto(base + '/maszyna');
	await page.locator('button', { hasText: 'Sprawdź teraz' }).first().click();
	await page.waitForTimeout(1500);
	await page.reload();
	await page.locator('.w strong', { hasText: 'Ktoś prawdopodobnie teraz ogląda' }).waitFor();
	await shot('7-machine', true);
	await page.locator('button', { hasText: 'Uruchom serwer ponownie' }).first().click();
	await open.locator('.w strong', { hasText: 'Ktoś prawdopodobnie teraz ogląda' }).waitFor();
	await shot('7-restart');
	await phone();
	await fits('restart dialog on a phone');
	await shot('7-restart-phone');
	await desk();

	// English and light.
	await page.request.post(base + '/api/mode', { data: { theme: 'light' } });
	await ctx.addCookies([{ name: 'lmp_lang', value: 'en', url: base }]);
	set({ running: false, stubborn: true });
	await diag();
	await page.locator('.rp button', { hasText: 'Start the server' }).first().click();
	await open.locator('h3', { hasText: 'What the panel will do' }).waitFor();
	await shot('8-english-light');
	await open.locator('button.primary').click();
	await page.locator('.done').filter({ hasText: /It did not help/ }).waitFor({ timeout: 70000 });
	await shot('8-did-not-help', true);

	// Diagnostyka opened from another tab shows its list and then stays quiet: its own check of the machine
	// used to tell the page to reload, which checked again, without end.
	await page.goto(base + '/maszyna');
	let reloads = 0;
	page.on('request', (r) => void (r.url().includes('/maszyna/diagnostyka/__data.json') && reloads++));
	await page.locator('a[href="/maszyna/diagnostyka"]').first().click();
	await page.locator('.rp button').first().waitFor();
	await page.waitForTimeout(4000);
	assert.ok(reloads <= 4, `Diagnostyka asked for its data ${reloads} times in a few seconds`);

	assert.deepEqual(errors, [], 'no errors in the browser');
	await browser.close();
	console.log(`repair: OK, screenshots in ${outDir}/`);
} finally {
	for (const p of procs) p.kill('SIGKILL');
	rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
