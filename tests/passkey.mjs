// Easy sign-in, end to end in a real browser with a virtual passkey authenticator (Chromium WebAuthn emulation):
//   - first account created with a passkey (no password, no 2FA), signing out and in again with the passkey,
//   - an invite as a link and a QR code, a second person joining with password + 2FA through that link,
//   - "remember this computer": the next sign-in needs only the password,
//   - adding a passkey to a password account (confirmed with the 2FA code),
//   - a dangerous action (change of role) confirmed with a passkey instead of a 2FA code, by a person who has
//     only passkeys and by one who has both,
//   - a second passkey, confirmed with the first one.
// Run after `npm run build`: npm run test:passkey
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import * as OTPAuth from 'otpauth';

const data = mkdtempSync(join(tmpdir(), 'lmp-pk-'));
const MOCK = 5481, PANEL = 5490;
// Passkeys need a host name (not an IP address) in a secure context: http://localhost is one.
const base = `http://localhost:${PANEL}`;
const procs = [
	spawn(process.execPath, ['tools/mock-github.mjs', '--port', String(MOCK)], { stdio: 'ignore' }),
	spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], {
		stdio: ['ignore', 'ignore', 'inherit'],
		env: { ...process.env, DATA_DIR: data, GITHUB_API_URL: `http://127.0.0.1:${MOCK}`, GITHUB_TOKEN: 'test', PANEL_SETUP_CODE: 'PASSKEY123', HOST: '127.0.0.1', PORT: String(PANEL), ORIGIN: base, PANEL_AUTO_UPDATE: '0' }
	})
];

/** A browser context with its own virtual authenticator (like a laptop with Windows Hello). @param {import('playwright').Browser} browser */
async function person(browser) {
	const ctx = await browser.newContext({ locale: 'pl-PL' });
	const page = await ctx.newPage();
	const cdp = await ctx.newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
	});
	/** @type {string[]} */
	const errors = [];
	page.on('pageerror', (e) => errors.push(e.message));
	pages.push(page);
	return { ctx, page, cdp, errors };
}

const step = (/** @type {string} */ m) => process.env.VERBOSE && console.log('passkey:', m);
/** @type {import('playwright').Browser|null} */
let browserRef = null;
/** @type {import('playwright').Page[]} */
const pages = [];
const totpNow = (/** @type {string} */ secret) => new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) }).generate();

