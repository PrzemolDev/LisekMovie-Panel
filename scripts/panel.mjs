#!/usr/bin/env node
// One command to run the panel on your own computer: `npm run panel` (or double-click start-panel.bat on Windows).
// It installs what's missing, builds when the code changed, and starts the panel on http://localhost only.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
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
	const r = spawnSync(npm, args, { stdio: 'inherit', shell: process.platform === 'win32' });
	if (r.status !== 0) {
		console.error(`\nNie udało się: npm ${args.join(' ')}. Przewiń wyżej, żeby zobaczyć błąd.`);
		process.exit(1);
	}
};

if (!existsSync('node_modules') || statSync('package-lock.json').mtimeMs > statSync('node_modules').mtimeMs) {
	say('Instaluję potrzebne biblioteki (tylko za pierwszym razem, ok. 1 minuty)…');
	run(['ci', '--no-audit', '--no-fund']);
}
if (!existsSync('build/index.js') || newest('src') > statSync('build/index.js').mtimeMs) {
	say('Buduję panel…');
	run(['run', 'build']);
}

const port = process.env.PORT || '3000';
// Locally the panel listens only on this computer, never on the network.
const host = process.env.PANEL_HOST || '127.0.0.1';
const origin = process.env.ORIGIN || `http://localhost:${port}`;
say(`Panel działa: ${origin}  (zamknij to okno albo naciśnij Ctrl+C, żeby go wyłączyć)`);

const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'build/index.js'], {
	stdio: 'inherit',
	env: { ...process.env, HOST: host, PORT: port, ORIGIN: origin }
});
if (!process.env.PANEL_NO_BROWSER) {
	setTimeout(() => {
		const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', origin]] : process.platform === 'darwin' ? ['open', [origin]] : ['xdg-open', [origin]];
		spawn(/** @type {string} */ (cmd[0]), /** @type {string[]} */ (cmd[1]), { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
	}, 2500);
}
child.on('exit', (code) => process.exit(code ?? 0));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(/** @type {NodeJS.Signals} */ (s)));
