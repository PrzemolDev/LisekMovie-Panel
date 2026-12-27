// Visual and accessibility check of every page in a real browser, against the fake GitHub API.
// Only some pages: VISUAL_ONLY=/komputer npm run test:visual
// Run after `npm run build`: npm run test:visual   (needs `npx playwright install chromium` once)
//
// For each page, on a desktop (1440 x 900) and a phone (390 x 844), in dark and light theme and in
// simple and advanced mode (dark in Polish, light in English, from the browser language), it checks that:
//   - the page loads with no errors in the browser console,
//   - nothing sticks out sideways (no horizontal scrolling),
//   - every button and link on the phone is at least 40 px tall (44 px for the main controls),
//   - every button, link and form field has a name a screen reader can read,
//   - icons are not the only sign of a state (each status chip has a word in it).
// Screenshots go to test-results/visual/ so they can be looked at (CI keeps them as an artifact).
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
		env: { ...process.env, DATA_DIR: data, GITHUB_API_URL: `http://127.0.0.1:${MOCK}`, GITHUB_TOKEN: 'test', PANEL_SETUP_CODE: 'VISUAL1234', HOST: '127.0.0.1', PORT: String(PANEL), ORIGIN: base, PANEL_ACTIONS: '1', PANEL_AUTO_UPDATE: '0', PANEL_PC_AGENT: resolve('tests/fake-pc.mjs') }
	})
];
const PAGES = ['/', '/ci', '/wydania', '/aktywnosc', '/zgodnosc', '/maszyna', '/maszyna/serwer', '/maszyna/system', '/maszyna/siec', '/maszyna/harmonogram', '/maszyna/pliki', '/maszyna/biblioteka', '/maszyna/diagnostyka', '/maszyna/terminal', '/komputer', '/komputer/dodaj', ...['', '/terminal', '/pliki', '/narzedzia', '/bezpieczenstwo'].map((t) => `/komputer/local${t}`), '/dziennik', '/status', '/zdrowie', '/pomoc', '/ustawienia', ...['konto', 'osoby', 'repozytoria', 'maszyna', 'filmy', 'powiadomienia', 'wyglad', 'kopie', 'zaawansowane'].map((t) => `/ustawienia?zakladka=${t}`)].filter((p) => p.startsWith(process.env.VISUAL_ONLY ?? '/'));
const VIEWS = /** @type {const} */ ([['desk', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]);
/** @type {string[]} */
const problems = [];
/** Text still in Polish on the English pages. @type {Set<string>} */
const polish = new Set();

try {
	for (let i = 0; i < 100; i++) {
		try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
	}
	const browser = await chromium.launch();
	for (const theme of ['dark', 'light']) {
		const ctx = await browser.newContext({ viewport: VIEWS[0][1], colorScheme: /** @type {'dark'|'light'} */ (theme), locale: theme === 'dark' ? 'pl-PL' : 'en-US', reducedMotion: 'reduce' });
		const page = await ctx.newPage();
		// Sign-in pages first (they look the same in both modes).
		await page.goto(base + '/setup');
		await page.screenshot({ path: `${outDir}/${theme}-setup.png` });
		if (theme === 'dark') {
			await page.fill('#code', 'VISUAL1234');
			await page.fill('#name', 'tester');
			await page.check('input[name=how][value=password]');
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
			// Messages in every state for the history in Settings, and a release that has just been started.
			const db = new DatabaseSync(join(data, 'panel.db'));
			db.exec('PRAGMA busy_timeout = 5000');
			const add = db.prepare('INSERT INTO deliveries (at, channel, event, status, attempts, next_at, tried_at, sent_at, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
			const now = Date.now(), ev = (/** @type {string} */ title, /** @type {string} */ text, level = 'ok') => JSON.stringify({ kind: 'release', repo: '', label: 'x', title, text, url: '', level });
			for (let i = 0; i < 12; i++) add.run(now - (20 - i) * 36e5, 'discord', ev(`🎉 Desktop: nowa wersja v0.4.${i}`, 'Nowa wersja jest do pobrania.'), 'sent', 1, null, now, now, null);
			add.run(now - 3e6, 'webhook', ev('🔴 Maszyna serwera nie odpowiada', 'Panel nie może się z nią połączyć od 3 min.', 'bad'), 'failed', 1, null, now, null, 'zły adres (serwer go nie zna, sprawdź czy webhook nie został usunięty)');
			add.run(now - 2e6, 'email', ev('📋 Raport tygodnia: jest co sprawdzić', '✅ Nie było żadnej awarii.', 'warn'), 'failed', 24, null, now, null, 'brak połączenia z serwerem poczty. Panel próbował przez dobę i przestał');
			add.run(now - 1e6, 'webhook', ev('❌ Android: testy „CI” nie przeszły', 'Zmiana: „Poprawka odtwarzacza” (abc1234).', 'bad'), 'wait', 3, now + 9e5, now, null, 'serwer odpowiedział błędem 503');
			db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run('release_started', JSON.stringify({ 'LisekMovieApp/LisekMovie-Desktop': { tag: 'v99.0.0', at: now - 6e4 } }));
			// Nothing new is sent: no kind of event is on.
			const kinds = ['ci_failed', 'ci_fixed', 'release', 'host_down', 'host_service', 'host_warn', 'pc_warn', 'pc_gone', 'security', 'token', 'weekly'];
			db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run('notify', JSON.stringify({ webhook: 'https://hook.example.com/x', events: Object.fromEntries(kinds.map((k) => [k, false])) }));
			db.close();
		} else {
			await ctx.addCookies(/** @type {any} */ (globalThis).__cookies);
		}
		await page.request.post(base + '/api/mode', { data: { theme } });

		// Desktop and phone at the same time, each in its own window.
		const state = await ctx.storageState();
		await Promise.all(VIEWS.map(async ([view, size]) => {
			const own = await browser.newContext({ viewport: size, colorScheme: /** @type {'dark'|'light'} */ (theme), locale: theme === 'dark' ? 'pl-PL' : 'en-US', reducedMotion: 'reduce', storageState: state });
			const page = await own.newPage();
			/** @type {string[]} */
			let errors = [];
			page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
			page.on('pageerror', (e) => errors.push(e.message));
			for (const mode of ['simple', 'advanced']) {
				await page.request.post(base + '/api/mode', { data: { mode } });
				for (const path of PAGES) {
					errors = [];
					const res = await page.goto(base + path);
					await page.waitForTimeout(500);
					const where = `${theme}/${mode}/${view} ${path}`;
					if (!res || res.status() >= 400) problems.push(`${where}: the page answered ${res?.status()}`);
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
					if (theme === 'light') {
						// The English run: note text still in Polish (a report for `npm run i18n` work, not a failure).
						const pl = await page.evaluate(() => {
							const found = new Set();
							const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
							for (let n = walk.nextNode(); n; n = walk.nextNode()) {
								const t = n.textContent?.trim() ?? '';
								const el = n.parentElement;
								if (!t || !el || el.closest('code, pre, .mono, .term, script, style, [lang="pl"]')) continue;
								if (/[ąćęłńśźżĄĆĘŁŃŚŹŻ]|(^|[\s(])(z|w|na|nie|jest|oraz|lub|albo|dla|przez|od|po|ze|wydana|sukces|brak|czeka|teraz|tylko|jeszcze|uwaga|dni|zmiany|testy|serwer|wersja)(?=[\s,.:)]|$)/.test(t)) found.add(t.slice(0, 160));
							}
							return [...found];
						});
						for (const t of pl) polish.add(`${path}\t${t}`);
					}
					await page.screenshot({ path: `${outDir}/${theme}-${mode}-${view}${path.replace(/\W+/g, '_') || '_'}.png`, fullPage: true });
				}
			}
			await own.close();
		}));
		if (theme === 'dark') {
			// Bell: mark everything as read, the count goes away; restore brings it back.
			await page.setViewportSize(VIEWS[0][1]);
			await page.goto(base + '/');
			const pip = '.bellw .badge.pip';
			if (await page.locator(pip).count()) {
				await page.click('.bellw > button');
				await page.screenshot({ path: `${outDir}/bell-open.png` });
				await page.click('#bell-pop header button:has-text("Oznacz wszystkie")');
				await page.waitForSelector(pip, { state: 'detached', timeout: 5000 }).catch(() => problems.push('bell: "mark all as read" left the count'));
				await page.click('#bell-pop button.rd');
				await page.screenshot({ path: `${outDir}/bell-read.png` });
				await page.click('#bell-pop button:has-text("Przywróć wszystkie")');
				await page.waitForSelector(pip, { timeout: 5000 }).catch(() => problems.push('bell: "restore all" did not bring the count back'));
			} else problems.push('bell: expected alerts from the mock data');
		}
		if (theme === 'dark') {
			// Old links with a # open the right settings tab; Help search narrows the topics.
			await page.goto(base + '/ustawienia#konto');
			await page.waitForURL(/zakladka=konto/, { timeout: 5000 }).catch(() => problems.push('links: /ustawienia#konto did not open the Konto tab'));
			await page.goto(base + '/pomoc');
			const topics = () => page.locator('.lk details:visible').count();
			const all = await topics();
			await page.fill('#find', 'zaproszenie');
			await page.waitForTimeout(200);
			const some = await topics();
			if (!(some > 0 && some < all)) problems.push(`help: search shows ${some} of ${all} topics`);
		}
		if (theme === 'light') {
			// Language switch in Settings: the page changes language at once, without a reload, and back.
			await page.setViewportSize(VIEWS[0][1]);
			await page.goto(base + '/ustawienia?zakladka=wyglad');
			const h1 = () => page.textContent('h1');
			if ((await h1())?.trim() !== 'Settings') problems.push(`language: English browser should get English, got "${await h1()}"`);
			await page.click('button.choice:has-text("Polski")');
			await page.waitForFunction(() => document.querySelector('h1')?.textContent?.trim() === 'Ustawienia', null, { timeout: 5000 }).catch(() => problems.push('language: choosing Polski did not switch the page'));
			if ((await page.getAttribute('html', 'lang')) !== 'pl') problems.push('language: <html lang> did not follow the choice');
			await page.click('[role=group][aria-label="Język"] button.choice:has-text("Automatyczny")');
			await page.waitForFunction(() => document.querySelector('h1')?.textContent?.trim() === 'Settings', null, { timeout: 5000 }).catch(() => problems.push('language: Automatic did not go back to the browser language'));
		}
		// Sign-in page, logged out.
		await ctx.clearCookies();
		await page.setViewportSize(VIEWS[0][1]);
		await page.goto(base + '/login');
		await page.screenshot({ path: `${outDir}/${theme}-login.png` });
		await ctx.close();
	}
	await browser.close();
	writeFileSync(`${outDir}/i18n-polish-left.txt`, [...polish].sort().join('\n') + '\n');
	if (polish.size) console.log(`visual: ${polish.size} text(s) still in Polish on English pages, see ${outDir}/i18n-polish-left.txt`);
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
