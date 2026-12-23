// The Komputer pages end to end in a real browser, with a stand-in for a Windows laptop (tests/fake-pc.mjs).
// Run after `npm run build`: npm run test:pc      Screenshots go to test-results/pc/.
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import * as OTPAuth from 'otpauth';

const dir = mkdtempSync(join(tmpdir(), 'lmp-pc-'));
const MOCK = 5881, PANEL = 5895;
const base = `http://localhost:${PANEL}`;
const outDir = 'test-results/pc';
mkdirSync(outDir, { recursive: true });
const pcLog = join(dir, 'pc.log');
// Somebody's own folders, with things in them, all inside the test's temporary folder.
const home = join(dir, 'home'), docs = join(home, 'Documents');
for (const d of [join(home, 'Desktop'), docs, join(home, 'Downloads'), join(docs, 'Rachunki')]) mkdirSync(d, { recursive: true });
writeFileSync(join(docs, 'notatki.txt'), 'Zażółć gęślą jaźń\n');
writeFileSync(join(docs, 'program.exe'), Buffer.alloc(3000));
writeFileSync(join(docs, 'Rachunki', 'prad-listopad.txt'), 'prąd');
writeFileSync(join(docs, 'pendrive.txt'), 'x');
// Another computer: a stand-in for ssh that only answers at one address.
const bin = join(dir, 'bin');
mkdirSync(bin);
writeFileSync(join(bin, 'ssh'), `#!/bin/sh
case "$*" in *lisek-panel@192.168.1.30*) ;; *) echo "ssh: connect to host x port 22: No route to host" >&2; exit 255;; esac
while [ "$1" != lisek-panel@192.168.1.30 ]; do shift; done
shift
exec "${process.execPath}" "${resolve('tests/fake-pc.mjs')}" $*
`);
chmodSync(join(bin, 'ssh'), 0o755);
const procs = [
	spawn(process.execPath, ['tools/mock-github.mjs', '--port', String(MOCK)], { stdio: 'ignore' }),
	spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], {
		stdio: ['ignore', 'ignore', 'inherit'],
		env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: home, OneDrive: '', BODY_SIZE_LIMIT: '40M', DATA_DIR: join(dir, 'data'), GITHUB_API_URL: `http://127.0.0.1:${MOCK}`, GITHUB_TOKEN: 'test', PANEL_SETUP_CODE: 'PCTEST1234', HOST: '127.0.0.1', PORT: String(PANEL), ORIGIN: base, PANEL_ACTIONS: '1', PANEL_AUTO_UPDATE: '0', PANEL_PC_AGENT: resolve('tests/fake-pc.mjs'), FAKE_PC_LOG: pcLog }
	})
];
const asked = () => readFileSync(pcLog, 'utf8').split('\n');
let failed = false;
try {
	for (let i = 0; i < 100; i++) {
		try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
	}
	const browser = await chromium.launch();
	const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'pl-PL', reducedMotion: 'reduce' });
	const page = await ctx.newPage();
	page.setDefaultTimeout(15000);
	/** @type {string[]} */
	const errors = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await page.goto(base + '/setup');
	await page.fill('#code', 'PCTEST1234');
	await page.fill('#name', 'tester');
	await page.check('input[name=how][value=password]');
	await page.fill('#password', 'pc-test-password-1');
	await page.fill('#password2', 'pc-test-password-1');
	await page.click('form[action="?/start"] button');
	await page.waitForSelector('#totp');
	const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32((await page.textContent('code'))?.replace(/\s/g, '') ?? '') });
	await page.fill('#totp', totp.generate());
	await page.click('form[action="?/confirm"] button');
	await page.waitForURL(/\/setup\/kody/);
	/** A code not used yet: the next one is accepted a little early. */
	const nextCode = () => totp.generate({ timestamp: Date.now() + 30000 });

	const shot = (/** @type {string} */ name) => page.screenshot({ path: `${outDir}/${name}.png`, fullPage: true });
	const done = (/** @type {RegExp} */ text) => page.waitForSelector(`.toast >> text=${text}`);

	// 1. The list: this computer is there without installing anything, with its warning first.
	await page.goto(base + '/komputer');
	const card = page.locator('article', { hasText: 'Ten komputer' });
	await card.getByText('online').waitFor();
	assert.match(await card.innerText(), /LAPTOP[\s\S]*192\.168\.1\.34/);
	await page.getByText('Dysk C: ma mało wolnego miejsca').first().waitFor();
	await shot('lista');

	// 2. Its page: live numbers, programs, closing one of them, and not one that Windows needs.
	await card.getByRole('link', { name: 'Otwórz' }).click();
	await page.getByText('na żywo').first().waitFor();
	await page.getByText('Google Chrome', { exact: true }).waitFor();
	assert.equal(await page.locator('li', { hasText: 'Eksplorator Windows' }).getByRole('button').count(), 0, 'system programs have no button');
	await shot('informacje');
	await page.locator('li', { hasText: 'Discord' }).getByRole('button', { name: 'Zakończ' }).click();
	await page.locator('dialog[open]').getByText('Niezapisana praca').waitFor();
	await page.locator('dialog[open] .row button:last-child').click();
	await done(/Zamknięto program Discord/);
	assert.ok(asked().includes('kill Discord'));

	// 3. Disconnected: nothing is asked any more, and the page says so.
	await page.goto(base + '/komputer');
	await card.getByRole('button', { name: 'Rozłącz' }).click();
	await page.locator('dialog[open] .row button:last-child').click();
	await card.getByText('rozłączony', { exact: true }).waitFor();
	const before = asked().filter((l) => l === 'status').length;
	await page.getByRole('button', { name: 'Sprawdź teraz' }).click();
	await page.waitForTimeout(800);
	assert.equal(asked().filter((l) => l === 'status').length, before, 'a disconnected computer is left alone');
	await card.getByRole('button', { name: 'Połącz' }).click();
	await page.locator('dialog[open] .row button:last-child').click();
	await card.getByText('online').waitFor();

	// 4. The terminal is off until an administrator turns it on with a second check.
	await page.goto(base + '/komputer/local/terminal');
	await page.getByText('Na razie wyłączone').waitFor();
	assert.equal((await page.request.get(base + '/komputer/local/terminal/io?id=x')).status(), 403, 'closed for scripts too');
	await page.getByRole('link', { name: 'Przejdź do ustawień' }).click();
	await page.getByText('Bezpiecznie: panel otworzysz tylko na tym komputerze').waitFor();
	await shot('bezpieczenstwo-wylaczone');
	await page.getByRole('button', { name: 'Włącz sterowanie' }).click();
	await page.fill('dialog[open] input[name=totp]', nextCode());
	await page.locator('dialog[open] .row button:last-child').click();
	await done(/Terminal i pliki są gotowe/);
	await page.getByText('Sterowanie komputerem jest włączone').waitFor();
	await shot('bezpieczenstwo');

	// 5. A real shell: typing, a task that needs a value, a dangerous command held back, Ctrl+C, the audit log.
	await page.getByRole('link', { name: 'Terminal' }).last().click();
	await page.getByRole('button', { name: 'Otwórz' }).click();
	const screen = page.locator('.xterm-rows');
	await page.getByText('czeka na komendę').waitFor();
	await page.locator('.screen').click();
	await page.keyboard.type('echo dzien-$((40+2))');
	await page.keyboard.press('Enter');
	await screen.getByText('dzien-42', { exact: true }).waitFor();
	await page.keyboard.type('rm -rf ./nie-ma-takiego-folderu');
	await page.keyboard.press('Enter');
	await page.getByText('Na pewno uruchomić?').waitFor();
	await page.getByText('Nie trafiają do Kosza').waitFor();
	assert.equal(await page.locator('.ask code').innerText(), 'rm -rf ./nie-ma-takiego-folderu');
	await shot('terminal-pytanie');
	await page.getByRole('button', { name: 'Nie, anuluj' }).click();
	await page.getByRole('button', { name: 'Przerwij' }).click();
	await page.getByText('czeka na komendę').waitFor();
	await page.keyboard.type('sleep 60');
	await page.keyboard.press('Enter');
	await page.getByText('komenda działa').waitFor();
	await page.getByRole('button', { name: 'Przerwij' }).click();
	await page.getByText('czeka na komendę').waitFor();
	const env = page.locator('.screen');
	await env.click();
	await page.keyboard.type('echo "[$GITHUB_TOKEN|$PANEL_SETUP_CODE|$DATA_DIR]"');
	await page.keyboard.press('Enter');
	await screen.getByText('[||]', { exact: true }).waitFor(); // the panel's secrets do not reach the shell
	await shot('terminal');
	await page.reload();
	await screen.getByText('dzien-42', { exact: true }).waitFor(); // the session survives a reload
	await page.getByRole('button', { name: 'Zakończ' }).click();
	await page.getByRole('button', { name: 'Otwórz' }).waitFor();
	await page.goto(base + '/dziennik');
	await page.getByText('echo dzien-$((40+2))').first().waitFor();

	// 6. Files: look, open, search, make, send, take, rename, move, bin.
	await page.goto(base + '/komputer/local/pliki');
	await page.getByRole('navigation', { name: 'Miejsca' }).getByRole('link', { name: 'Dokumenty' }).click();
	await page.getByRole('button', { name: 'notatki.txt' }).click();
	await page.getByText('Zażółć gęślą jaźń').waitFor();
	await page.getByRole('button', { name: 'Zamknij', exact: true }).click();
	await page.getByRole('button', { name: 'program.exe' }).click();
	await page.getByText('przeglądarka nie pokaże').waitFor();
	await page.getByRole('button', { name: 'Zamknij', exact: true }).click();
	await shot('pliki');
	await page.getByPlaceholder('Szukaj w tym folderze i głębiej').fill('prad');
	await page.keyboard.press('Enter');
	await page.getByRole('button', { name: /prad-listopad/ }).waitFor();
	await page.getByRole('button', { name: 'Wróć do folderu' }).click();
	await page.getByRole('button', { name: 'Nowy folder' }).click();
	await page.getByLabel('Nazwa folderu').fill('Nowe rzeczy');
	await page.getByRole('button', { name: 'Utwórz' }).click();
	await done(/Utworzono folder „Nowe rzeczy”/);
	await page.getByRole('link', { name: 'Nowe rzeczy' }).click();
	await page.waitForURL(/Nowe/);
	const big = Buffer.alloc(40 * 1024 * 1024, 'lisek'); // more than one piece
	const send = (/** @type {any[]} */ f) => page.locator('input[type=file]:not([webkitdirectory])').setInputFiles(f);
	await send([{ name: 'film.mkv', mimeType: '', buffer: big }, { name: 'opis.txt', mimeType: '', buffer: Buffer.from('pierwszy') }]);
	await done(/Wgrano: 2/);
	const there = join(docs, 'Nowe rzeczy');
	assert.ok(readFileSync(join(there, 'film.mkv')).equals(big));
	await page.getByRole('button', { name: 'opis.txt' }).waitFor();
	await send([{ name: 'opis.txt', mimeType: '', buffer: Buffer.from('drugi') }]);
	await page.getByText('Te nazwy już tu są').waitFor();
	await shot('pliki-nazwy');
	await page.getByText('Zastąp stare nowymi').click();
	await page.getByRole('button', { name: 'Wyślij i zastąp' }).click();
	for (let i = 0; i < 50 && readFileSync(join(there, 'opis.txt'), 'utf8') !== 'drugi'; i++) await page.waitForTimeout(100);
	assert.equal(readFileSync(join(there, 'opis.txt'), 'utf8'), 'drugi');
	// Taking: a download that goes on from its middle, a whole file, a folder as .zip.
	const url = (/** @type {string} */ p) => `${base}/komputer/local/pliki/pobierz?p=${encodeURIComponent(p)}`;
	const half = await page.request.get(url(join(there, 'film.mkv')), { headers: { Range: 'bytes=41943030-' } });
	assert.equal(half.status(), 206);
	assert.ok((await half.body()).equals(big.subarray(41943030)));
	assert.ok((await (await page.request.get(url(join(there, 'film.mkv')))).body()).equals(big));
	await page.goto(`${base}/komputer/local/pliki?p=${encodeURIComponent(docs)}`);
	await page.getByLabel('Zaznacz: Rachunki').check();
	const bar = page.getByRole('toolbar'), go = page.locator('dialog[open] .row button:last-child');
	const [dl] = await Promise.all([page.waitForEvent('download'), bar.getByRole('link', { name: 'Pobierz' }).click()]);
	assert.equal(dl.suggestedFilename(), 'Rachunki.zip');
	await bar.getByRole('button', { name: 'Zmień nazwę' }).click();
	await page.getByLabel('Nowa nazwa').fill('Rachunki 2026');
	await go.click();
	await done(/Nowa nazwa: „Rachunki 2026”/);
	await page.getByLabel('Zaznacz: notatki.txt').check();
	await bar.getByRole('button', { name: 'Przenieś' }).click();
	await page.locator('.tree').getByRole('button', { name: 'Rachunki 2026' }).click();
	await page.locator('.where', { hasText: 'Rachunki 2026' }).waitFor();
	await shot('pliki-przenies');
	await go.click();
	await done(/Przeniesiono: 1 rzecz/);
	assert.ok(existsSync(join(docs, 'Rachunki 2026', 'notatki.txt')));
	await page.getByLabel('Zaznacz: Rachunki 2026').check();
	await bar.getByRole('button', { name: 'Do Kosza' }).click();
	await page.locator('dialog[open]').getByText('przywrócić z Kosza').waitFor();
	await go.click();
	await done(/W Koszu: 1 rzecz/);
	assert.ok(existsSync(join(dir, 'kosz', 'Rachunki 2026', 'notatki.txt')));
	// A disk without a bin: only then deleting for good is offered, and it wants the key again.
	await page.getByLabel('Zaznacz: pendrive.txt').check();
	await bar.getByRole('button', { name: 'Do Kosza' }).click();
	await go.click();
	await page.getByText('Usunąć na zawsze?').waitFor();
	await page.locator('dialog[open] input[name=totp]').waitFor();
	await page.locator('dialog[open]').getByRole('button', { name: 'Anuluj' }).click();
	assert.ok(existsSync(join(docs, 'pendrive.txt')));
	await page.goto(base + '/dziennik');
	await page.getByText('Pliki: do Kosza').first().waitFor();

	// 7. Tools: cleaning, updates, errors, the screen, and a restart that is called off.
	await page.goto(base + '/komputer/local/narzedzia');
	await page.getByRole('button', { name: 'Sprawdź, ile można zwolnić' }).click();
	await page.getByRole('button', { name: 'Opróżnij' }).click();
	await page.locator('dialog[open]').getByText('zniknie na zawsze').waitFor();
	await go.click();
	await done(/Zwolniono/);
	await page.getByRole('button', { name: 'Sprawdź aktualizacje' }).click();
	await page.getByText('Mozilla Firefox').waitFor();
	await page.getByRole('button', { name: 'Pokaż błędy' }).click();
	await page.getByText('Microsoft-Windows-Kernel-Power').waitFor();
	await page.getByRole('button', { name: 'Zrób zrzut' }).click();
	await page.getByRole('img', { name: 'Ekran komputera' }).waitFor();
	await page.getByRole('button', { name: 'Uruchom ponownie' }).click();
	await page.locator('dialog[open]').getByText('Panel działa na tym komputerze').waitFor();
	await go.click();
	await page.getByText(/Komputer uruchomi się ponownie za \d+ s/).waitFor();
	await shot('narzedzia');
	await page.getByRole('button', { name: 'Odwołaj' }).click();
	await go.click();
	await done(/Odwołane/);
	assert.deepEqual(asked().filter((l) => l.startsWith('power')), ['power restart', 'power cancel']);

	// 8. Another computer: the command, the code, its pages, a new address, and gone again.
	await page.goto(base + '/komputer');
	await page.getByRole('link', { name: 'Podłącz komputer' }).click();
	await page.getByText('Wklej tu kod, który się pojawi').waitFor();
	await page.fill('textarea[name=code]', 'LISEK-abc');
	await page.getByRole('button', { name: 'Podłącz', exact: true }).click();
	await page.getByText('To nie jest cały kod').waitFor();
	await shot('dodaj');
	const far = (/** @type {string[]} */ ips) => 'LISEK-' + Buffer.from(JSON.stringify({ v: 1, name: 'STACJONARNY', ips, port: 22, mac: 'aa:bb:cc:dd:ee:ff', key: 'ssh-ed25519 ' + 'A'.repeat(68) })).toString('base64url');
	await page.fill('textarea[name=code]', far(['192.168.1.99']));
	await page.getByRole('button', { name: 'Podłącz', exact: true }).click();
	await page.getByText('Kod jest dobry, ale komputer nie odpowiada').waitFor();
	await page.fill('textarea[name=code]', far(['10.0.0.9', '192.168.1.30']));
	await page.getByRole('button', { name: 'Podłącz', exact: true }).click();
	await page.waitForURL(/\/komputer\/pc[a-z0-9]+$/);
	const farPage = page.url();
	await page.getByText('na żywo').first().waitFor();
	assert.equal(await page.getByRole('link', { name: 'Terminal', exact: true }).count(), 0);
	for (const p of ['/terminal', '/pliki', '/pliki/lista?p=x']) assert.equal((await page.request.get(farPage + p)).status(), 404, p);
	assert.equal((await page.request.get(farPage + '/narzedzia/dane?co=ekran')).status(), 404);
	await page.goto(farPage + '/narzedzia');
	await page.getByRole('button', { name: 'Pokaż błędy' }).click();
	await page.getByText('Microsoft-Windows-Kernel-Power').waitFor();
	assert.equal(await page.getByRole('button', { name: 'Zrób zrzut' }).count(), 0);
	await shot('drugi-narzedzia');
	await page.goto(farPage + '/bezpieczenstwo');
	await page.getByText('Jak odłączyć na stałe').waitFor();
	await shot('drugi-bezpieczenstwo');
	await page.fill('input[name=host]', '8.8.8.8');
	await page.getByRole('button', { name: 'Zmień adres' }).click();
	await done(/Wpisz adres z sieci domowej/);
	await page.fill('input[name=host]', '192.168.1.40');
	await page.getByRole('button', { name: 'Zmień adres' }).click();
	await done(/jeszcze nie odpowiada/);
	await page.goto(base + '/komputer');
	await page.getByRole('button', { name: 'Obudź' }).waitFor();
	await shot('lista-offline');
	await page.goto(farPage + '/bezpieczenstwo');
	await page.getByRole('button', { name: 'Usuń z panelu' }).click();
	await page.locator('dialog[open] .row button:last-child').click();
	await page.waitForURL(base + '/komputer');
	assert.equal((await page.request.get(farPage)).status(), 404);

	// 9. Closed now: the panel asks for the key again.
	await page.goto(base + '/komputer/local/bezpieczenstwo');
	await page.getByRole('button', { name: 'Zamknij teraz' }).click();
	await page.locator('dialog[open] .row button:last-child').click();
	await done(/Zamknięte/);
	await page.goto(base + '/komputer/local/terminal');
	await page.getByText('Potwierdź, że to ty').waitFor();
	await shot('terminal-zamkniety');
	assert.equal((await page.request.get(base + '/komputer/local/terminal/io?id=x')).status(), 423);
	assert.equal((await page.request.get(url(join(docs, 'pendrive.txt')))).status(), 423);

	// 10. Somebody opens the panel through a public name: everything that controls the computer stops.
	assert.ok((await page.request.get(base + '/login', { headers: { Host: 'panel.example.com' } })).status() < 500);
	await page.goto(base + '/komputer/local/bezpieczenstwo');
	await page.getByText('Niebezpiecznie: panel widać z internetu').waitFor();
	await shot('bezpieczenstwo-internet');
	await page.goto(base + '/komputer/local/terminal');
	await page.getByText('Zablokowane, bo panel widać z internetu').waitFor();

	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(base + '/komputer');
	await shot('lista-telefon');
	await page.goto(base + '/komputer/local');
	await page.getByText('na żywo').first().waitFor();
	await shot('informacje-telefon');

	assert.deepEqual(errors, []);
	await browser.close();
	console.log('pc: OK');
} catch (e) {
	failed = true;
	console.error(e);
} finally {
	for (const p of procs) p.kill();
	await new Promise((r) => setTimeout(r, 300));
	rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(failed ? 1 : 0);
