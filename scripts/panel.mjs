#!/usr/bin/env node
// One command to run the panel on your own computer: `npm run panel` (or double-click start-panel.bat on Windows).
// It downloads a newer panel when it was installed with `git clone`, installs what's missing, builds when
// the code changed, and starts the panel on http://localhost only. When the panel asks for it (button
// "Zaktualizuj i uruchom ponownie" in Ustawienia, exit code 75), it updates, rebuilds and starts it again.
// A new version that cannot be built or does not start is undone (scripts/panel-update.mjs).
import './check-node.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as util from 'node:util'; // whole: an old Node.js has no parseEnv and must get as far as the check below
import { answers, createSafeUpdate } from './panel-update.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
process.chdir(root);
// Tokens, accounts and copies of the database: only this user of the computer may read them (no effect on Windows).
process.umask(0o077);
const say = (/** @type {string} */ m) => console.log(`\n▶ ${m}`);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

if (!existsSync('.env')) {
	copyFileSync('.env.example', '.env');
	say('Utworzono plik .env z ustawieniami. O token GitHuba panel zapyta w przeglądarce po założeniu konta.');
}
try { chmodSync('.env', 0o600); } catch {}
/** Names set in the system, not in .env: these always win. */
const fixed = new Set(Object.keys(process.env));
process.loadEnvFile('.env');
const safe = createSafeUpdate(root, process.env.DATA_DIR || 'data');

