#!/usr/bin/env node
// One command to run the panel on your own computer: `npm run panel` (or double-click start-panel.bat on Windows).
// It downloads a newer panel when it was installed with `git clone`, installs what's missing, builds when
// the code changed, and starts the panel on http://localhost only. When the panel asks for it (button
// "Zaktualizuj i uruchom ponownie" in Ustawienia, exit code 75), it updates, rebuilds and starts it again.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
process.chdir(root);
const say = (/** @type {string} */ m) => console.log(`\n▶ ${m}`);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) {
	console.error(`\nPotrzebny jest Node.js 22.13 albo nowszy (masz ${process.versions.node}).\nPobierz wersję LTS z https://nodejs.org i uruchom panel jeszcze raz.\n`);
	process.exit(1);
}

if (!existsSync('.env')) {
	copyFileSync('.env.example', '.env');
	say('Utworzono plik .env. Wpisz w nim swój token GitHuba (GITHUB_TOKEN=...), żeby panel miał większy limit zapytań.');
}
process.loadEnvFile('.env');

/** Newest modification time of any file under a folder. @param {string} dir */
function newest(dir) {
	let t = 0;
	for (const e of readdirSync(dir, { withFileTypes: true })) {
		const p = join(dir, e.name);
		t = Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
	}
	return t;
}
const run = (/** @type {string[]} */ args) => {
	// npm.cmd needs a shell on Windows; the arguments are fixed words from this file, passed as one command line.
	const r = process.platform === 'win32' ? spawnSync(`${npm} ${args.join(' ')}`, { stdio: 'inherit', shell: true }) : spawnSync(npm, args, { stdio: 'inherit' });
	if (r.status !== 0) {
		console.error(`\nNie udało się: npm ${args.join(' ')}. Przewiń wyżej, żeby zobaczyć błąd.`);
		process.exit(1);
	}
};

const git = (/** @type {string[]} */ args) => spawnSync('git', args, { encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });

/**
 * Download a newer panel from GitHub, if it was installed with git. Never fatal: offline is fine.
 * @param {boolean} [asked] the button in Ustawienia was clicked: PANEL_AUTO_UPDATE=0 turns off only updates on start
 */
function update(asked = false) {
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
	// Line-ending-only differences (Windows) don't count as your own changes.
	if (git(['diff', '--quiet', '--ignore-cr-at-eol', 'HEAD']).status !== 0) {
		console.log(`  Jest nowa wersja (zmian: ${behind}), ale w folderze panelu są zmienione pliki, więc nie aktualizuję automatycznie.`);
		return;
	}
	const p = git(['pull', '--ff-only', '--quiet', 'origin', branch]);
	console.log(p.status === 0 ? `  Pobrano nową wersję (zmian: ${behind}).` : `  Nie udało się pobrać nowej wersji: ${(p.stderr || '').trim()}`);
}

/** Install libraries and build when anything changed since the last build. */
function prepare() {
	if (!existsSync('node_modules') || statSync('package-lock.json').mtimeMs > statSync('node_modules').mtimeMs) {
		say('Instaluję potrzebne biblioteki (tylko za pierwszym razem, ok. 1 minuty)…');
		run(['ci', '--no-audit', '--no-fund']);
	}
	const changed = Math.max(newest('src'), statSync('vite.config.js').mtimeMs, statSync('package.json').mtimeMs);
	if (!existsSync('build/index.js') || changed > statSync('build/index.js').mtimeMs) {
		say('Buduję panel…');
		run(['run', 'build']);
	}
}

update();
prepare();

const port = process.env.PORT || '3000';
// Locally the panel listens only on this computer, never on the network.
const host = process.env.PANEL_HOST || '127.0.0.1';
const origin = process.env.ORIGIN || `http://localhost:${port}`;
// Another panel (or another program) already on this port: say so plainly instead of a Node stack trace.
const free = await new Promise((done) => {
	const t = createServer();
	t.once('error', () => done(false));
	t.listen(Number(port), host, () => t.close(() => done(true)));
});
if (!free) {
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
say(`Panel działa: ${origin}  (zamknij to okno albo naciśnij Ctrl+C, żeby go wyłączyć)`);

/** @type {import('node:child_process').ChildProcess} */
let child;
function startServer() {
	child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], {
		stdio: 'inherit',
		env: { BODY_SIZE_LIMIT: '40M', ...process.env, HOST: host, PORT: port, ORIGIN: origin, PANEL_SUPERVISED: '1' }
	});
	child.on('exit', (code) => {
		if (code === 75) {
			say('Aktualizuję panel na prośbę z Ustawień…');
			update(true);
			prepare();
			say(`Panel działa: ${origin}`);
			return startServer();
		}
		process.exit(code ?? 0);
	});
}
startServer();
if (!process.env.PANEL_NO_BROWSER) setTimeout(openBrowser, 2500);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(/** @type {NodeJS.Signals} */ (s)));

function openBrowser() {
	const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', origin]] : process.platform === 'darwin' ? ['open', [origin]] : ['xdg-open', [origin]];
	spawn(/** @type {string} */ (cmd[0]), /** @type {string[]} */ (cmd[1]), { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
