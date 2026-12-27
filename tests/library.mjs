// The page "Biblioteka", the answer "can people watch now?", the timeline, the report for an assistant and the trial of
// a database copy, end to end: the built panel talks to a stand-in machine (a fake `ssh`) with a small made-up library.
// Run after `npm run build`: npm run test:library   (Linux/macOS). Screenshots: test-results/library/.
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import * as OTPAuth from 'otpauth';

const dir = mkdtempSync(join(tmpdir(), 'lmp-library-')), MOCK = 6081, PANEL = 6090, base = `http://localhost:${PANEL}`, outDir = 'test-results/library';
mkdirSync(outDir, { recursive: true });
mkdirSync(join(dir, 'bin'));
const calls = join(dir, 'calls'), old = join(dir, 'old'), noDisk = join(dir, 'no-disk'), tested = join(dir, 'tested');

// ---- a small library ----
const V = { t: 'video', c: 'h264', w: 1920, h: 1080, b: 8 }, K = { t: 'video', c: 'hevc', w: 3840, h: 2160, b: 10, x: 'smpte2084' };
const A = (/** @type {string} */ l, /** @type {string} */ n = '', /** @type {any} */ o = {}) => ({ t: 'audio', c: 'aac', ch: 2, l, n, d: true, ...o });
let nr = 0;
const item = (/** @type {string} */ title, /** @type {number} */ year, /** @type {string} */ path, /** @type {any[]} */ streams, /** @type {any} */ o = {}) => ({ id: `id-${++nr}`, title, type: 'movie', year, season: null, episode: null, series: null, library: 'Filmy', path: `/media/filmy/${path}`, size: 8e9 + nr, container: 'matroska,webm', duration: 7000 + nr, bitrate: 9000, state: null, versionOf: null, probed: true, probeError: null, streams, ...o });
const media = [
	item('Nocny projektor', 2021, 'Nocny projektor (2021) [imdbid-tt7654321]/Nocny projektor (2021).mkv', [K, A('pol', 'Lektor PL', { c: 'eac3', ch: 6 })], { size: 42e9 }),
	item('Nocny projektor', 2021, 'Nocny projektor (2021)/Nocny.projektor.2021.1080p.mkv', [V, A('eng')], { size: 9e9 }),
	item('Rudy ogon', 2024, 'Rudy ogon (2024)/Rudy ogon.mkv', [V, A('pol', 'Dubbing')]),
	item('Stara kaseta', 1999, 'Stara kaseta (1999)/kaseta.avi', [{ t: 'video', c: 'mpeg4', w: 640, h: 480, b: 8 }, A('eng')], { container: 'avi' }),
	item('Płyta z koncertu', 2003, 'Płyta (2003)/plyta.mkv', [{ t: 'video', c: 'vc1', w: 1920, h: 1080, b: 8, i: 'tt' }, A('eng', '', { c: 'dts', ch: 6 }), { t: 'subtitle', c: 'hdmv_pgs_subtitle', l: 'pol' }]),
	item('Zagubiony', 2010, 'Zagubiony (2010)/z.mkv', [V, A('pol')], { state: 'missing' }),
	...[1, 2, 3].map((e) => item(`Odcinek ${e}`, 2019, `../seriale/Lisia_Nora (2019) [tmdbid-4242]/Season 01/Lisia Nora S01E0${e}.mkv`, [V, A('eng')], { type: 'episode', season: 1, episode: e, series: 'Lisia_Nora (2019) [tmdbid-4242]', library: 'Seriale' }))
];
const day = 86400, now = Math.floor(Date.now() / 1000);
const answers = {
	'lib-media': { ok: true, media },
	'lib-issues': { ok: true, issues: [{ kind: 'unreadable', title: 'Uszkodzony film', library: 'Filmy', path: '/media/filmy/Uszkodzony film (2005)/x.mkv', details: '{}', since: now - day }, { kind: 'missing_artwork', title: 'Rudy ogon', library: 'Filmy', path: media[2].path, details: '{"missing":["backdrop","logo"]}', since: now }, { kind: 'numbering_gap', title: 'Lisia Nora', library: 'Seriale', path: null, details: '{"season":2,"missing":[4,5]}', since: now }] },
	'lib-plays': { ok: true, data: { now: 0, plays: [{ id: media[0].id, title: '', path: '', app: 'androidtv', platform: 'android', device: 'tv', method: 'direct_play', reasons: null, n: 4, stalls: 1, dropped: 0, seconds: 9000, last: now }, { id: media[3].id, title: '', path: '', app: 'web', platform: 'windows', device: 'desktop', method: 'transcode', reasons: ['video_codec_not_supported'], n: 1, stalls: 0, dropped: 0, seconds: 100, last: now }], days: [{ day: '2026-12-20', n: 5, transcoded: 1, seconds: 9100 }] } },
	'lib-sizes': { ok: true, libraries: [{ name: 'Filmy', type: 'movies', items: 5, bytes: 75e9, unknown: 0, month: 51e9 }, { name: 'Seriale', type: 'tv_shows', items: 3, bytes: 24e9, unknown: 1, month: 0 }], disks: [{ label: 'Filmy', kind: 'media', path: '/media/filmy', dev: '/dev/sdb1', size: 4e12, free: 1e12 }, { label: 'Seriale', kind: 'media', path: '/media/seriale', dev: '/dev/sdb1', size: 4e12, free: 1e12 }, { label: '', kind: 'upload', path: '/var/lib/lisek/wgrane', dev: '/dev/sda2', size: 250e9, free: 30e9 }] },
	'lib-types': { ok: true, libraries: [{ name: 'Filmy', type: 'movies', paths: ['/media/filmy'] }, { name: 'Seriale', type: 'tv_shows', paths: ['/media/seriale'] }] },
	'fs-same': { ok: true, same: false, how: 'content' },
	'fs-ls': { ok: true, entries: [] },
	diag: { ok: true, http: 200, httpTime: 0.02, db: 0, dri: 'renderD128', ffmpeg: true, hwaccels: 'vaapi', ntp: 'yes', dns: true, internet: true },
	units: { ok: true, root: true, failed: [] },
	logs: { ok: true, text: 'login tester from 10.1.2.3\nWARN PASSWORD=tajne-haslo\n' },
	'db-backups': { ok: true, dir: '/var/backups/lisek', pgDump: true, files: [{ name: 'lisekmovie-db-20261226-040000-0.6.0-panel.sql.gz', size: 5e6 }] },
	'env-get': { ok: true, values: {} }
};
writeFileSync(join(dir, 'answers.json'), JSON.stringify(answers));
writeFileSync(join(dir, 'bin', 'ssh'), `#!${process.execPath}
const fs = require('node:fs'), [verb, arg] = process.argv.at(-1).split(' ');
const say = (o) => process.stdout.write(JSON.stringify(o) + '\\n'), A = JSON.parse(fs.readFileSync(${JSON.stringify(join(dir, 'answers.json'))}, 'utf8'));
if (/^(live|follow)/.test(verb)) setInterval(() => {}, 1e3);
else {
	fs.appendFileSync(${JSON.stringify(calls)}, process.argv.at(-1) + '\\n');
	const now = Math.floor(Date.now() / 1000), tested = fs.existsSync(${JSON.stringify(tested)});
	if (verb === 'status') say({ agent: fs.existsSync(${JSON.stringify(old)}) ? 12 : 13, time: now, hostname: 'media-server', machineKey: 'k1', cpu: 7, cores: 4, load: [0.2, 0.2, 0.1], uptime: 90000, rootHelper: true, os: 'Ubuntu', mem: { total: 8e9, available: 5e9, swapTotal: 0, swapFree: 0 }, temps: [], net: { rx: 1, tx: 1 }, disks: [{ mount: '/', fs: 'ext4', size: 250e9, used: 220e9, avail: 30e9 }, { mount: '/media', fs: 'ext4', size: 4e12, used: 3e12, avail: 1e12 }], service: { name: 'lisek-server.service', manager: 'system', state: 'active', running: true, canRestart: true, seconds: 3600, restarts: 0, result: 'success' }, system: { failedUnits: 0, clients: 0, port: 8096 }, update: { state: 'none' }, job: tested ? { name: 'db-test', state: 'done', exit: 0, finished: 5 } : null });
	else if (verb === 'fs-roots') say({ ok: true, serverUser: 'lisek', uploadMax: 1e12, roots: [['Filmy', '/media/filmy'], ['Seriale', '/media/seriale']].map(([label, path]) => ({ label, path, kind: 'media', exists: !(label === 'Seriale' && fs.existsSync(${JSON.stringify(noDisk)})) })) });
	else if (verb === 'db-test') { fs.writeFileSync(${JSON.stringify(tested)}, arg); say({ ok: true, message: 'started' }); }
	else if (verb === 'job-log') say({ ok: true, job: tested ? { name: 'db-test', state: 'done', exit: 0 } : null, text: tested ? '== in the backup: users 3 libraries 2 items 9\\n== test passed' : '' });
	else say(A[verb] ?? { ok: false, message: 'unsupported' });
}
`);
chmodSync(join(dir, 'bin', 'ssh'), 0o755);
writeFileSync(join(dir, 'host_key'), 'not a real key\n');
const procs = [
	spawn(process.execPath, ['tools/mock-github.mjs', '--port', String(MOCK)], { stdio: 'ignore' }),
	spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, PATH: join(dir, 'bin') + delimiter + process.env.PATH, DATA_DIR: dir, LISEK_HOST_SSH: 'lisek@192.168.1.20', GITHUB_API_URL: `http://127.0.0.1:${MOCK}`, GITHUB_TOKEN: 'test', PANEL_SETUP_CODE: 'LIBRARY123', HOST: '127.0.0.1', PORT: String(PANEL), ORIGIN: base, PANEL_ACTIONS: '1', PANEL_AUTO_UPDATE: '0' } })
];
/** @type {import('playwright').Page|null} */
let page = null;
try {
	for (let i = 0; i < 100; i++) { try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
	const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, locale: 'pl-PL', colorScheme: 'dark', reducedMotion: 'reduce' });
	const p = (page = await ctx.newPage());
	p.setDefaultTimeout(12000);
	/** @type {string[]} */
	const errors = [];
	p.on('pageerror', (e) => errors.push(e.message));
	await p.goto(base + '/setup');
	await p.fill('#code', 'LIBRARY123');
	await p.fill('#name', 'tester');
	await p.check('input[name=how][value=password]');
	await p.fill('#password', 'library-password-123');
	await p.fill('#password2', 'library-password-123');
	await p.click('form[action="?/start"] button');
	await p.waitForSelector('#totp');
	const secret = ((await p.textContent('code')) ?? '').replace(/\s/g, '');
	await p.fill('#totp', new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) }).generate());
	await p.click('form[action="?/confirm"] button');
	await p.waitForURL(/kody/);
	const step = (/** @type {string} */ s) => console.log('  ' + s), shot = (/** @type {string} */ n) => p.screenshot({ path: `${outDir}/${n}.png`, fullPage: true });
	const card = (/** @type {string|RegExp} */ t) => p.locator('article.card, .apps button').filter({ hasText: t });

	// ---- problems ----
	await p.goto(base + '/maszyna/biblioteka');
	await p.getByText('Do sprawdzenia: 2').waitFor(); // the broken file and the one the server lost
	assert.match(await p.locator('article.card h2').first().innerText(), /nie daje się odczytać/);
	assert.match(await card('Brakuje odcinków').innerText(), /Sezon 2, brakuje: 4, 5/);
	assert.match(await card('W pliku nie zapisano polskiego').innerText(), /Lisia Nora[\s\S]*3 odcinki/);
	assert.equal(await card('W pliku nie zapisano polskiego').getByText('Rudy ogon').count(), 0);
	await shot('1-stan');
	await card('nie daje się odczytać').getByRole('button', { name: 'Ukryj' }).click();
	await p.getByText('Do sprawdzenia: 1').waitFor();
	await p.locator('details summary').click();
	await p.getByRole('button', { name: 'Pokaż z powrotem' }).click();
	await p.getByText('Do sprawdzenia: 2').waitFor();
	step('problems are listed, hidden and shown again');

	// ---- twice ----
	await p.getByRole('link', { name: 'Powtórki', exact: true }).click();
	await p.getByText('Powtarza się: 1').waitFor();
	assert.match(await card('Nocny projektor (2021)').innerText(), /4K zamiast 1080p[\s\S]*ma polski dźwięk/);
	await shot('2-powtorki');
	step('two copies of one film are compared');

	// ---- space ----
	await p.getByRole('link', { name: 'Miejsce', exact: true }).click();
	await p.getByText('Co ile zajmuje').waitFor();
	assert.equal(await p.locator('.gauge').count(), 2, 'two libraries on one disk are one disk');
	await p.fill('input[name=warn]', '70');
	await p.fill('input[name=bad]', '60');
	await p.getByRole('button', { name: 'Zapisz' }).click();
	await p.getByText(/alarm wyższy od ostrzeżenia/).waitFor();
	await p.fill('input[name=bad]', '90');
	await p.getByRole('button', { name: 'Zapisz' }).click();
	await p.getByText(/Panel ostrzeże od 70%/).waitFor();
	await shot('3-miejsce');
	await p.goto(base + '/maszyna/dysk');
	await p.getByText(/Dysk \/ zajęty w 88%/).waitFor();
	assert.match(await p.locator('.gauge', { hasText: '/media' }).innerText(), /Warto niedługo posprzątać/, 'the new limit works on the other page too');
	step('disks, forecast and limits');

	// ---- devices ----
	await p.goto(base + '/maszyna/biblioteka?widok=urzadzenia');
	await card('iPhone i iPad').waitFor();
	const list = p.locator('ul.fits');
	assert.match(await list.locator('li', { hasText: 'Stara kaseta' }).innerText(), /Przeglądarka: Serwer przelicza obraz \(sprawdzone, 1 odtworzenie\)/);
	assert.match(await list.locator('li', { hasText: 'Płyta z koncertu' }).innerText(), /przeplotem[\s\S]*napisy zapisane jako obrazki/);
	await shot('4-urzadzenia');
	await p.fill('input[type=search]', 'nocny');
	assert.match(await list.locator('li', { hasText: '4K' }).innerText(), /Telewizor \(Android TV\): Bez zmian \(sprawdzone, 4 odtworzenia, zacięcia: 1\)/);
	assert.match(await list.locator('li', { hasText: '4K' }).innerText(), /Telefon z Androidem: Nie udało się potwierdzić/);
	step('what plays where: from rules and from what was watched');

	// ---- can people watch, the timeline, the report ----
	await p.goto(base + '/maszyna/diagnostyka');
	await p.getByText('Tak, można oglądać').waitFor();
	await p.locator('#os-czasu').getByText('Ukryj problem biblioteki').waitFor();
	await p.locator('#raport-ai').getByLabel(/Dołącz koniec dziennika/).check();
	await p.getByRole('button', { name: 'Przygotuj i pokaż' }).click();
	const text = await p.locator('#raport-ai textarea').inputValue();
	for (const x of ['tester', 'media-server', '192.168.1.20', '10.1.2.3', 'tajne-haslo', 'Uszkodzony film']) assert.ok(!text.includes(x), `${x} is in the report`);
	assert.match(text, /Tak, można oglądać[\s\S]*Plik nie daje się odczytać: 1[\s\S]*Koniec dziennika/);
	await shot('5-diagnostyka');
	const json = await p.evaluate(() => fetch('/maszyna/diagnostyka/ai?format=json').then((r) => r.json()));
	assert.deepEqual([json.canWatch.level, json.library.files, json.playback.last30days.plays], ['ok', 8, 5]);
	writeFileSync(noDisk, '');
	await new Promise((r) => setTimeout(r, 500));
	await p.getByRole('button', { name: 'Sprawdź wszystko' }).click();
	await p.getByText('Tylko część filmów się odtworzy').waitFor();
	step('one answer, one timeline, a report with nothing private');

	// ---- trying a copy of the database ----
	await p.goto(base + '/maszyna/serwer');
	await p.getByRole('button', { name: 'Wypróbuj' }).click();
	await p.locator('dialog[open]').getByRole('button', { name: 'Wypróbuj' }).click();
	await p.getByText('Tę kopię da się odtworzyć').waitFor();
	assert.equal(readFileSync(tested, 'utf8'), 'lisekmovie-db-20261226-040000-0.6.0-panel.sql.gz');
	await shot('6-kopia');
	step('a copy of the database is tried');

	// ---- a phone, and a machine with the agent from before ----
	await p.setViewportSize({ width: 390, height: 844 });
	for (const v of ['stan', 'powtorki', 'miejsce', 'urzadzenia']) {
		await p.goto(`${base}/maszyna/biblioteka?widok=${v}`);
		await p.locator('.views').waitFor();
		await p.locator('article.card, .apps').first().waitFor();
		assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${v} fits a phone`);
	}
	await shot('7-telefon');
	assert.ok(!readFileSync(calls, 'utf8').split('\n').some((l) => /^(fs-(rename|move|trash|purge)|lib-scan )/.test(l)), 'the page changed nothing on the machine');
	writeFileSync(old, '');
	await p.goto(base + '/maszyna');
	await p.evaluate(() => fetch('/maszyna?/check', { method: 'POST', body: new FormData(), headers: { 'x-sveltekit-action': 'true' } }));
	await p.goto(base + '/maszyna/biblioteka');
	await p.getByText('Zaktualizuj agenta na maszynie').waitFor();
	step('phone, and an older agent');
	assert.deepEqual(errors, []);
	await browser.close();
	console.log('library: ok');
} catch (e) {
	await page?.screenshot({ path: `${outDir}/error.png`, fullPage: true }).catch(() => {});
	throw e;
} finally {
	for (const x of procs) x.kill();
	await new Promise((r) => setTimeout(r, 300));
	if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
}