/** Newest modification time of any file under a folder. @param {string} dir */
function newest(dir) {
	let t = 0;
	for (const e of readdirSync(dir, { withFileTypes: true })) {
		const p = join(dir, e.name);
		t = Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
	}
	return t;
}
/** A step of preparing the panel that failed; `detail` is the end of the program's own message. */
class StepError extends Error {
	/** @param {'install'|'build'} stage @param {string} command @param {string} detail */
	constructor(stage, command, detail) {
		super(`Nie udało się: npm ${command}. Przewiń wyżej, żeby zobaczyć błąd.${stage === 'install' ? '\nSprawdź, czy ten komputer ma internet, i uruchom panel jeszcze raz.' : ''}`);
		this.stage = stage;
		this.detail = detail;
	}
}
const run = (/** @type {'install'|'build'} */ stage, /** @type {string[]} */ args) => {
	/** @type {import('node:child_process').SpawnSyncOptionsWithStringEncoding} */
	const o = { stdio: ['inherit', 'inherit', 'pipe'], encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
	// npm.cmd needs a shell on Windows; the arguments are fixed words from this file, passed as one command line.
	const r = process.platform === 'win32' ? spawnSync(`${npm} ${args.join(' ')}`, { ...o, shell: true }) : spawnSync(npm, args, o);
	if (r.stderr) process.stderr.write(r.stderr);
	if (r.status !== 0) throw new StepError(stage, args.join(' '), r.stderr || r.error?.message || '');
};

const git = (/** @type {string[]} */ args) => spawnSync('git', args, { encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });

/**
 * Download a newer panel from GitHub, if it was installed with git. Never fatal: offline is fine.
 * @param {boolean} [asked] the button in Ustawienia was clicked: PANEL_AUTO_UPDATE=0 turns off only updates on start
 */
async function update(asked = false) {
	if (!existsSync('.git') || (!asked && process.env.PANEL_AUTO_UPDATE === '0')) return;
	const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout?.trim() || 'main';
	say('Sprawdzam, czy jest nowsza wersja panelu…');
	const f = git(['fetch', '--quiet', 'origin', branch]);
	if (f.error || f.status !== 0) {
		const auth = /could not read Username|Authentication failed|terminal prompts disabled/i.test(f.stderr || '');
		console.log('  Nie udało się połączyć z GitHubem (to nic, uruchamiam obecną wersję).' + (f.error ? ' Czy Git jest zainstalowany?' : auth ? ' Git nie pamięta logowania: wpisz `git config --global credential.helper manager`, potem `git fetch` i zaloguj się.' : ''));
		return;
	}
	const behind = Number(git(['rev-list', '--count', `HEAD..origin/${branch}`]).stdout?.trim()) || 0;
	if (!behind) return console.log('  Masz najnowszą wersję.');
	if (!asked && safe.isBad(git(['rev-parse', `origin/${branch}`]).stdout?.trim())) {
		console.log('  Najnowsza wersja ostatnio się nie uruchomiła, więc zostaję przy działającej. Poprawiona pobierze się sama.');
		return;
	}
	// Line-ending-only differences (Windows) don't count as your own changes.
	if (git(['diff', '--quiet', '--ignore-cr-at-eol', 'HEAD']).status !== 0) {
		console.log(`  Jest nowa wersja (zmian: ${behind}), ale w folderze panelu są zmienione pliki, więc nie aktualizuję automatycznie.`);
		return;
	}
	const from = safe.head();
	const to = git(['rev-parse', `origin/${branch}`]).stdout?.trim();
	if (!(await safe.begin(from, to))) {
		const last = safe.read().last;
		console.log(`  Nie aktualizuję: ${last?.stage === 'space' ? 'na dysku jest za mało miejsca' : 'nie udało się zrobić kopii, do której można by wrócić'} (${last?.detail}). Uruchamiam obecną wersję.`);
		return;
	}
	// Exactly the version that was checked above, not one that came a second later.
	let p = git(['merge', '--ff-only', '--quiet', to]);
	if (p.status !== 0 && git(['diff', '--quiet', 'HEAD']).status !== 0) {
		// Only line endings differ (checked above), but git still refuses to overwrite such files: refresh them.
		git(['reset', '--hard', '--quiet', 'HEAD']);
		p = git(['merge', '--ff-only', '--quiet', to]);
	}
	if (p.status === 0) safe.pulled();
	else safe.pullFailed(p.stderr || '');
	console.log(p.status === 0 ? `  Pobrano nową wersję (zmian: ${behind}).` : `  Nie udało się pobrać nowej wersji: ${(p.stderr || '').trim()}`);
}

/** Install libraries and build when anything changed since the last build. */
function prepare() {
	// npm writes this file last, so without it the last install was cut off half-way (window closed, no internet).
	if (!existsSync('node_modules/.package-lock.json') || statSync('package-lock.json').mtimeMs > statSync('node_modules').mtimeMs) {
		say('Instaluję potrzebne biblioteki (tylko za pierwszym razem, ok. 1 minuty)…');
		safe.keepLibraries();
		run('install', ['ci', '--no-audit', '--no-fund']);
	}
	const changed = Math.max(newest('src'), statSync('vite.config.js').mtimeMs, statSync('package.json').mtimeMs);
	if (!existsSync('build/index.js') || changed > statSync('build/index.js').mtimeMs) {
		say('Buduję panel…');
		run('build', ['run', 'build']);
	}
}

/** Prepare the panel; when a freshly downloaded version cannot be built, go back to the one that worked. */
async function prepareOrGoBack() {
	try {
		prepare();
		safe.built();
	} catch (e) {
		// Anything that goes wrong here with a new version is a reason to go back, a full disk too.
		if (!(e instanceof StepError) && !safe.pending()) throw e;
		const { message, stage, detail } = e instanceof StepError ? e : { message: String(e), stage: /** @type {const} */ ('build'), detail: String(e) };
		console.error('\n' + message);
		if (!(await safe.goBack(stage, detail))) process.exit(1);
		say('Nowa wersja się nie zbudowała. Wracam do poprzedniej, która działała…');
		try {
			prepare();
		} catch (e2) {
			console.error('\n' + /** @type {Error} */ (e2).message);
			process.exit(1);
		}
	}
}

const port = process.env.PORT || '3000';
// Locally the panel listens only on this computer, unless PANEL_HOST opens it to the network.
const host = process.env.PANEL_HOST || '127.0.0.1';
const origin = process.env.ORIGIN || `http://localhost:${port}`;
// Open to the network without a fixed address: other devices use this computer's own address, so signing in
// must work there too, not only on localhost (src/lib/server/same-site.js).
const lan = !process.env.ORIGIN && !/^(127\.|localhost$|::1$)/.test(host);
// Another panel (or another program) already on this port: say so plainly instead of a Node stack trace.
async function needPort() {
	const free = await new Promise((done) => {
		const t = createServer();
		t.once('error', () => done(false));
		t.listen(Number(port), host, () => t.close(() => done(true)));
	});
	if (free) return;
	// Our own panel already runs (e.g. as the tray icon): just open it instead of an error.
	const ours = await fetch(`http://127.0.0.1:${port}/login`, { signal: AbortSignal.timeout(3000) })
		.then(async (r) => /LisekMovie Panel/.test(await r.text()))
		.catch(() => false);
	if (ours) {
		say(`Panel już działa (np. jako ikona w zasobniku obok zegara). Otwieram ${origin}`);
		if (!process.env.PANEL_NO_BROWSER) openBrowser();
		process.exit(0);
	}
	say(`Port ${port} jest zajęty: panel już działa w innym oknie (otwórz ${origin}) albo port zajął inny program.`);
	console.log('  Zamknij tamto okno panelu (Ctrl+C) i uruchom „npm run panel” jeszcze raz.');
	console.log('  Nie możesz go znaleźć? W PowerShell: Get-NetTCPConnection -LocalPort ' + port + ' | Select OwningProcess, a potem Stop-Process -Id <numer>.');
	console.log('  Albo uruchom panel na innym porcie: ustaw PORT=3001 w pliku .env.');
	process.exit(1);
}
// First of all: a second window must not touch the files of a panel that is running, least of all in the middle of an update.
await needPort();
await safe.recover();
// An update that was cut off is finished first.
if (!safe.pending()) await update();
await prepareOrGoBack();
// Building takes minutes, and the port may be taken by now.
await needPort();
say(`Panel działa: ${origin}  (zamknij to okno albo naciśnij Ctrl+C, żeby go wyłączyć)`);

/** How long a new version must keep working before the old one is thrown away. */
const TRIAL = 1000 * (Number(process.env.PANEL_TRIAL_SECONDS) >= 0 && process.env.PANEL_TRIAL_SECONDS ? Number(process.env.PANEL_TRIAL_SECONDS) : 30);
/** @type {import('node:child_process').ChildProcess} */
let child;
/** Someone is closing the panel: a stop now is not a failed start. */
let stopping = false;
/** Stopped to be started again with changed settings. */
let reloading = false;
/** This version has worked since the panel was opened, so a sudden stop is a crash, not a wrong setting. */
let worked = false;
/** When it crashed lately. @type {number[]} */
let crashes = [];
/** Start again after a crash, each time a little later. False when it keeps crashing: then someone must look. */
function restartAfterCrash(/** @type {string} */ how) {
	if (!worked) return false;
	crashes = [...crashes.filter((t) => Date.now() - t < 10 * 60e3), Date.now()];
	if (crashes.length > 5) {
		say('Panel wyłączył się 6 razy w ciągu 10 minut, więc przestaję go uruchamiać. Przyczyna jest wyżej w tym oknie.');
		return false;
	}
	const wait = [1, 5, 15, 30, 60][crashes.length - 1];
	say(`Panel nagle się wyłączył (${how}). Uruchamiam go ponownie za ${wait} s…`);
	setTimeout(() => (stopping ? process.exit(0) : startServer()), wait * 1000);
	return true;
}
/** Settings saved while the panel was running (e.g. a new token) also count after a crash. */
function readEnv() {
	try {
		for (const [k, v] of Object.entries(util.parseEnv(readFileSync('.env', 'utf8')))) if (!fixed.has(k)) process.env[k] = v;
	} catch {}
}
function startServer() {
	readEnv();
	let errors = '';
	let alive = true;
	let undoing = false;
	let answered = false;
	/** So the check knows that it is this panel that answers. */
	const boot = randomBytes(16).toString('hex');
	const me = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], {
		stdio: ['inherit', 'inherit', 'pipe'],
		// Open pages keep a connection for live updates: when closing, wait for them only a moment.
		env: { BODY_SIZE_LIMIT: '40M', SHUTDOWN_TIMEOUT: '3', ...process.env, HOST: host, PORT: port, ORIGIN: origin, PANEL_LAN: lan ? '1' : '0', PANEL_SUPERVISED: '1', PANEL_BOOT: boot }
	});
	child = me;
	me.stderr?.on('data', (d) => {
		process.stderr.write(d);
		errors = (errors + d).slice(-4000);
	});
	/** A new version that did not start: put the old one back and start it. */
	const undo = async () => {
		if (!(await safe.goBack('start', errors))) return false;
		say('Nowa wersja się nie uruchomiła. Wracam do poprzedniej, która działała…');
		await prepareOrGoBack();
		if (!stopping) startServer();
		return true;
	};
	me.on('exit', async (code, signal) => {
		alive = false;
		if (stopping) return process.exit(code ?? 0);
		if (reloading) {
			reloading = false;
			say('Zmieniły się ustawienia, uruchamiam panel ponownie…');
			return startServer();
		}
		// Someone already works in the new version and asked for a restart: it has proved itself.
		if (code === 75 && answered && !undoing) safe.healthy();
		if (undoing || safe.pending()) {
			if (await undo()) return;
		} else if (code === 75) {
			say('Aktualizuję panel na prośbę z Ustawień…');
			await update(true);
			await prepareOrGoBack();
			say(`Panel działa: ${origin}`);
			return startServer();
		} else if ((code || signal) && signal !== 'SIGINT' && signal !== 'SIGTERM' && restartAfterCrash(signal ?? `kod ${code}`)) return;
		process.exit(code ?? 1);
	});
	const probe = `http://${host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '[::1]' : host.includes(':') ? `[${host}]` : host}:${port}`;
	const trial = safe.pending();
	/** @param {string} why */
	const giveUp = (why) => {
		if (!alive || !safe.pending()) return;
		errors += `\n${why}`;
		undoing = true;
		me.kill();
		// A program that hangs does not listen to a polite request.
		setTimeout(() => alive && me.kill('SIGKILL'), 10e3).unref();
	};
	answers(probe, () => alive, trial ? { boot } : {}).then(async (ok) => {
		if (!ok) return giveUp('Panel nie odpowiedział w 90 sekund od startu.');
		worked = answered = true;
		if (trial) {
			await new Promise((r) => setTimeout(r, TRIAL));
			if (!alive) return;
			if (!(await answers(probe, () => alive, { boot, ms: 20e3 }))) return giveUp('Panel wystartował, ale po chwili przestał odpowiadać.');
		}
		safe.healthy();
	});
}
startServer();

// `npm run connect` changes .env and leaves this file: start the server again with the new settings.
const request = join(process.env.DATA_DIR || 'data', 'restart-request');
rmSync(request, { force: true });
setInterval(() => {
	if (reloading || stopping || !existsSync(request) || child.exitCode !== null || child.signalCode !== null) return;
	rmSync(request, { force: true });
	reloading = true;
	child.kill();
}, 1000).unref();
if (!process.env.PANEL_NO_BROWSER) setTimeout(openBrowser, 2500);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => {
	stopping = true;
	if (child.exitCode !== null || child.signalCode !== null) process.exit(0); // waiting to start again after a crash
	child.kill(/** @type {NodeJS.Signals} */ (s));
});

function openBrowser() {
	const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', origin]] : process.platform === 'darwin' ? ['open', [origin]] : ['xdg-open', [origin]];
	spawn(/** @type {string} */ (cmd[0]), /** @type {string[]} */ (cmd[1]), { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
