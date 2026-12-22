#!/usr/bin/env node
// Connects this computer's panel to the server's machine, from the first question to "it works":
// `npm run connect`, or double-click podlacz-serwer.bat on Windows.
//
// It asks for the machine's address and login, checks the way there, installs on the machine everything the panel
// uses, saves the settings in .env, restarts the panel and says in one sentence what works and what is missing.
// Safe to run again: it repairs and updates what is there.
//
// The password is typed only into ssh's and sudo's own prompts; this script never sees it. So that ssh asks once and
// not at every step, the first step allows a second key for this run only (data/setup_key). It is taken off the
// machine at the end, and stops working by itself after two hours if that could not be done.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { connect as tcp } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { envText, parseTarget, report } from './connect-text.mjs';
import { agentInstall, allowKey, dropKey, ensureKey, have, payload, rootInstall, terminalInstall } from './host-install.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
process.umask(0o077);
if (!existsSync('.env')) copyFileSync('.env.example', '.env');
const saved = /** @type {Record<string, string>} */ (parseEnv(readFileSync('.env', 'utf8')));
for (const [k, v] of Object.entries(saved)) process.env[k] ??= v;
const { hostConfig, sshArgs, sshRun } = await import('../src/lib/server/host.js');
const { createServerProbe } = await import('../src/lib/server/lisekserver.js');

const dataDir = resolve(process.env.DATA_DIR || 'data');
mkdirSync(dataDir, { recursive: true });
const setupKey = join(dataDir, 'setup_key');
// However the program ends (wrong password too), this run's key does not stay on this computer.
process.on('exit', () => {
	rmSync(setupKey, { force: true });
	rmSync(setupKey + '.pub', { force: true });
});
const say = (/** @type {string} */ m) => console.log(`\n▶ ${m}`);

/** @param {string} msg @returns {never} */
function stop(msg) {
	console.error(`\n✖ ${msg}\n\nNic nie szkodzi: popraw to i uruchom ten program jeszcze raz.`);
	process.exit(1);
}
/** One question. The keyboard is given back before ssh needs it. @param {string} q @param {string} [def] what Enter means */
async function ask(q, def = '') {
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	rl.on('SIGINT', () => process.exit(130));
	const a = (await rl.question(`${q}${def ? ` [Enter = ${def}]` : ''}: `)).trim();
	rl.close();
	return a || def;
}
const yes = async (/** @type {string} */ q) => !/^n/i.test(await ask(`${q} (tak/nie)`, 'tak'));

console.log(`
LisekMovie Panel: podłączenie do maszyny z serwerem
===================================================
Przygotuj to, co dostałeś od kolegi: adres maszyny, login i hasło.
Jeśli maszyna jest w innej sieci, włącz najpierw WireGuard.`);
if (!have('ssh')) stop('Na tym komputerze nie ma programu ssh. W Windows: Ustawienia → System → Funkcje opcjonalne → dodaj „Klient OpenSSH”.');

// ---- 1. where ----
const before = saved.LISEK_HOST_SSH?.trim() || '';
const [oldUser, oldHost] = before.split('@');
console.log('');
let where = null;
while (!where) {
	where = parseTarget(await ask('Adres maszyny, np. 192.168.1.20', oldHost || ''), process.env.LISEK_HOST_SSH_PORT);
	if (!where) console.log('  To nie wygląda jak adres. Wpisz same cyfry z kropkami albo nazwę, bez http://');
}
let user = where.user;
while (!/^[A-Za-z0-9._-]+$/.test(user)) user = await ask('Login na maszynie, np. lisek', oldUser || '');
const target = `${user}@${where.host}`;

