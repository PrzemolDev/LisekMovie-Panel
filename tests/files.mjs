// The Pliki page end to end: the built panel talks to the real agent and root helper scripts working on a real
// folder, with real ffmpeg. Only the network (ssh), sudo and the server's database are small stand-ins.
// Run after `npm run build`: npm run test:files   (Linux, needs ffmpeg). Screenshots: test-results/files/.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import * as OTPAuth from 'otpauth';

const dir = mkdtempSync(join(tmpdir(), 'lmp-files-'));
chmodSync(dir, 0o777);
const MOCK = 5981, PANEL = 5990, base = `http://localhost:${PANEL}`, outDir = 'test-results/files';
mkdirSync(outDir, { recursive: true });
const at = (/** @type {string[]} */ ...p) => join(dir, ...p);
const movies = at('media', 'Filmy'), shows = at('media', 'Seriale'), programmes = at('media', 'Programy'), uploads = at('wgrane');
for (const d of ['data', 'bin', 'home', 'server', 'kopie', 'chosen', 'media/Filmy/Północny Szlak (2023)', 'media/Seriale/Lisia Nora/Sezon 1', 'media/Programy/Sowa_i_spółka (2001) [tvdbid-5]/Season 01', 'wgrane']) mkdirSync(at(d), { recursive: true });
writeFileSync(at('data', 'host_key'), 'x');
writeFileSync(at('server', '.env'), 'DATABASE_URL=postgres://lisek:x@127.0.0.1:5432/lisek\n');
writeFileSync(at('server', 'install.conf'), `SERVICE_USER=${process.getuid?.() === 0 ? 'nobody' : process.env.USER ?? 'runner'}\n`);
writeFileSync(at('root.conf'), `PATH=${at('bin')}:$PATH\nPREFIX=${at('server')}\nDATA_DIR=${at('server')}\nBACKUP_DIR=${at('kopie')}\nUPLOAD_DIR=${uploads}\n`);
// The agent as it is, only looking for its root helper in this repository instead of where host-setup installs it.
const helper = resolve('deploy/host-agent/lisek-panel-root.sh');
const agent = readFileSync('deploy/host-agent/lisek-host-agent.sh', 'utf8'), installed = 'ROOT_HELPER=/usr/local/libexec/lisek-panel-root\n';
assert.ok(agent.includes(installed));
writeFileSync(at('agent.sh'), agent.replace(installed, `ROOT_HELPER='${at('bin', 'helper')}'\n`));
const script = (/** @type {string} */ name, /** @type {string} */ body) => { writeFileSync(at('bin', name), '#!/usr/bin/env bash\n' + body); chmodSync(at('bin', name), 0o755); };
script('runuser', 'shift 2; [ "$1" = -- ] && shift; exec "$@"\n');
script('sudo', '[ "$1" = -n ] && shift; exec "$@"\n');
script('helper', `exec bash '${helper}' "$@"\n`);
// The server's database: two libraries, and it "sees" a film once a scan was asked for.
script('psql', `case "$*" in *" -c "*) printf 'Filmy\\t%s\\nSeriale\\t%s\\nProgramy\\t%s\\n' '${movies}' '${shows}' '${programmes}'; exit;; esac
sql=$(cat)
case "$sql" in
	*"INSERT INTO scan_jobs"*) echo scan >> '${at('scans')}'; echo '{"ok": true, "library": "Filmy", "created": true}' ;;
	*library_type*) echo '[{"name":"Filmy","type":"movies","paths":["${movies}"]},{"name":"Seriale","type":"tv_shows","paths":["${shows}"]},{"name":"Programy","type":"tv_shows","paths":["${programmes}"]}]' ;;
	*"FROM media_items"*) [ -s '${at('scans')}' ] || { echo '[]'; exit; }
		find '${movies}' -mindepth 3 -name '*.mkv' -printf '%h\\n' | while read -r d; do for n in poster backdrop; do [ -e "$d/$n.jpg" ] || echo x > "$d/$n.jpg"; done; done
		echo '[{"title":"x"}]' ;;
	*) echo '[]' ;;
esac
`);
// "offline" and "slow" files play a broken and a slow connection.
script('ssh', `last="\${@: -1}"
[ -e '${at('offline')}' ] && { cat >/dev/null; echo "ssh: connect to host media-server port 22: Connection timed out" >&2; exit 255; }
case "$last" in
	status) echo '{"agent":13,"time":'$(date +%s)',"hostname":"media-server","rootHelper":true,"service":{"name":"lisek-server.service","state":"active","running":true}}'; exit ;;
	fs-put\\ *) [ -e '${at('slow')}' ] && sleep 1.2 ;;
	live*|follow*) exec sleep 600 ;;
esac
export HOME='${at('home')}' SSH_ORIGINAL_COMMAND="$last" LISEK_ROOT_CONF='${at('root.conf')}' PATH='${at('bin')}':$PATH
${process.getuid?.() === 0 ? 'exec setpriv --reuid=65534 --regid=65534 --clear-groups' : 'exec'} bash '${at('agent.sh')}'
`);

