// The whole way in a real browser and with the real start script: make a copy, change something, bring the copy
// back (the panel starts again by itself), save the file for another computer and load it on a new, empty panel.
// Run after `npm run build`: npm run test:backups   (needs `npx playwright install chromium` once)
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import * as OTPAuth from 'otpauth';

const top = mkdtempSync(join(tmpdir(), 'lmp-move-'));
const MOCK = 5481, FILE_PW = 'rower-kakao-lampa-91', PW = 'visual-password-123';
/** @type {import('node:child_process').ChildProcess[]} */
const procs = [spawn(process.execPath, ['tools/mock-github.mjs', '--port', String(MOCK)], { stdio: 'ignore' })];

/** A panel folder as on someone's computer, started by scripts/panel.mjs. @param {string} name @param {number} port @param {string} env */
function computer(name, port, env) {
	const dir = join(top, name);
	mkdirSync(dir);
	for (const f of ['scripts', 'src', 'package.json', 'package-lock.json', 'vite.config.js', '.env.example', 'build']) cpSync(f, join(dir, f), { recursive: true });
	symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'junction');
	const old = new Date(Date.now() - 864e5);
	utimesSync(join(dir, 'package-lock.json'), old, old);
	utimesSync(join(dir, 'build/index.js'), new Date(Date.now() + 5000), new Date(Date.now() + 5000));
	writeFileSync(join(dir, '.env'), `PORT=${port}\n${env}`);
	const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GITHUB|PANEL|LISEK|PORT|ORIGIN|DATA_DIR)/.test(k)));
	const p = spawn(process.execPath, ['scripts/panel.mjs'], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'], env: { ...clean, GITHUB_API_URL: `http://127.0.0.1:${MOCK}`, PANEL_NO_BROWSER: '1' } });
	let log = '';
	p.stdout?.on('data', (d) => (log += d));
	procs.push(p);
	return { dir, base: `http://localhost:${port}`, log: () => log };
}
const up = async (/** @type {string} */ base) => {
	for (let i = 0; i < 150; i++) {
		if (await fetch(base + '/login').then((r) => r.status < 500, () => false)) return;
		await new Promise((r) => setTimeout(r, 200));
	}
	throw new Error('the panel did not start: ' + base);
};
const setupCode = (/** @type {string} */ dir) => /panelu: (\w+)/.exec(readFileSync(join(dir, 'data/KOD-PIERWSZEGO-URUCHOMIENIA.txt'), 'utf8'))?.[1] ?? '';