try {
	for (let i = 0; i < 100; i++) {
		try { await fetch(`http://127.0.0.1:${PANEL}/login`); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
	}
	step('server up');
	const browser = await chromium.launch();
	browserRef = browser;

	step('1');
	// 1. First account with a passkey.
	const owner = await person(browser);
	let p = owner.page;
	await p.goto(base + '/setup');
	await p.fill('#code', 'PASSKEY123');
	await p.fill('#name', 'owner');
	assert.ok(await p.isChecked('input[name=how][value=passkey]'), 'passkey is the default where the browser supports it');
	await p.click('button.primary:has-text("Utwórz konto z kluczem")');
	await p.waitForURL(/\/ustawienia/, { timeout: 15000 });
	await p.waitForSelector('#konto .keys > li');
	assert.equal(await p.locator('#konto .keys > li').count(), 1, 'the new passkey is listed in Settings');
	assert.ok(await p.isVisible('text=To konto loguje się tylko kluczami dostępu'), 'passkey-only account: no password');

	step('2');
	// 2. Sign out and in again with the passkey.
	await p.goto(base + '/login').catch(() => {});
	await p.request.post(base + '/logout', { form: {}, headers: { Origin: base } });
	await p.goto(base + '/login');
	await p.click('button:has-text("Zaloguj kluczem dostępu")');
	await p.waitForURL((u) => u.pathname === '/', { timeout: 15000 });

	step('3');
	// 3. Invite as a link + QR code.
	await p.goto(base + '/ustawienia?zakladka=osoby');
	await p.click('button:has-text("Zaproś osobę")');
	await p.selectOption('#inv-role', 'viewer');
	// Making an invite asks for a second check: refused without it, made after the passkey.
	const plain = await p.request.post(base + '/ustawienia?/invite', { form: { role: 'admin' }, headers: { Origin: base, accept: 'text/html' } });
	assert.equal(plain.status(), 403, 'no invite without a second check');
	await p.click('.invite button:has-text("Potwierdź kluczem dostępu")');
	await p.waitForSelector('.invl .qr svg');
	const link = (await p.textContent('.lnk'))?.trim() ?? '';
	assert.match(link, /\/setup\?zaproszenie=[A-Z0-9-]{14}$/, 'invite link carries the code');

	step('4');
	// 4. A second person joins through the link with password + 2FA, and asks to be remembered.
	const guest = await person(browser);
	let g = guest.page;
	await g.goto(link.replace(/^http:\/\/[^/]+/, base));
	assert.match(await g.inputValue('#code'), /^[A-Z0-9-]{14}$/, 'the code is filled in from the link');
	await g.fill('#name', 'guest');
	await g.check('input[name=how][value=password]');
	await g.fill('#password', 'rower-kakao-lampa-91');
	await g.fill('#password2', 'rower-kakao-lampa-91');
	await g.click('button.primary:has-text("Dalej")');
	await g.waitForSelector('#totp');
	const secret = (await g.textContent('code'))?.replace(/\s/g, '') ?? '';
	await g.fill('#totp', totpNow(secret));
	await g.click('form[action="?/confirm"] button');
	await g.waitForURL(/\/setup\/kody/);
	await g.request.post(base + '/logout', { form: {}, headers: { Origin: base } });
	await g.goto(base + '/login');
	await g.fill('#name', 'guest');
	await g.fill('#password', 'rower-kakao-lampa-91');
	await new Promise((r) => setTimeout(r, 31000)); // a 2FA code works once: wait for the next one
	await g.fill('#code', totpNow(secret));
	await g.check('input[name=remember]');
	await g.click('form button.primary');
	await g.waitForURL((u) => u.pathname === '/');

	step('5');
	// 5. Remembered computer: password only.
	await g.request.post(base + '/logout', { form: {}, headers: { Origin: base } });
	await g.goto(base + '/login');
	assert.equal(await g.inputValue('#name'), 'guest', 'the remembered name is filled in');
	assert.equal(await g.locator('#code').count(), 0, 'no 2FA field on a remembered computer');
	await g.fill('#password', 'rower-kakao-lampa-91');
	// The page must start to listen for news by itself, without a reload.
	const listens = g.waitForRequest((r) => r.url().endsWith('/api/events'), { timeout: 10000 });
	await g.click('form button.primary');
	await g.waitForURL((u) => u.pathname === '/');
	await listens;
	await g.goto(base + '/ustawienia?zakladka=konto');
	assert.equal(await g.locator('.card:has-text("Zapamiętane komputery") .keys > li').count(), 1, 'the device is listed');

	step('6');
	// 6. The guest adds a passkey, confirmed with a 2FA code.
	await new Promise((r) => setTimeout(r, 31000));
	await g.click('button:has-text("Dodaj klucz")');
	await g.fill('.addkey input[name=totp]', totpNow(secret));
	await g.click('button:has-text("Dodaj klucz dostępu")');
	await g.waitForSelector('.card:has-text("Klucze dostępu") .keys > li', { timeout: 15000 });

	step('7');
	// 7. The owner (no 2FA) changes the guest's role, confirming with the passkey.
	await p.goto(base + '/ustawienia?zakladka=osoby');
	/** Change a role with a passkey and wait until the table shows it. @param {import('playwright').Page} pg @param {string} who @param {string} role */
	const setRole = async (pg, who, role) => {
		const row = pg.locator(`[data-person="${who}"]`);
		await row.locator('button', { hasText: 'Zmień rolę' }).first().click();
		await pg.locator('dialog[open] label', { hasText: role }).click();
		await pg.locator('dialog[open] button', { hasText: /potwierdź kluczem dostępu/i }).click();
		await row.locator('.t', { hasText: role.toLowerCase() }).waitFor({ timeout: 15000 });
	};
	await setRole(p, 'guest', 'Operator');
	await setRole(p, 'guest', 'Administrator');

	step('8');
	// 8. The guest has a 2FA code and a passkey: the passkey is enough, the code field stays empty.
	await g.goto(base + '/ustawienia?zakladka=osoby');
	await setRole(g, 'owner', 'Operator');

	step('8b');
	// 8b. The guest sees both devices, moves the 2FA codes to another phone and is signed out everywhere by the change.
	await g.goto(base + '/ustawienia?zakladka=konto');
	await g.click('button:has-text("Przenieś na inny telefon")');
	await g.locator('#konto .inner button', { hasText: 'potwierdź kluczem dostępu' }).click();
	const moved = (await g.locator('.qrs code').textContent({ timeout: 15000 }))?.replace(/\s/g, '') ?? '';
	assert.ok(moved && moved !== secret, 'a new secret');
	await g.fill('input[name=code]', '000000');
	await g.click('button:has-text("Gotowe, używaj nowego telefonu")');
	await g.waitForSelector('#konto .err');
	await g.fill('input[name=code]', totpNow(moved));
	await g.click('button:has-text("Gotowe, używaj nowego telefonu")');
	await g.waitForSelector('.qrs', { state: 'detached' });
	assert.equal(await g.locator('.card:has-text("Zapamiętane komputery") .keys > li').count(), 0, 'remembered computers are forgotten');

	step('9');
	// 9. A second passkey for an account that has only passkeys, confirmed with the first one.
	await owner.cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: { protocol: 'ctap2', transport: 'usb', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true }
	});
	await p.goto(base + '/ustawienia?zakladka=konto');
	await p.click('button:has-text("Dodaj klucz")');
	await p.click('.addkey button:has-text("Potwierdź kluczem dostępu")');
	await p.waitForFunction(() => document.querySelectorAll('#konto .keys > li').length === 2, null, { timeout: 15000 });

	assert.deepEqual([...owner.errors, ...guest.errors], [], 'no errors in the browser');
	await browser.close();
	console.log('passkey: OK');
} catch (e) {
	console.error('passkey: FAILED', e);
	process.exitCode = 1;
	for (const [i, pg] of pages.entries()) await pg.screenshot({ path: `test-results/passkey-fail-${i}.png`, fullPage: true }).catch(() => {});
} finally {
	await browserRef?.close().catch(() => {});
	for (const c of procs) c.kill('SIGKILL'); // an open live stream would keep the panel running
	rmSync(data, { recursive: true, force: true });
	process.exit(process.exitCode ?? 0); // Playwright's request contexts can keep the process alive
}