say(`Sprawdzam, czy widać maszynę ${where.host}…`);
const seen = await new Promise((done) => {
	const s = tcp({ host: where.host, port: where.port, timeout: 7000 });
	s.once('connect', () => { s.destroy(); done(''); });
	s.once('timeout', () => { s.destroy(); done('timeout'); });
	s.once('error', (e) => done(/** @type {any} */ (e).code || 'error'));
});
if (seen === 'ECONNREFUSED') stop(`Maszyna odpowiada, ale nie ma na niej zdalnego logowania (SSH) na porcie ${where.port}. Poproś kolegę, żeby na niej wpisał:\n    sudo apt install openssh-server`);
if (seen === 'ENOTFOUND' || seen === 'EAI_AGAIN') stop(`Nie ma takiego adresu: ${where.host}. Sprawdź, czy nie ma literówki.`);
if (seen) stop('Maszyna nie odpowiada. Sprawdź po kolei: czy jest włączona, czy adres jest dobry i czy na tym komputerze działa WireGuard.');
console.log('  Widać ją.');

// ---- 2. what will be done ----
console.log(`
Co się stanie na maszynie ${where.host}:
  • panel dostanie własny klucz, który pozwala tylko na czynności z listy, a nie na wszystko,
  • doinstalują się brakujące programy: python3, curl, ffmpeg, lm-sensors, smartmontools, acl, postgresql-client, pciutils,
  • zainstaluje się pomocnik do restartu, aktualizacji, kopii bazy i sprzątania,
  • włączy się odczyt stanu dysków.
Filmy, konta i ustawienia serwera zostają bez zmian.
`);
if (!(await yes('Zaczynamy?'))) process.exit(0);
const noSleep = await yes('Wyłączyć usypianie tej maszyny? Uśpiony serwer nie odtwarza filmów');
const terminal = await yes('Włączyć terminal maszyny w panelu? Tylko dla administratora, po haśle i kodzie');

// ---- 3. the first way in: the only step that needs ssh's password ----
Object.assign(process.env, { LISEK_HOST_SSH: target, LISEK_HOST_SSH_PORT: String(where.port) });
const cfg = hostConfig(dataDir);
let pub = '', termPub = '', setupPub = '';
try {
	rmSync(setupKey, { force: true });
	rmSync(setupKey + '.pub', { force: true });
	pub = ensureKey(cfg.key, 'lisekmovie-panel');
	setupPub = ensureKey(setupKey, 'lisekmovie-panel-setup');
	if (terminal) termPub = ensureKey(join(dataDir, 'host_term_key'), 'lisekmovie-panel-terminal');
} catch (e) {
	stop(/** @type {Error} */ (e).message);
}
const ssh = ['-p', String(cfg.port), '-o', 'StrictHostKeyChecking=accept-new', '-o', `UserKnownHostsFile=${cfg.knownHosts}`, '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', '-o', 'LogLevel=ERROR'];
const byKey = [...ssh, '-i', setupKey, '-o', 'IdentitiesOnly=yes', '-o', 'IdentityAgent=none', '-o', 'BatchMode=yes'];
/** @param {string[]} args @param {string} [stdin] @returns {Promise<number>} */
const run = (args, stdin) => new Promise((done) => {
	const p = spawn('ssh', args, { stdio: [stdin == null ? 'inherit' : 'pipe', 'inherit', 'inherit'] });
	p.stdin?.on('error', () => {});
	if (stdin != null) p.stdin?.end(stdin);
	p.on('close', (c) => done(c ?? 1));
	p.on('error', () => done(1));
});