try {
	const a = computer('old', 5491, 'GITHUB_TOKEN=old-token\nPANEL_STATUS_TITLE="Mój serwer"\n');
	const b = computer('new', 5492, 'GITHUB_TOKEN=\n');
	await Promise.all([up(a.base), up(b.base)]);
	const browser = await chromium.launch();
	const ctx = await browser.newContext({ locale: 'pl-PL', acceptDownloads: true });
	const page = await ctx.newPage();
	page.setDefaultTimeout(15000);

	await page.goto(a.base + '/setup');
	await page.fill('#code', setupCode(a.dir));
	await page.fill('#name', 'tester');
	await page.check('input[name=how][value=password]');
	await page.fill('#password', PW);
	await page.fill('#password2', PW);
	await page.click('form[action="?/start"] button');
	await page.waitForSelector('#totp');
	const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32((await page.textContent('code'))?.replace(/\s/g, '') ?? '') });
	/** A code works once and the panel takes the previous, present and next one: use them in turn, so there is less waiting. */
	let step = 0;
	const code = async () => {
		const now = Math.floor(Date.now() / 30000);
		// the previous code only when it will not run out before the form is sent
		step = Math.max(step + 1, Date.now() % 30000 < 20000 ? now - 1 : now);
		if (step > now + 1) await new Promise((r) => setTimeout(r, (step - 1) * 30000 - Date.now() + 200));
		return totp.generate({ timestamp: step * 30000 });
	};
	await page.fill('#totp', await code());
	await page.click('form[action="?/confirm"] button');
	await page.waitForURL(/\/setup\/kody/);
	const atCopy = step;

	// A copy, then a change, then back.
	await page.goto(a.base + '/ustawienia?zakladka=kopie');
	await page.click('text=Zrób kopię teraz');
	await page.waitForSelector('text=zrobiona ręcznie');
	await page.goto(a.base + '/ustawienia?zakladka=zaawansowane');
	await page.fill('#pollSeconds', '777');
	await page.click('text=Zapisz ustawienia');
	await page.waitForSelector('text=Zapisano ustawienia.');
	await page.goto(a.base + '/ustawienia?zakladka=kopie');
	await page.locator('#kopie li', { hasText: 'zrobiona ręcznie' }).getByRole('button', { name: 'Przywróć' }).click();
	await page.fill('dialog[open] input[name=totp]', '000000');
	await page.click('dialog[open] .row button:last-child');
	await page.waitForSelector('#kopie .err');
	assert.ok(!existsSync(join(a.dir, 'data/restore')), 'a wrong code prepares nothing');
	await page.locator('#kopie li', { hasText: 'zrobiona ręcznie' }).getByRole('button', { name: 'Przywróć' }).click();
	await page.fill('dialog[open] input[name=totp]', await code());
	await page.click('dialog[open] .row button:last-child');
	await page.waitForURL(/\/login/);
	const signIn = async (/** @type {string} */ base) => {
		await page.goto(base + '/login');
		await page.fill('#name', 'tester');
		await page.fill('#password', PW);
		await page.fill('#code', await code());
		await page.locator('form:has(#password) button.primary').click();
		await page.waitForURL((u) => u.pathname === '/');
	};
	step = atCopy; // the copy does not know about the codes used after it
	await signIn(a.base);
	await page.goto(a.base + '/ustawienia?zakladka=zaawansowane');
	assert.notEqual(await page.inputValue('#pollSeconds'), '777', 'the change is gone after going back');
	await page.goto(a.base + '/ustawienia?zakladka=kopie');
	await page.waitForSelector('text=przed przywróceniem');

	// The file for another computer.
	await page.click('text=Zapisz plik do przeniesienia');
	await page.fill('#fp1', FILE_PW);
	await page.fill('#fp2', FILE_PW);
	await page.fill('#kopie .pair input[name=totp]', await code());
	const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Zapisz plik', exact: true }).click()]);
	const file = join(top, dl.suggestedFilename());
	await dl.saveAs(file);
	assert.match(file, /\.lmpanel$/);

	// A new, empty panel takes it instead of making an account.
	await page.goto(b.base + '/setup');
	await page.click('text=Mam plik z panelu na innym komputerze');
	await page.fill('#icode', setupCode(b.dir));
	await page.setInputFiles('#ifile', file);
	await page.fill('#ipw', FILE_PW);
	await page.click('text=Wczytaj dane');
	await page.waitForURL(/\/login/);
	await signIn(b.base);
	const env = readFileSync(join(b.dir, '.env'), 'utf8');
	assert.match(env, /^PORT=5492$/m, "this computer's own port stays");
	assert.match(env, /^GITHUB_TOKEN=old-token$/m);
	await page.goto(b.base + '/ustawienia?zakladka=repozytoria');
	await page.waitForSelector('text=wartość nigdy nie jest pokazywana');
	assert.ok(!existsSync(join(b.dir, 'data/KOD-PIERWSZEGO-URUCHOMIENIA.txt')));
	await browser.close();
	console.log('backups: OK');
} catch (e) {
	console.error(e);
	process.exitCode = 1;
} finally {
	await Promise.all(procs.map((p) => p.exitCode !== null ? null : new Promise((res) => { p.once('exit', res); p.kill('SIGTERM'); setTimeout(() => p.kill('SIGKILL'), 6000).unref(); })));
	rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(process.exitCode ?? 0);
