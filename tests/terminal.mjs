// The browser terminal end to end: the built panel opens the real machine-side script
// (deploy/host-agent/lisek-terminal.sh) with a real bash in a real terminal, and a person who has never used one
// clicks through it. Only the network is missing: a small script named "ssh" stands in for it.
// Run after `npm run build`: npm run test:terminal   (Linux, needs python3 for the pseudo-terminal)
// Screenshots go to test-results/terminal/.
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import * as OTPAuth from 'otpauth';
import { DatabaseSync } from 'node:sqlite';

const dir = mkdtempSync(join(tmpdir(), 'lmp-terminal-'));
const MOCK = 5781, PANEL = 5790;
const base = `http://localhost:${PANEL}`; // a passkey needs a host name, not an IP address
const outDir = 'test-results/terminal';
mkdirSync(outDir, { recursive: true });
const data = join(dir, 'data'), home = join(dir, 'home'), bin = join(dir, 'bin');
for (const d of [data, home, bin, join(home, 'Moje filmy')]) mkdirSync(d);
writeFileSync(join(data, 'host_key'), 'x');
writeFileSync(join(data, 'host_term_key'), 'x');
writeFileSync(join(home, '.bash_profile'), "PS1='lisek@media-server:\\w\\$ '\nexport PATH=" + JSON.stringify(bin) + ':$PATH\n');
// A sudo that asks for a password the way the real one does, and refuses the first try.
writeFileSync(join(bin, 'sudo'), '#!/usr/bin/env bash\nfor i in 1 2 3; do read -rsp "[sudo] password for lisek: " p; echo; [ "$p" = dobre-haslo ] && break; echo "Sorry, try again."; done\n[ "$1 $2" = "apt upgrade" ] && { read -rp "Do you want to continue? [Y/n] " a; echo "answer: $a"; exit; }\necho "ran: $*"\n');
// Commands whose output depends on the computer the test runs on.
writeFileSync(join(bin, 'df'), "#!/usr/bin/env bash\nprintf 'Filesystem      Size  Used Avail Use%% Mounted on\\n/dev/sda2       234G   88G  135G  40%% /\\n/dev/sdb1       3.6T  2.1T  1.4T  61%% /srv/media\\n'\n");
writeFileSync(join(bin, 'ssh'), `#!/usr/bin/env bash
last="\${@: -1}"
case "$last" in
	term*) export HOME=${JSON.stringify(home)} SSH_ORIGINAL_COMMAND="$last" SSH_CLIENT="192.168.1.10 1 2"
		exec python3 -c 'import pty,sys; pty.spawn(["bash", sys.argv[1]])' ${JSON.stringify(resolve('deploy/host-agent/lisek-terminal.sh'))} ;;
	status) echo '{"agent":99,"time":1,"hostname":"media-server","service":{"name":"lisek-server.service","state":"active","running":true}}' ;;
	docker-list) echo '{"ok":true,"present":true,"containers":["{\\"Names\\":\\"jellyseerr\\"}"],"stats":[]}' ;;
	*) echo '{"ok":false,"message":"unsupported"}' ;;
esac
`);
for (const f of ['ssh', 'sudo', 'df']) chmodSync(join(bin, f), 0o755);