// Another machine, or the same one with a system installed again, shows another identity. ssh is asked first without
// a password: the person should not type it to a machine that is not the expected one.
if (before && where.host !== oldHost && existsSync(cfg.knownHosts)) renameSync(cfg.knownHosts, cfg.knownHosts + '.old');
const knock = spawnSync('ssh', ['-o', 'LogLevel=INFO', ...ssh, '-o', 'BatchMode=yes', '-o', 'PreferredAuthentications=none', target, 'true'], { encoding: 'utf8', timeout: 20000 });
if (/HOST IDENTIFICATION HAS CHANGED|Host key verification failed/i.test(knock.stderr || '')) {
	console.log('\n⚠ Pod tym adresem jest teraz inny system niż poprzednio. To normalne, jeśli kolega wymienił maszynę albo zainstalował system od nowa.');
	if (!/^t/i.test(await ask('Czy tak było? Jeśli nie wiesz, zapytaj go i wpisz „nie” (tak/nie)'))) stop('Przerwane, hasło nigdzie nie poszło.');
	renameSync(cfg.knownHosts, cfg.knownHosts + '.old');
} else if (/Permission denied/i.test(knock.stderr || '') && !/password|keyboard-interactive/i.test(knock.stderr)) {
	stop('Maszyna nie przyjmuje logowania hasłem. Poproś kolegę, żeby włączył je na chwilę (PasswordAuthentication yes w ustawieniach ssh). Po podłączeniu można je znowu wyłączyć.');
} else if (/kex_exchange_identification|Connection (closed|reset)/i.test(knock.stderr || '')) {
	stop('Maszyna przerwała połączenie, zanim można było wpisać hasło. Poczekaj minutę i spróbuj jeszcze raz. Jeśli to się powtarza, poproś kolegę, żeby uruchomił maszynę ponownie i sprawdził, czy nie blokuje Twojego komputera (firewall, fail2ban).');
}

// `expiry-time`: should the end of this program never come, the key stops working by itself.
const thisRunOnly = `
command -v base64 >/dev/null
${allowKey(`"expiry-time=\\"$(date -d '+2 hours' +%Y%m%d%H%M)\\",restrict,pty"`, setupPub)}`;
say(`Łączę się jako ${target}. Wpisz hasło do maszyny i naciśnij Enter. Podczas pisania nic nie widać, to normalne.`);
if (await run([...ssh, '-o', 'PubkeyAuthentication=no', '-o', 'NumberOfPasswordPrompts=3', target, 'bash -s'], agentInstall(root, pub) + thisRunOnly)) stop('Nie udało się zalogować albo zapisać plików na maszynie. Sprawdź login i hasło u kolegi.');

let failed = '';
let status = /** @type {any} */ (null);
try {
	status = await sshRun(cfg, 'status');
	console.log(`  Połączono z: ${status.hostname}.`);

	// ---- 4. everything that needs the administrator ----
	const put = (/** @type {string} */ name, /** @type {string} */ b64) => `echo '${b64}' | base64 -d > "$HOME/.lisek-panel/${name}"\n`;
	const svc = status.service?.manager === 'system' ? status.service.name : '';
	const files = 'set -e\numask 077\n'
		+ put('root-helper.new', payload(root, 'lisek-panel-root.sh'))
		+ put('root-install.sh', Buffer.from(rootInstall(svc, user)).toString('base64'))
		+ put('setup-smart.sh', payload(root, 'setup-smart.sh'))
		+ put('prepare-machine.sh', payload(root, 'prepare-machine.sh'))
		+ (terminal ? `(\n${terminalInstall(root, termPub)})\n` : '');
	if (await run([...byKey, target, 'bash -s'], files)) throw new Error('Nie udało się skopiować plików na maszynę.');
	const code = await run([...byKey, '-t', target, `bash "$HOME/.lisek-panel/prepare-machine.sh" ${noSleep ? 1 : 0}`]);
	if (code === 21) failed = `Login „${user}” nie ma praw administratora (sudo) albo hasło było złe. Poproś kolegę, żeby na maszynie wpisał:\n    sudo usermod -aG sudo ${user}`;
	else if (code) failed = 'Połączenie z maszyną zostało przerwane w trakcie instalacji.';
} catch (e) {
	failed = /** @type {Error} */ (e).message;
} finally {
	const left = await run([...byKey, target, 'bash -s'], dropKey(setupPub) + 'cd "$HOME/.lisek-panel" && rm -f prepare-machine.sh root-install.sh setup-smart.sh root-helper.new packages.log\n');
	if (left) console.log('Jednorazowego klucza nie udało się usunąć z maszyny. Przestanie działać sam po 2 godzinach.');
	rmSync(setupKey, { force: true });
	rmSync(setupKey + '.pub', { force: true });
}