// ---- films, pictures and texts made for this test ----
const ff = (/** @type {string[]} */ ...a) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=d=40:s=640x360:r=12', '-f', 'lavfi', '-i', 'sine=d=40', ...a]); assert.equal(r.status, 0, String(r.stderr)); };
ff('-c:v', 'libx264', '-preset', 'ultrafast', '-g', '60', '-pix_fmt', 'yuv420p', '-c:a', 'ac3', join(movies, 'Rudy.Ogon.2024.1080p.mkv'));
ff('-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libvorbis', join(movies, 'wakacje nad morzem.webm'));
spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=900x1300', '-frames:v', '1', join(movies, 'Północny Szlak (2023)', 'poster.jpg')]);
writeFileSync(join(movies, 'Północny Szlak (2023)', 'Północny Szlak (2023).mkv'), 'x');
writeFileSync(join(movies, 'Północny Szlak (2023)', 'opis.txt'), Buffer.from([0x5a, 0x61, 0xbf, 0xf3, 0xb3, 0xe6])); // "Zażółć" in windows-1250
writeFileSync(join(movies, 'wakacje nad morzem.srt'), '1\n00:00:01,000 --> 00:00:30,000\nPierwszy napis\n');
writeFileSync(join(shows, 'Lisia Nora', 'Sezon 1', 'Lisia Nora S01E01.mkv'), 'x');
writeFileSync(join(movies, '..', 'secret.txt'), 'secret');
const big = Buffer.alloc(80 * 1024 * 1024, 7);
for (let i = 0; i < big.length; i += 4096) big.writeUInt32LE(i, i);
const sha = (/** @type {Buffer} */ b) => createHash('sha256').update(b).digest('hex');
const chosen = (/** @type {string} */ n, /** @type {string|Buffer} */ b) => { writeFileSync(at('chosen', n), b); return at('chosen', n); };
spawnSync('chmod', ['-R', 'a+rwX', at('media'), uploads, at('kopie'), at('home')]);
writeFileSync(at('scans'), '');
chmodSync(at('scans'), 0o666);