const procs = [
	spawn(process.execPath, ['tools/mock-github.mjs', '--port', String(MOCK)], { stdio: 'ignore' }),
	spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], {
		stdio: ['ignore', 'ignore', 'inherit'],
		env: { ...process.env, PATH: bin + delimiter + process.env.PATH, DATA_DIR: data, GITHUB_API_URL: `http://127.0.0.1:${MOCK}`, GITHUB_TOKEN: 'test', PANEL_SETUP_CODE: 'TERMINAL12', HOST: '127.0.0.1', PORT: String(PANEL), ORIGIN: base, PANEL_ACTIONS: '1', PANEL_TERMINAL: '1', PANEL_AUTO_UPDATE: '0', LISEK_HOST_SSH: 'lisek@192.168.1.20' }
	})
];
/** @type {import('playwright').Page|null} */
let page = null;
try {
	for (let i = 0; i < 100; i++) {
		try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
	}
	const browser = await chromium.launch();
	const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'pl-PL', colorScheme: 'dark', reducedMotion: 'reduce' });
	page = await ctx.newPage();
	const p = page;
	/** @type {string[]} */
	const errors = [];
	p.on('pageerror', (e) => errors.push(e.message));
	const PASSWORD = 'terminal-password-123';
	await p.goto(base + '/setup');
	await p.fill('#code', 'TERMINAL12');
	await p.fill('#name', 'tester');
	await p.check('input[name=how][value=password]');
	await p.fill('#password', PASSWORD);
	await p.fill('#password2', PASSWORD);
	await p.click('form[action="?/start"] button');
	await p.waitForSelector('#totp');
	const secret = (await p.textContent('code'))?.replace(/\s/g, '') ?? '';
	const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) });
	const setupAt = Date.now();
	await p.fill('#totp', totp.generate());
	await p.click('form[action="?/confirm"] button');
	await p.waitForURL(/\/setup\/kody/);

	// Simple mode: one button leads on.
	await p.goto(base + '/maszyna/terminal');
	await p.click('button:has-text("Włącz tryb zaawansowany")');
	await p.waitForSelector('input[name=totp]');
	// A 2FA code works once: the next one is accepted up to 30 s early.
	await p.fill('input[name=password]', PASSWORD);
	await p.fill('input[name=totp]', totp.generate({ timestamp: setupAt + 30000 }));
	await p.click('button:has-text("Otwórz terminal")');

	const state = (/** @type {string} */ t) => p.waitForSelector(`.termcard .top .chip:has-text("${t}")`, { timeout: 10000 });
	const screen = () => p.evaluate(() => document.querySelector('.xterm-rows')?.textContent?.replaceAll('\u00a0', ' ') ?? '');
	const see = async (/** @type {RegExp} */ re) => {
		for (let i = 0; i < 50; i++) { if (re.test(await screen())) return; await p.waitForTimeout(100); }
		assert.match(await screen(), re);
	};
	const say = (/** @type {string} */ t) => p.waitForSelector(`.say:has-text("${t}")`, { timeout: 10000 });
	const task = (/** @type {string} */ t) => p.click(`.tasks .row:has-text("${t}")`);

	await state('Gotowy na polecenie');
	await say('Od czego zacząć');
	await p.screenshot({ path: `${outDir}/start.png`, fullPage: true });

	// One click: a harmless check, and what to look at.
	await task('Jak długo maszyna jest włączona');
	await see(/load average/);
	await say('Na co patrzeć');
	await state('Gotowy na polecenie');

	// The server's name comes from the machine.
	assert.match((await p.textContent('.tasks')) ?? '', /systemctl status lisek-server/);

	// A folder with a space.
	await p.click('.tasks .groups button:has-text("Dysk i pliki")');
	await task('Przejdź do folderu');
	await p.fill('.tasks form input', '~/Moje filmy');
	await p.click('.tasks form button.primary');
	await see(/media-server:~\/Moje filmy[$#] /);

	// Plain words in the bar lead to the task.
	await p.fill('.cmd input', 'wolne miejsce');
	await p.click('.hints button:has-text("Ile jest wolnego miejsca?")');
	await see(/\/srv\/media/);

	// A mistake is explained.
	await state('Gotowy na polecenie');
	await p.fill('.cmd input', 'nieznane-polecenie');
	await p.press('.cmd input', 'Enter');
	await say('Maszyna nie zna tego polecenia');
	await p.screenshot({ path: `${outDir}/error.png`, fullPage: true });

	// A running command: the panel says so, does not type into it, and "Przerwij" ends it.
	await p.fill('.cmd input', 'sleep 60');
	await p.press('.cmd input', 'Enter');
	await state('Polecenie działa');
	await p.click('.tasks .groups button:has-text("Czy wszystko działa")');
	await task('Jak długo maszyna jest włączona');
	await p.waitForSelector('text=Poprzednie polecenie jeszcze działa');
	await p.click('.keys button:has-text("Przerwij")');
	await state('Gotowy na polecenie');

	// Something destructive: asked first, "no" sends nothing.
	await p.fill('.cmd input', 'rm -rf film');
	await p.waitForSelector('.what:has-text("nie da się ich odzyskać")');
	await p.press('.cmd input', 'Enter');
	await say('Na pewno uruchomić?');
	await p.screenshot({ path: `${outDir}/danger.png`, fullPage: true });
	assert.doesNotMatch(await screen(), /rm -rf film/);
	await p.click('.say button:has-text("Nie, anuluj")');

	// A change: consent, the password (wrong, then right), the question, "Tak".
	await p.click('.tasks .groups button:has-text("Aktualizacje")');
	await task('Zainstaluj aktualizacje systemu');
	await p.click('.tasks form button.primary');
	await p.click('.say button:has-text("Tak, uruchom")');
	await state('Czeka na hasło');
	assert.equal(await p.getAttribute('.cmd input', 'type'), 'password');
	await p.fill('.cmd input', 'zle-haslo');
	await p.press('.cmd input', 'Enter');
	await say('Hasło się nie zgadza');
	await p.fill('.cmd input', 'dobre-haslo');
	await p.press('.cmd input', 'Enter');
	await state('Czeka na odpowiedź');
	await say('Przeczytaj pytanie');
	await p.screenshot({ path: `${outDir}/question.png`, fullPage: true });
	await p.click('.keys button:has-text("Tak")');
	await see(/answer: y/);
	await state('Gotowy na polecenie');
	await say('Na co patrzeć');

	// Long text: the way out is a button.
	await p.fill('.cmd input', 'less /etc/services');
	await p.press('.cmd input', 'Enter');
	await p.click('.keys button:has-text("Wyjdź (q)")');
	await state('Gotowy na polecenie');

	// Every key has a button and sends something.
	await p.click('.keys summary');
	assert.ok((await p.locator('.keys .more button').count()) >= 15);
	await p.click('.keys .more button:has-text("↑")');
	await see(/less \/etc\/services\s*$/);
	await p.click('.keys .more button:has-text("Ctrl+U")');
	await p.click('.keys summary');

	// Passwords are in neither log.
	await p.goto(base + '/dziennik');
	const log = (await p.textContent('main')) ?? '';
	assert.match(log, /sudo apt upgrade/);
	assert.doesNotMatch(log, /dobre-haslo|zle-haslo/);

	// Phone.
	await p.setViewportSize({ width: 390, height: 844 });
	await p.goto(base + '/maszyna/terminal');
	await state('Gotowy na polecenie');
	assert.ok((await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, 'nothing sticks out on a phone');
	const small = await p.evaluate(() => [...document.querySelectorAll('.termcard button')].filter((b) => b.getBoundingClientRect().height > 0 && b.getBoundingClientRect().height < 40).map((b) => b.textContent));
	assert.deepEqual(small, [], 'buttons are big enough for a finger');
	await p.screenshot({ path: `${outDir}/phone.png`, fullPage: true });

	await p.click('button:has-text("Zakończ")');
	await p.waitForSelector('input[name=totp]');
	await p.setViewportSize({ width: 1440, height: 1000 });

	// A passkey instead of the 2FA code. Without one on the account there is no button for it.
	const useKey = p.locator('button', { hasText: 'potwierdź kluczem dostępu' });
	assert.equal(await useKey.count(), 0);
	const cdp = await ctx.newCDPSession(p);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
	const next = setupAt + 60000; // the codes before this one are used up
	if (Date.now() < next - 29000) await p.waitForTimeout(next - 29000 - Date.now());
	await p.goto(base + '/ustawienia?zakladka=konto');
	await p.click('button:has-text("Dodaj klucz")');
	await p.fill('.addkey input[name=totp]', totp.generate({ timestamp: Math.max(next, Date.now()) }));
	await p.click('.addkey button.primary');
	await p.waitForSelector('.keys li');
	await p.goto(base + '/maszyna/terminal');
	await useKey.click();
	assert.ok(await p.evaluate(() => document.activeElement?.getAttribute('name') === 'password'), 'an empty password is asked for before the passkey');
	await p.fill('input[name=password]', 'wrong-password-123');
	await useKey.click();
	await p.waitForSelector('[role=alert]:has-text("się nie zgadza")');
	await p.fill('input[name=password]', PASSWORD);
	await p.screenshot({ path: `${outDir}/unlock.png`, fullPage: true });
	await p.setViewportSize({ width: 390, height: 844 });
	await p.screenshot({ path: `${outDir}/unlock-phone.png`, fullPage: true });
	await p.setViewportSize({ width: 1440, height: 1000 });
	await useKey.click();
	await state('Gotowy na polecenie');
	await p.click('button:has-text("Zakończ")');
	await p.waitForSelector('.unlock');
	// An account that has only passkeys: no password field, the passkey alone opens the terminal.
	const db = new DatabaseSync(join(data, 'panel.db'));
	db.exec("PRAGMA busy_timeout = 3000; UPDATE users SET pw_hash = '', totp_secret = ''");
	db.close();
	await p.goto(base + '/maszyna/terminal');
	assert.equal(await p.locator('.unlock input[name=password], .unlock input[name=totp]').count(), 0);
	assert.ok(await p.locator('.unlock button.primary').isDisabled(), 'nothing to send before the passkey');
	const r = await p.request.post(base + '/maszyna/terminal?/unlock', { form: { password: '', totp: '' }, headers: { Origin: base, 'x-sveltekit-action': 'true' } });
	assert.match(await r.text(), /"type":"failure"/, 'an empty password never opens an account without one');
	await p.locator('button', { hasText: 'Potwierdź kluczem dostępu' }).click();
	await state('Gotowy na polecenie');
	await p.click('button:has-text("Zakończ")');
	await p.waitForSelector('.unlock');
	assert.deepEqual(errors, [], 'no errors in the browser');
	await browser.close();
	console.log('terminal: OK, screenshots in ' + outDir + '/');
} catch (e) {
	console.error('terminal: FAILED', e);
	process.exitCode = 1;
	await page?.screenshot({ path: `${outDir}/fail.png`, fullPage: true }).catch(() => {});
} finally {
	for (const c of procs) c.kill('SIGKILL');
	rmSync(dir, { recursive: true, force: true });
	process.exit(process.exitCode ?? 0);
}