// ---- 5. settings of the panel ----
say('Zapisuję ustawienia panelu…');
status = await sshRun(cfg, 'status').catch(() => status);
const port = status?.system?.port || 8096;
let url = `http://${where.host}:${port}`;
/** @param {string} u */
const probe = async (u) => {
	const p = createServerProbe({ url: u, log: () => {} });
	const st = await p.check();
	return { ok: st.ok, error: st.error };
};
let server = await probe(url);
const oldUrl = saved.LISEK_SERVER_URL?.trim() || '';
if (!server.ok && oldUrl && oldUrl !== url && (!before || where.host === oldHost)) {
	const other = await probe(oldUrl);
	if (other.ok) [server, url] = [other, oldUrl];
}
let statsKey = '';
if (server.ok) {
	console.log('\nStatystyki oglądania są dodatkiem. Potrzebują klucza, który kolega robi w panelu admina serwera (zakładka API, uprawnienie „stats”).');
	statsKey = (await ask('Wklej klucz albo naciśnij Enter, żeby pominąć')).replace(/\s/g, '');
	if (statsKey && !/^[\x21-\x7e]{8,200}$/.test(statsKey)) statsKey = '';
}
// A key from another server is of no use here.
const moved = !!before && oldHost !== where.host;
const oldKey = saved.LISEK_STATS_KEY?.trim() || '';
writeFileSync('.env', envText(readFileSync('.env', 'utf8'), {
	LISEK_HOST_SSH: target,
	LISEK_HOST_SSH_PORT: String(where.port),
	LISEK_SERVER_URL: url,
	PANEL_ACTIONS: '1',
	...(terminal ? { PANEL_TERMINAL: '1' } : {}),
	...(statsKey || (moved && oldKey) ? { LISEK_STATS_KEY: statsKey } : {}),
	// The old machine's display name would mislead; empty = the machine's own name.
	...(moved && saved.LISEK_HOST_NAME?.trim() ? { LISEK_HOST_NAME: '' } : {})
}), { mode: 0o600 });
console.log('  Zapisane. Poprzednie wartości zostały w pliku .env jako komentarze.');

// A running panel started by a new enough launcher starts again by itself (scripts/panel.mjs).
const request = join(dataDir, 'restart-request');
writeFileSync(request, '');
let restarted = false;
for (let i = 0; i < 12 && !restarted; i++) {
	await new Promise((r) => setTimeout(r, 500));
	restarted = !existsSync(request);
}
rmSync(request, { force: true });

// ---- 6. the verdict ----
say('Sprawdzam, czy wszystko działa…');
const diag = await sshRun(cfg, 'diag', 60000).catch(() => null);
let termOk = !terminal;
if (terminal) termOk = /"terminal":1/.test(spawnSync('ssh', sshArgs({ ...cfg, key: join(dataDir, 'host_term_key') }, 'version'), { encoding: 'utf8', timeout: 20000 }).stdout || '');
let statsError = null;
if (server.ok && (statsKey || (!moved && oldKey))) {
	const p = createServerProbe({ url, statsKey: statsKey || oldKey, log: () => {} });
	await p.check();
	statsError = p.stats().error ?? null;
}
const r = report({ status, diag, server: { ok: server.ok, url, error: server.error }, terminal, termOk, failed, statsError });
console.log('');
for (const l of r.lines) console.log(`  ${l.ok ? '✔' : '✖'} ${l.text}`);
console.log(`\n${r.ok ? '✔ DZIAŁA.' : '⚠ BRAKUJE: ' + r.missing.join(', ') + '.'}`);
for (const n of r.next) console.log(`\n${n}`);
console.log(restarted
	? '\nPanel właśnie uruchomił się ponownie z nowymi ustawieniami. Otwórz go i wejdź w zakładkę Maszyna.'
	: '\nUruchom teraz panel ponownie: prawy przycisk na ikonie lisa przy zegarze → „Uruchom ponownie”. Gdy ikony nie ma, kliknij dwa razy start-panel.bat.');
if (!r.ok) console.log('Gdy braki będą usunięte, uruchom ten program jeszcze raz. Adres i login będą już wpisane.');
process.exit(r.ok ? 0 : 2);
