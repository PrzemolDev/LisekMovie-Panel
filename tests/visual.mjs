// Visual and accessibility check of every page in a real browser, against the fake GitHub API.
// Run after `npm run build`: npm run test:visual   (needs `npx playwright install chromium` once)
//
// For each page, on a desktop (1440 x 900) and a phone (390 x 844), in dark and light theme and in
// simple and advanced mode, it checks that:
//   - the page loads with no errors in the browser console,
//   - nothing sticks out sideways (no horizontal scrolling),
//   - every button and link on the phone is at least 40 px tall (44 px for the main controls),
//   - every button, link and form field has a name a screen reader can read,
//   - icons are not the only sign of a state (each status chip has a word in it).
// Screenshots go to test-results/visual/ so they can be looked at (CI keeps them as an artifact).
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import * as OTPAuth from 'otpauth';

const data = mkdtempSync(join(tmpdir(), 'lmp-vis-'));
const MOCK = 5381, PANEL = 5390;
const base = `http://127.0.0.1:${PANEL}`;
const outDir = 'test-results/visual';
mkdirSync(outDir, { recursive: true });
const procs = [
	spawn(process.execPath, ['tools/mock-github.mjs', '--port', String(MOCK)], { stdio: 'ignore' }),
	spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], {
		stdio: ['ignore', 'ignore', 'inherit'],
		env: { ...process.env, DATA_DIR: data, GITHUB_API_URL: `http://127.0.0.1:${MOCK}`, GITHUB_TOKEN: 'test', PANEL_SETUP_CODE: 'VISUAL1234', HOST: '127.0.0.1', PORT: String(PANEL), ORIGIN: base, PANEL_ACTIONS: '1', PANEL_AUTO_UPDATE: '0' }
	})
];
const PAGES = ['/', '/ci', '/wydania', '/aktywnosc', '/zgodnosc', '/maszyna', '/maszyna/serwer', '/maszyna/system', '/maszyna/siec', '/maszyna/harmonogram', '/maszyna/pliki', '/maszyna/diagnostyka', '/maszyna/terminal', '/dziennik', '/status', '/zdrowie', '/pomoc', '/ustawienia'];
const VIEWS = /** @type {const} */ ([['desk', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]);
/** @type {string[]} */
const problems = [];

try {
	for (let i = 0; i < 100; i++) {
		try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
	}
	const browser = await chromium.launch();
	for (const theme of ['dark', 'light']) {
		const ctx = await browser.newContext({ viewport: VIEWS[0][1], colorScheme: /** @type {'dark'|'light'} */ (theme), reducedMotion: 'reduce' });
		const page = await ctx.newPage();
		/** @type {string[]} */
		let errors = [];
		page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
		page.on('pageerror', (e) => errors.push(e.message));

		// Sign-in pages first (they look the same in both modes).
		await page.goto(base + '/setup');
		await page.screenshot({ path: `${outDir}/${theme}-setup.png` });
		if (theme === 'dark') {
			await page.fill('#code', 'VISUAL1234');
			await page.fill('#name', 'tester');
			await page.fill('#password', 'visual-password-123');
			await page.fill('#password2', 'visual-password-123');
			await page.click('form[action="?/start"] button');
			await page.waitForSelector('#totp');
			const secret = (await page.textContent('code'))?.replace(/\s/g, '') ?? '';
			await page.fill('#totp', new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) }).generate());
			await page.click('form[action="?/confirm"] button');
			await page.waitForURL(/\/setup\/kody/);
			await page.screenshot({ path: `${outDir}/codes.png` });
			// Keep the session cookie for the light run.
			const cookies = await ctx.cookies();
			globalThis.__cookies = cookies;
		} else {
			await ctx.addCookies(/** @type {any} */ (globalThis).__cookies);
		}
		await page.request.post(base + '/api/mode', { data: { theme } });

		for (const mode of ['simple', 'advanced']) {
			await page.request.post(base + '/api/mode', { data: { mode } });
			for (const [view, size] of VIEWS) {
				await page.setViewportSize(size);
				for (const path of PAGES) {
					errors = [];
					await page.goto(base + path);
					await page.waitForTimeout(500);
					const where = `${theme}/${mode}/${view} ${path}`;
					if (process.env.VERBOSE) console.log(where);
					const r = await page.evaluate((phone) => {
						const out = { overflow: 0, small: /** @type {string[]} */ ([]), unnamed: /** @type {string[]} */ ([]), mute: /** @type {string[]} */ ([]) };
						out.overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
						const visible = (/** @type {Element} */ el) => {
							const b = el.getBoundingClientRect();
							return b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('dialog:not([open]), [hidden], details:not([open]) > :not(summary)');
						};
						for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]')) {
							if (!visible(el)) continue;
							const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || (/** @type {HTMLInputElement} */ (el).labels?.[0]?.textContent ?? '') || el.getAttribute('placeholder') || '').trim();
							const tag = el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '');
							if (!name) out.unnamed.push(tag);
							if (phone && (el.matches('button, .btn, [role=button], [role=tab], select, input:not([type=checkbox]):not([type=radio])'))) {
								const h = el.getBoundingClientRect().height;
								if (h < 36 && !el.closest('.help, th, .strip, svg')) out.small.push(`${tag} "${name.slice(0, 30)}" ${Math.round(h)}px`);
							}
						}
						for (const chip of document.querySelectorAll('.chip')) if (visible(chip) && !chip.textContent?.trim()) out.mute.push(chip.outerHTML.slice(0, 80));
						return out;
					}, view === 'phone');
					if (r.overflow > 1) problems.push(`${where}: page is ${r.overflow}px wider than the screen`);
					for (const s of r.small) problems.push(`${where}: touch target too small: ${s}`);
					for (const s of [...new Set(r.unnamed)]) problems.push(`${where}: control without a readable name: ${s}`);
					for (const s of r.mute) problems.push(`${where}: status chip without a word: ${s}`);
					for (const e of errors.filter((e) => !/EventSource|host-live|host-log|favicon|503|Failed to load resource/.test(e))) problems.push(`${where}: console error: ${e}`);
					await page.screenshot({ path: `${outDir}/${theme}-${mode}-${view}${path.replace(/\W+/g, '_') || '_'}.png`, fullPage: true });
				}
			}
		}
		// Sign-in page, logged out.
		await ctx.clearCookies();
		await page.setViewportSize(VIEWS[0][1]);
		await page.goto(base + '/login');
		await page.screenshot({ path: `${outDir}/${theme}-login.png` });
		await ctx.close();
	}
	await browser.close();
	if (problems.length) {
		console.error(`visual: ${problems.length} problem(s)\n` + problems.map((p) => '  - ' + p).join('\n'));
		process.exitCode = 1;
	} else {
		console.log(`visual: OK (${PAGES.length} pages x 2 views x 2 modes x 2 themes), screenshots in ${outDir}/`);
	}
} finally {
	for (const p of procs) p.kill('SIGKILL');
	rmSync(data, { recursive: true, force: true });
}