const wiki = createServer((req, res) => {
	const q = new URL(req.url ?? '', 'http://x').searchParams, projector = /nocny projektor/i.test(q.get('srsearch') ?? '');
	const nora = /lisia nora/i.test(q.get('srsearch') ?? '') && /P4983/.test(q.get('srsearch') ?? ''), one = (/** @type {any} */ value) => [{ mainsnak: { datavalue: { value } } }];
	const film = (/** @type {string} */ title, /** @type {number} */ year, /** @type {string} */ imdb) => ({ labels: { pl: { value: title } }, claims: { P345: [{ mainsnak: { datavalue: { value: imdb } } }], P577: [{ mainsnak: { datavalue: { value: { time: `+${year}-05-01T00:00:00Z` } } } }] } });
	res.setHeader('content-type', 'application/json');
	res.end(JSON.stringify(q.get('action') === 'query' ? { query: { search: projector ? [{ title: 'Q1' }, { title: 'Q2' }] : nora ? [{ title: 'Q3' }] : [] } } : { entities: { Q1: film('Nocny projektor', 2021, 'tt7654321'), Q2: film('Nocny projektor', 1987, 'tt0000087'), Q3: { labels: { en: { value: 'Arctic Fox' }, pl: { value: 'Lisia Nora' } }, claims: { P4983: one('4242'), P4835: one('777'), P580: one({ time: '+2019-01-01T00:00:00Z' }) } } } }));
}).listen(5982, '127.0.0.1');
const procs = [
	spawn(process.execPath, ['tools/mock-github.mjs', '--port', String(MOCK)], { stdio: 'ignore' }),
	spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], {
		stdio: ['ignore', 'ignore', 'inherit'],
		env: { ...process.env, PATH: at('bin') + delimiter + process.env.PATH, DATA_DIR: at('data'), GITHUB_API_URL: `http://127.0.0.1:${MOCK}`, GITHUB_TOKEN: 'test', PANEL_SETUP_CODE: 'FILES12345', BODY_SIZE_LIMIT: '40M', HOST: '127.0.0.1', PORT: String(PANEL), ORIGIN: base, PANEL_ACTIONS: '1', PANEL_AUTO_UPDATE: '0', LISEK_HOST_SSH: 'lisek@192.168.1.20', PANEL_FILM_API: 'http://127.0.0.1:5982/' }
	})
];
/** @type {import('playwright').Page|null} */
let page = null;
try {
	for (let i = 0; i < 100; i++) {
		try { await fetch(base + '/login'); break; } catch { await new Promise((r) => setTimeout(r, 200)); }
	}
	const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'], env: { ...process.env, LC_ALL: 'C.UTF-8' } });
	const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, locale: 'pl-PL', colorScheme: 'dark', reducedMotion: 'reduce' });
	const p = (page = await ctx.newPage());
	p.setDefaultTimeout(12000);
	/** @type {string[]} */
	const errors = [];
	p.on('pageerror', (e) => errors.push(e.message));
	p.on('dialog', (d) => d.accept());
	await p.goto(base + '/setup');
	await p.fill('#code', 'FILES12345');
	await p.fill('#name', 'tester');
	await p.check('input[name=how][value=password]');
	await p.fill('#password', 'files-password-123');
	await p.fill('#password2', 'files-password-123');
	await p.click('form[action="?/start"] button');
	await p.waitForSelector('#totp');
	const secret = ((await p.textContent('code')) ?? '').replace(/\s/g, '');
	const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) });
	await p.fill('#totp', totp.generate());
	await p.click('form[action="?/confirm"] button');
	await p.waitForURL(/kody/);
	const step = (/** @type {string} */ s) => console.log('  ' + s);
	const shot = (/** @type {string} */ n, full = false) => p.screenshot({ path: `${outDir}/${n}.png`, fullPage: full });
	const row = (/** @type {string} */ name) => p.locator('.list > li').filter({ has: p.getByText(name, { exact: true }) });
	const gone = async (/** @type {() => boolean} */ f, /** @type {string} */ what) => { let ok = f(); for (let i = 0; i < 200 && !ok; i++) { await p.waitForTimeout(100); ok = f(); } assert.ok(ok, what); };

	// ---- the list, going into folders ----
	await p.goto(base + '/maszyna/pliki');
	await row('Rudy.Ogon.2024.1080p.mkv').waitFor();
	assert.equal(await row('Rudy.Ogon.2024.1080p.mkv').locator('.hint').count(), 0, 'a name the server understands gets no warning');
	assert.match(await row('wakacje nad morzem.webm').locator('.hint').innerText(), /Brak roku/);
	await shot('1-lista', true);
	await row('Północny Szlak (2023)').locator('a.open').click();
	await row('poster.jpg').waitFor();
	assert.equal(await p.locator('.crumbs a').count(), 3, 'up button and two crumbs');
	step('folders open with a click');

	// ---- pictures and text ----
	await row('poster.jpg').locator('.open').click();
	const view = p.locator('dialog[open]');
	await p.waitForFunction(() => /** @type {HTMLImageElement|null} */ (document.querySelector('dialog img'))?.naturalWidth === 900);
	await shot('2-obrazek');
	await p.keyboard.press('ArrowLeft'); // sorted by name: opis.txt is before the poster
	await view.locator('pre').waitFor();
	assert.equal(await view.locator('pre').innerText(), 'Zażółć', 'old Windows encoding is read');
	await view.getByRole('button', { name: 'Zamknij' }).click();
	await p.getByRole('link', { name: 'Folder wyżej' }).click();
	step('pictures and text open, arrows change the file');

	// ---- a film the browser plays itself, with seeking and subtitles ----
	await row('wakacje nad morzem.webm').locator('.open').click();
	await p.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.3);
	await p.evaluate(() => { /** @type {HTMLVideoElement} */ (document.querySelector('video')).currentTime = 25; });
	await p.waitForFunction(() => { const v = document.querySelector('video'); return v && v.currentTime > 25.2 && !v.seeking; });
	await p.waitForFunction(() => document.querySelector('video')?.textTracks[0]?.activeCues?.length === 1);
	assert.equal(await p.evaluate(() => document.querySelector('video')?.volume), 0.5, 'a film starts at half volume');
	await shot('3-film');
	await view.getByRole('button', { name: 'Zamknij' }).click();
	step('a film plays, seeks and shows subtitles');

	// ---- a film the machine converts: the stream itself, then the player on top of it ----
	const q = `p=${encodeURIComponent(join(movies, 'Rudy.Ogon.2024.1080p.mkv'))}`;
	const probe = (/** @type {Buffer} */ b) => { writeFileSync(at('out.mp4'), b); const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name:format=duration', '-of', 'csv=p=0', at('out.mp4')]); return String(r.stdout).trim().split('\n'); };
	const s = await ctx.request.get(`${base}/maszyna/pliki/odtworz?${q}&t=22`);
	assert.equal(s.headers()['content-type'], 'video/mp4');
	const [vc, ac, len] = probe(await s.body());
	const start = (await (await ctx.request.get(`${base}/maszyna/pliki/info?${q}&t=22`)).json()).start;
	assert.deepEqual([vc, ac], ['h264', 'aac']);
	assert.ok(start <= 22 && start > 15, `starts at a key frame before: ${start}`);
	assert.ok(Math.abs(40 - start - Number(len)) < 1, `the clock fits the stream: ${start} + ${len}`);
	const webm = readFileSync(join(movies, 'wakacje nad morzem.webm'));
	await row('Rudy.Ogon.2024.1080p.mkv').locator('.open').click();
	await p.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.3);
	const volume = () => p.evaluate(() => { const v = /** @type {HTMLVideoElement} */ (document.querySelector('video')); return v.muted ? 0 : v.volume; });
	const loud = view.getByRole('slider', { name: 'Głośność' });
	assert.deepEqual([await volume(), await loud.inputValue()], [0.5, '50']);
	await view.getByRole('button', { name: 'Wycisz' }).click();
	assert.deepEqual([await volume(), await loud.inputValue()], [0, '0']);
	await loud.fill('30');
	assert.equal(await volume(), 0.3, 'moving the slider turns the sound on');
	const again = p.waitForRequest((r) => r.url().includes('/odtworz') && r.url().includes('t=32'));
	await view.getByRole('slider', { name: 'Przewiń film' }).fill('32');
	await again;
	await p.waitForFunction(() => /0:3[0-3]/.test(document.querySelector('.ctl')?.textContent ?? '') && (document.querySelector('video')?.currentTime ?? 0) > 0.3);
	assert.equal(await volume(), 0.3, 'the volume stays after seeking');
	await p.waitForTimeout(6500); // background refreshes must not close the film
	assert.equal(await view.locator('video').count(), 1);
	await shot('4-film-przerabiany');
	await view.getByRole('button', { name: 'Zamknij' }).click();
	// A broken film says so instead of a black screen.
	await p.goto(`${base}/maszyna/pliki?p=${encodeURIComponent(join(movies, 'Północny Szlak (2023)'))}`);
	await row('Północny Szlak (2023).mkv').locator('.open').click();
	await view.getByRole('alert').getByText(/uszkodzony/).waitFor();
	await view.getByRole('button', { name: 'Zamknij' }).click();
	await p.goto(base + '/maszyna/pliki');
	step('an MKV is converted, seeking restarts it at the right moment');

	// ---- nothing outside the allowed folders ----
	for (const bad of [join(movies, '..', 'secret.txt'), '/etc/passwd', `${movies}/../secret.txt`]) for (const e of ['podglad', 'info', 'odtworz']) assert.ok((await ctx.request.get(`${base}/maszyna/pliki/${e}?p=${encodeURIComponent(bad)}`)).status() >= 400, `${e} ${bad}`);
	const range = await ctx.request.get(`${base}/maszyna/pliki/podglad?p=${encodeURIComponent(join(movies, 'wakacje nad morzem.webm'))}`, { headers: { range: 'bytes=-10' } });
	assert.equal(range.status(), 206);
	assert.ok((await range.body()).equals(webm.subarray(-10)));
	step('outside files stay closed, ranges are exact');

	// ---- adding films: names, library, what is already there ----
	const input = p.locator('.dropzone input[type=file]').first();
	const film = chosen('nocny_projektor.2021.PL.1080p.BluRay.x264.mkv', big);
	await input.setInputFiles([film, chosen('polnocny.mkv', 'x'), chosen('nocny_projektor.2021.PL.1080p.BluRay.x264.srt', 'napisy'), chosen('Północny.Szlak.2023.720p.mkv', 'y'), chosen('nocny_projektor.2021.PL.1080p.BluRay.x264-poster.png', readFileSync(join(movies, 'Północny Szlak (2023)', 'poster.jpg')))]);
	await view.getByText('już jest na serwerze').waitFor();
	const names = await view.locator('.plan .body > input').evaluateAll((els) => els.map((e) => /** @type {HTMLInputElement} */ (e).value));
	assert.deepEqual(names, ['Nocny projektor (2021)', 'Polnocny', 'Północny Szlak (2023)']);
	assert.deepEqual(await view.locator('.plan .tick input').evaluateAll((els) => els.map((e) => /** @type {HTMLInputElement} */ (e).checked)), [true, true, false], 'a film that is there is not ticked');
	await view.getByLabel('Numer filmu:').waitFor();
	assert.equal(await view.getByLabel('Numer filmu:').inputValue(), 'imdbid-tt7654321', 'the number comes by title and year');
	assert.equal(await view.getByLabel('Folder główny:').first().inputValue(), 'Nocny projektor');
	await view.getByText('Nie znam numeru tego filmu.').waitFor();
	await shot('5-okno-dodawania');
	await view.locator('.plan .tick input').nth(1).uncheck();
	writeFileSync(at('slow'), '');
	await view.getByRole('button', { name: /^Wgraj/ }).click();
	await p.waitForFunction(() => /[1-9]\d?%/.test(document.querySelector('.st b')?.textContent ?? ''));

	// ---- another file joins, another tab, pause, a broken connection ----
	await input.setInputFiles(chosen('Lisia.Nora.S01E02.mkv', 'odcinek'));
	assert.ok(await view.getByRole('button', { name: 'Seriale' }).evaluate((b) => b.classList.contains('on')), 'an episode goes to the series library');
	await view.getByRole('button', { name: 'Wgraj (1)' }).click();
	await p.getByRole('link', { name: 'Dysk', exact: true }).click();
	const dock = p.getByRole('complementary', { name: 'Wgrywanie plików' });
	await dock.waitFor();
	await dock.getByRole('button', { name: 'Wstrzymaj wgrywanie' }).click();
	await dock.getByText('Wgrywanie wstrzymane').waitFor();
	await shot('6-inna-zakladka');
	writeFileSync(at('offline'), '');
	await dock.getByRole('button', { name: 'Wznów wgrywanie' }).click();
	await p.waitForTimeout(700);
	rmSync(at('offline'));
	await dock.getByRole('link').click();
	const place = join(movies, 'Nocny projektor', 'Nocny_projektor (2021) [imdbid-tt7654321]'), named = 'Nocny projektor (2021) [imdbid-tt7654321]';
	await gone(() => existsSync(join(shows, 'Lisia Nora', 'Sezon 1', 'Lisia Nora S01E02.mkv')), 'the queued episode arrives in the folder that was there');
	assert.equal(sha(readFileSync(join(place, `${named}.mkv`))), sha(big), 'paused, broken and resumed: byte for byte the same');
	assert.equal(readFileSync(join(place, `${named}.srt`), 'utf8'), 'napisy');
	await gone(() => existsSync(join(place, 'poster.jpg')) && readFileSync(join(place, 'poster.jpg')).subarray(0, 2).toString('hex') === 'ffd8', 'the poster is beside the film, under the name the server looks for');
	await p.getByText('Folder kompletny: film, plakat i baner.').first().waitFor({ timeout: 30000 });
	await p.getByText('Widać na serwerze').first().waitFor({ timeout: 15000 });
	// The episode is opened by the machine before its library is asked to look, so its scan may come after the film is seen.
	const scans = () => readFileSync(at('scans'), 'utf8').trim().split('\n').length;
	await gone(() => scans() >= 2, 'both libraries are looked at');
	await p.waitForTimeout(1000);
	assert.equal(scans(), 2, 'one scan for each library');
	await shot('7-wgrane', true);
	step('names, subtitles, queue, pause, broken connection, "on the server"');

	// ---- the history knows what was checked ----
	await p.getByText('Historia dodawania').click();
	const past = p.locator('details').filter({ hasText: 'Historia dodawania' });
	await past.locator('li').filter({ hasText: named }).first().waitFor();
	const told = await past.locator('li').filter({ hasText: `${named}.mkv` }).innerText();
	assert.match(told, /Zawartość zgodna z oryginałem/);
	assert.match(told, /Film się nie otwiera/, 'a file that is no film is not called fine');
	assert.match(told, /Serwer go pokazuje/);
	await p.getByText('Historia dodawania').click();
	step('the history says what was really checked');

	// ---- "Do dodania": a film lying on the machine is recognised and goes in with one click ----
	const lying = join(uploads, 'Nocny.Projektor.1987.LEKTOR.mkv'), old = Date.now() / 1000 - 600;
	cpSync(join(movies, 'Rudy.Ogon.2024.1080p.mkv'), lying);
	writeFileSync(join(uploads, 'Inny.2020.mkv.part'), 'x');
	chmodSync(lying, 0o666);
	utimesSync(lying, old, old);
	const box = p.locator('article').filter({ hasText: 'Dodawaj pewne filmy bez pytania' });
	for (let i = 0; i < 6 && !(await box.getByText('Nocny Projektor (1987)').count()); i++) { await box.getByRole('button', { name: 'Zajrzyj teraz' }).click(); await p.waitForTimeout(1200); }
	assert.match(await box.innerText(), /Do dodania \(1\)[^]*Polski lektor[^]*Gotowe[^]*dopiero co przyszły: 1/);
	assert.equal(await box.getByRole('checkbox').isChecked(), false, 'nothing goes in by itself unless it was turned on');
	await shot('7a-do-dodania', true);
	await box.getByRole('button', { name: 'Przejrzyj' }).click();
	await view.getByText('Polski lektor').waitFor();
	await view.getByRole('button', { name: 'Ułóż (1)' }).waitFor();
	await view.getByRole('button', { name: 'Anuluj' }).click();
	await box.getByRole('button', { name: 'Dodaj gotowe (1)' }).click();
	await gone(() => existsSync(join(movies, 'Nocny projektor', 'Nocny_Projektor (1987) [imdbid-tt0000087]', 'Nocny Projektor (1987) [imdbid-tt0000087].mkv')) && !existsSync(lying), 'moved to its place');
	rmSync(join(uploads, 'Inny.2020.mkv.part'));
	step('films lying on the machine go in with one click');

	// ---- a page closed half-way goes on from where it stopped ----
	const second = chosen('Bursztynowa.Mgła.2020.mkv', big);
	await input.setInputFiles(second);
	await view.getByRole('button', { name: 'Wgraj (1)' }).click();
	const folder = join(movies, 'Bursztynowa Mgła', 'Bursztynowa_Mgła (2020)');
	await gone(() => existsSync(folder) && readdirSync(folder).some((n) => n.startsWith('.lisek-upload') && statSync(join(folder, n)).size >= 32 * 1024 * 1024), 'the first part arrives');
	await p.reload();
	await p.getByText('Niedokończone wgrywanie').waitFor();
	await input.setInputFiles(second);
	await gone(() => existsSync(join(folder, 'Bursztynowa Mgła (2020).mkv')), 'finished after the reload');
	assert.equal(sha(readFileSync(join(folder, 'Bursztynowa Mgła (2020).mkv'))), sha(big));
	rmSync(at('slow'));
	step('resumes after a reload');

	// ---- the check of the library ----
	await p.getByRole('button', { name: 'Sprawdź filmy' }).click();
	await p.getByText(/^Do poprawy: \d+ z \d+ filmów$/).waitFor();
	const item = (/** @type {string} */ name) => p.locator('li').filter({ has: p.getByText(name, { exact: true }) });
	assert.match(await item('Rudy.Ogon.2024.1080p.mkv').innerText(), /Film leży luzem/);
	assert.match(await item('Północny Szlak (2023)').innerText(), /folderu z samą nazwą[^]*Brakuje numeru filmu[^]*backdrop\.jpg/);
	assert.equal(await item('Nocny_projektor (2021) [imdbid-tt7654321]').count(), 0, 'a good folder is not on the list');
	await p.getByRole('button', { name: /^Wszystkie/ }).click();
	assert.match(await item('Nocny_projektor (2021) [imdbid-tt7654321]').innerText(), /logo\.png/);
	await p.getByRole('button', { name: /^Do poprawy/ }).click();
	await shot('7b-sprawdzanie', true);
	await p.getByRole('button', { name: 'Wróć do plików' }).click();
	step('the check says what is wrong');

	// ---- a new series: one question and one folder for all its episodes ----
	mkdirSync(at('chosen', 'Arctic Fox', 'S02'), { recursive: true });
	for (const n of ['Lisia.Nora.S02E01.mkv', 'Lisia.Nora.S02E04.mkv']) writeFileSync(at('chosen', 'Arctic Fox', 'S02', n), n);
	writeFileSync(at('chosen', 'Arctic Fox', 'poster.jpg'), readFileSync(join(movies, 'Północny Szlak (2023)', 'poster.jpg')));
	renameSync(join(shows, 'Lisia Nora'), join(shows, 'Stara Nora'));
	await p.locator('.places').getByRole('link', { name: 'Seriale' }).click();
	await p.waitForTimeout(5200); // the machine's answers are kept for five seconds
	await p.locator('.dropzone input[type=file]').nth(1).setInputFiles(at('chosen', 'Arctic Fox'));
	await view.getByLabel('Numer serialu:').waitFor();
	assert.equal(await view.getByLabel('Numer serialu:').count(), 1, 'asked once for the whole series');
	assert.equal(await view.getByLabel('Numer serialu:').inputValue(), 'tmdbid-4242');
	await view.getByText('folder „Lisia_Nora (2019) [tmdbid-4242]/Season 02”').first().waitFor();
	await shot('7c-serial');
	await view.getByRole('button', { name: 'Wgraj (3)' }).click();
	const series = join(shows, 'Lisia_Nora (2019) [tmdbid-4242]');
	await gone(() => existsSync(join(series, 'poster.jpg')) && existsSync(join(series, 'Season 02', 'Lisia Nora S02E04.mkv')), 'the series has its folder, season and poster');
	step('a new series gets its folder');
	await input.setInputFiles(chosen('Sowa.i.spolka.S01E09.mkv', 'x'));
	await view.getByText('folder „Sowa_i_spółka (2001) [tvdbid-5]/Season 01”').waitFor();
	assert.ok(await view.getByRole('button', { name: 'Programy' }).evaluate((b) => b.classList.contains('on')), 'the library that has the series already');
	await view.getByRole('button', { name: 'Anuluj' }).click();
	await p.waitForTimeout(5200);
	await p.getByRole('button', { name: 'Sprawdź seriale' }).click();
	await p.getByText(/^Do poprawy: \d+ z 2 seriali$/).waitFor();
	assert.match(await item('Lisia_Nora (2019) [tmdbid-4242]').innerText(), /Sezon 2: brakuje odcinków 2, 3\./);
	assert.match(await item('Stara Nora').innerText(), /nie ma roku[^]*Brakuje numeru serialu[^]*poster\.jpg/);
	await shot('7d-sprawdzanie-seriali', true);
	await p.getByRole('button', { name: 'Wróć do plików' }).click();
	step('the check of the series says what is missing');

	// ---- a whole folder, names left alone ----
	mkdirSync(at('chosen', 'Zdjęcia', 'Góry'), { recursive: true });
	writeFileSync(at('chosen', 'Zdjęcia', 'Góry', 'a.jpg'), 'a');
	writeFileSync(at('chosen', 'Zdjęcia', 'b.jpg'), 'b');
	await p.locator('.places').getByRole('link', { name: 'Wgrane pliki' }).click();
	await p.getByText('Folder jest pusty.').waitFor();
	await p.locator('.dropzone input[type=file]').nth(1).setInputFiles(at('chosen', 'Zdjęcia'));
	await view.getByRole('button', { name: 'Wgraj (2)' }).click();
	await gone(() => existsSync(join(uploads, 'Zdjęcia', 'Góry', 'a.jpg')) && existsSync(join(uploads, 'Zdjęcia', 'b.jpg')), 'the folder keeps its shape');
	step('a whole folder arrives as it was');

	// ---- several at once: move by clicking, then the bin with a second check ----
	await p.locator('.places').getByRole('link', { name: 'Filmy' }).click();
	await row('wakacje nad morzem.srt').locator('input').check();
	await row('wakacje nad morzem.webm').locator('input').check();
	await p.locator('.bulk').getByRole('button', { name: 'Przenieś' }).click();
	await view.getByRole('button', { name: 'Północny Szlak (2023)' }).click();
	await p.waitForTimeout(200);
	await shot('8-przenoszenie');
	await view.getByRole('button', { name: 'Przenieś tutaj' }).click();
	await gone(() => existsSync(join(movies, 'Północny Szlak (2023)', 'wakacje nad morzem.webm')) && existsSync(join(movies, 'Północny Szlak (2023)', 'wakacje nad morzem.srt')), 'both moved');
	await row('Rudy.Ogon.2024.1080p.mkv').getByRole('button', { name: /Co zrobić/ }).click();
	await shot('9-menu');
	await p.getByRole('button', { name: 'Zmień nazwę' }).click();
	await view.locator('input[name=name]').fill('Rudy Ogon (2024).mkv');
	await view.getByRole('button', { name: 'Zmień nazwę' }).click();
	await row('Rudy Ogon (2024).mkv').locator('input').check();
	await row('Bursztynowa Mgła').locator('input').check();
	await p.locator('.bulk').getByRole('button', { name: 'Do kosza' }).click();
	await view.getByRole('checkbox').check();
	await view.locator('input[name=totp]').fill(totp.generate({ timestamp: Date.now() + 30000 }));
	await view.getByRole('button', { name: 'Do kosza' }).click();
	await gone(() => !existsSync(join(movies, 'Rudy Ogon (2024).mkv')) && !existsSync(folder), 'both in the bin');
	await p.locator('.places').getByRole('button', { name: /Kosz/ }).click();
	await row('Rudy Ogon (2024).mkv').getByRole('button', { name: 'Przywróć' }).click();
	await view.getByRole('button', { name: 'Przywróć' }).click();
	await gone(() => existsSync(join(movies, 'Rudy Ogon (2024).mkv')), 'back from the bin');
	step('move, rename, bin and back');

	// ---- phone ----
	const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'pl-PL', colorScheme: 'dark', storageState: await ctx.storageState() });
	const m = await phone.newPage();
	await m.goto(base + '/maszyna/pliki');
	await m.getByText('Rudy Ogon (2024).mkv', { exact: true }).waitFor();
	const wide = () => m.evaluate(() => document.documentElement.scrollWidth);
	assert.equal(await wide(), 390);
	await m.screenshot({ path: `${outDir}/10-telefon.png`, fullPage: true });
	await m.goto(`${base}/maszyna/pliki?p=${encodeURIComponent(join(movies, 'Północny Szlak (2023)'))}`);
	await m.getByText('wakacje nad morzem.webm', { exact: true }).click();
	await m.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.3);
	assert.equal(await wide(), 390);
	await m.screenshot({ path: `${outDir}/11-telefon-film.png` });
	await m.getByRole('button', { name: 'Zamknij' }).click();
	await m.locator('.dropzone input[type=file]').first().setInputFiles([film, chosen('Północny.Szlak.2023.720p.mkv', 'y')]);
	await m.locator('.plan li').nth(1).waitFor();
	await m.waitForTimeout(800);
	await m.screenshot({ path: `${outDir}/12-telefon-dodawanie.png` });
	const small = await m.evaluate(() => [...document.querySelectorAll('dialog[open] button, dialog[open] label.tick')].filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent));
	assert.deepEqual(small, [], 'touch targets of 44 px');
	step('phone');

	assert.deepEqual(errors, []);
	await browser.close();
	console.log('files: ok');
} catch (e) {
	await page?.screenshot({ path: `${outDir}/blad.png` }).catch(() => {});
	console.error(e);
	process.exitCode = 1;
} finally {
	for (const c of procs) c.kill('SIGKILL');
	await new Promise((r) => setTimeout(r, 300));
	rmSync(dir, { recursive: true, force: true });
	process.exit();
}
