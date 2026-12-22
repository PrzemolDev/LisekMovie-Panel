#!/usr/bin/env node
// Connects the panel to the machine that runs the LisekMovie server (the "Maszyna" tab).
//
//   npm run host-setup                      install or update the agent, allow the panel's key
//   npm run host-setup -- --new-machine     the server moved to another machine (or its system was installed again):
//                                           asks for the new address, saves it in .env and installs the agent there
//   npm run host-setup -- --root            install the root helper (restart services, clean the disk; asks for the sudo password)
//   npm run host-setup -- --remove          take the key and the agent off the machine
//   npm run host-setup -- --terminal        allow the browser terminal (Etap 4): a second key that may only open
//                                           a shell as this user, through ~/.lisek-panel/terminal.sh, with a time limit
//   npm run host-setup -- --terminal-off    take the terminal key and script off the machine again
//
// It makes an SSH key for the panel (data/host_key), copies deploy/host-agent/lisek-host-agent.sh to
// ~/.lisek-panel/agent.sh on the machine and adds the key to ~/.ssh/authorized_keys with
// command="…agent.sh",restrict: that key can run only the agent, never a shell.
// The machine's password is typed only into ssh's own prompt. This script never sees or saves it.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, appendFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setEnvValue } from './env-file.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const envFile = join(root, '.env');
/** @type {Record<string, string>} */
const env = {};
if (existsSync(envFile)) {
	for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
		const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
		if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
	}
}
for (const k of Object.keys(env)) process.env[k] ??= env[k];
const { hostConfig, sshRun } = await import('../src/lib/server/host.js');

const args = process.argv.slice(2);
const dataDir = resolve(process.env.DATA_DIR || 'data');
mkdirSync(dataDir, { recursive: true });

let target = process.env.LISEK_HOST_SSH?.trim() || '';
const TARGET = /^[A-Za-z0-9._-]+@[A-Za-z0-9.:_-]+$/;

// The server moved: new address, and the old machine's identity is no longer expected there.
const newMachine = args.includes('--new-machine');
if (newMachine) {
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	const lines = rl[Symbol.asyncIterator]();
	/** @param {string} q */
	const askFor = async (q) => {
		process.stdout.write(q);
		return String((await lines.next()).value ?? '').trim();
	};
	console.log('Podłączam panel do nowej maszyny. Przygotuj jej adres i nazwę użytkownika (login). O hasło zapyta dopiero ssh.\n');
	const next = (await askFor(`Użytkownik i adres nowej maszyny (np. lisek@192.168.1.20)${target ? `, Enter = bez zmian (${target})` : ''}: `)) || target;
	if (!TARGET.test(next)) fail('To nie wygląda jak użytkownik@adres.');
	const oldHost = target.split('@')[1] ?? '', host = next.split('@')[1];
	const url = process.env.LISEK_SERVER_URL?.trim() || '';
	const guess = url && oldHost && url.includes(`//${oldHost}`) ? url.replace(`//${oldHost}`, `//${host}`) : url || `http://${host}:8096`;
	const nextUrl = (await askFor(`Adres serwera LisekMovie, Enter = ${guess}: `)) || guess;
	if (!/^https?:\/\/[^\s"'#]+$/.test(nextUrl)) fail('Adres serwera musi zaczynać się od http:// albo https://');
	rl.close();
	let text = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
	text = setEnvValue(text, 'LISEK_HOST_SSH', next);
	text = setEnvValue(text, 'LISEK_SERVER_URL', nextUrl);
	// The old machine's display name would mislead; empty = the machine's own name.
	if (process.env.LISEK_HOST_NAME?.trim()) text = setEnvValue(text, 'LISEK_HOST_NAME', '');
	writeFileSync(envFile, text, { mode: 0o600 });
	console.log('\nZapisano nowe adresy w pliku .env (stare zostały obok jako komentarz).');
	Object.assign(process.env, { LISEK_HOST_SSH: next, LISEK_SERVER_URL: nextUrl, LISEK_HOST_NAME: '' });
	target = next;
	const known = hostConfig(dataDir).knownHosts;
	if (existsSync(known)) renameSync(known, known + '.old');
	if (process.env.LISEK_HOST_SSH_PORT?.trim() && process.env.LISEK_HOST_SSH_PORT.trim() !== '22') console.log(`Uwaga: w .env jest port ssh ${process.env.LISEK_HOST_SSH_PORT}. Jeśli nowa maszyna używa zwykłego portu, usuń linię LISEK_HOST_SSH_PORT.`);
}
if (!target) {
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	target = (await rl.question('Użytkownik i adres maszyny (np. lisek@192.168.1.20): ')).trim();
	rl.close();
	if (!TARGET.test(target)) fail('To nie wygląda jak użytkownik@adres.');
	appendFileSync(envFile, `\n# Server machine for the "Maszyna" tab (docs/HOST-MONITOR.md)\nLISEK_HOST_SSH=${target}\n`);
	console.log('Zapisano LISEK_HOST_SSH w pliku .env.');
	process.env.LISEK_HOST_SSH = target;
}
const cfg = hostConfig(dataDir);

/** The base64 part of a public key file, or '' when there is none. Used to touch only this copy's
 * line in authorized_keys, so that a second panel (another person's computer) keeps its own key. */
function keyBlob(/** @type {string} */ file) {
	if (!existsSync(file)) return '';
	const b = readFileSync(file, 'utf8').trim().split(/\s+/)[1] || '';
	return /^[A-Za-z0-9+/=]+$/.test(b) ? b : '';
}
if (!cfg.configured) fail(`LISEK_HOST_SSH w .env ma zły format: „${target}” (ma być użytkownik@adres).`);

/** @param {string} msg */
function fail(msg) {
	console.error('\n✖ ' + msg);
	process.exit(1);
}
function have(/** @type {string} */ cmd) {
	return !spawnSync(cmd, ['-V'], { stdio: 'ignore' }).error;
}
if (!have('ssh')) fail('Brak programu ssh. W Windows 10/11: Ustawienia → Aplikacje → Funkcje opcjonalne → dodaj „Klient OpenSSH”.');

/** Password-capable ssh (the owner types the password into ssh's prompt). @param {string[]} extra @param {string} [stdin] */
function sshInteractive(extra, stdin) {
	return new Promise((res) => {
		const p = spawn('ssh', ['-p', String(cfg.port), '-o', 'StrictHostKeyChecking=accept-new', '-o', `UserKnownHostsFile=${cfg.knownHosts}`, ...extra], { stdio: [stdin == null ? 'inherit' : 'pipe', 'inherit', 'inherit'] });
		if (stdin != null) p.stdin?.end(stdin);
		p.on('close', (c) => res(c ?? 1));
		p.on('error', () => res(1));
	});
}

if (args.includes('--remove')) {
	console.log(`Usuwam klucz panelu i agenta z ${cfg.target}. ssh zapyta o hasło do maszyny.`);
	const code = await sshInteractive([cfg.target, 'bash -s'], `set -e
f="$HOME/.ssh/authorized_keys"
[ -f "$f" ] && { grep -v '${keyBlob(cfg.key + '.pub') ? ' ' + keyBlob(cfg.key + '.pub') + ' ' : 'lisekmovie-panel'}' "$f" > "$f.tmp" || true; ${keyBlob(join(dataDir, 'host_term_key.pub')) ? `grep -v ' ${keyBlob(join(dataDir, 'host_term_key.pub'))} ' "$f.tmp" > "$f.tmp2" || true; mv "$f.tmp2" "$f.tmp";` : ''} cat "$f.tmp" > "$f"; rm -f "$f.tmp"; }
if grep -q ' lisekmovie-panel' "$f" 2>/dev/null; then
  echo "Gotowe: klucz tej kopii panelu usunięty. Na maszynie jest jeszcze klucz innej kopii panelu, więc agent i pomocnik root zostają."
else
  rm -rf "$HOME/.lisek-panel"
  [ -f /etc/sudoers.d/lisek-panel ] && echo "Zostało zezwolenie sudo i pomocnik root. Usuń je: sudo rm /etc/sudoers.d/lisek-panel /usr/local/libexec/lisek-panel-root /etc/lisek-panel/root.conf"
  echo "Gotowe: klucz panelu i agent usunięte."
fi
`);
	process.exit(code);
}

// Etap 4: the browser terminal. Its own key (data/host_term_key), allowed only to run terminal.sh,
// which opens a shell as this user (never root) with a time limit. Off until this is run.
if (args.includes('--terminal') || args.includes('--terminal-off')) {
	const termKey = join(dataDir, 'host_term_key');
	if (args.includes('--terminal-off')) {
		console.log(`Wyłączam terminal na ${cfg.target}. ssh zapyta o hasło do maszyny.`);
		const code = await sshInteractive([cfg.target, 'bash -s'], `set -e
f="$HOME/.ssh/authorized_keys"
[ -f "$f" ] && { grep -v '${keyBlob(termKey + '.pub') ? ' ' + keyBlob(termKey + '.pub') + ' ' : ' lisekmovie-panel-terminal$'}' "$f" > "$f.tmp" || true; cat "$f.tmp" > "$f"; rm -f "$f.tmp"; }
grep -q ' lisekmovie-panel-terminal$' "$f" 2>/dev/null || rm -f "$HOME/.lisek-panel/terminal.sh"
echo "Terminal wyłączony na maszynie."
`);
		if (code === 0) for (const f of [termKey, termKey + '.pub']) rmSync(f, { force: true });
		process.exit(code);
	}
	if (!existsSync(termKey)) {
		if (!have('ssh-keygen')) fail('Brak programu ssh-keygen (Klient OpenSSH).');
		const r = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'lisekmovie-panel-terminal', '-f', termKey], { stdio: 'inherit' });
		if (r.status !== 0) fail('Nie udało się utworzyć klucza terminala.');
	}
	if (process.platform === 'win32') spawnSync('icacls', [termKey, '/inheritance:r', '/grant:r', `${process.env.USERNAME || ''}:F`], { stdio: 'ignore' });
	const tpub = readFileSync(termKey + '.pub', 'utf8').trim().split(/\s+/).slice(0, 2).join(' ') + ' lisekmovie-panel-terminal';
	if (!/^ssh-ed25519 [A-Za-z0-9+/=]+ lisekmovie-panel-terminal$/.test(tpub)) fail('Klucz publiczny terminala ma nieoczekiwany format.');
	const tsh = Buffer.from(readFileSync(join(root, 'deploy/host-agent/lisek-terminal.sh'), 'utf8').replace(/\r\n/g, '\n')).toString('base64');
	console.log('Włączam terminal w przeglądarce: osobny klucz, który może tylko otworzyć powłokę jako ten użytkownik (nie root), z limitem czasu.');
	console.log('W panelu terminal działa dopiero po PANEL_TERMINAL=1 w .env, tylko dla administratora, po haśle i kodzie 2FA.\n');
	const code = await sshInteractive([cfg.target, 'bash -s'], `set -e
umask 077
mkdir -p "$HOME/.lisek-panel" "$HOME/.ssh"
echo '${tsh}' | base64 -d > "$HOME/.lisek-panel/terminal.sh.new"
chmod 700 "$HOME/.lisek-panel/terminal.sh.new"
mv "$HOME/.lisek-panel/terminal.sh.new" "$HOME/.lisek-panel/terminal.sh"
f="$HOME/.ssh/authorized_keys"
touch "$f"
grep -v ' ${tpub.split(' ')[1]} ' "$f" > "$f.tmp" || true
echo 'command="'"$HOME"'/.lisek-panel/terminal.sh",restrict,pty ${tpub}' >> "$f.tmp"
cat "$f.tmp" > "$f" && rm -f "$f.tmp"
chmod 600 "$f"
echo "Terminal zainstalowany w $HOME/.lisek-panel/terminal.sh"
`);
	if (code !== 0) fail('Instalacja terminala się nie udała (zobacz komunikat ssh wyżej).');
	console.log('\n✔ Gotowe. Dopisz PANEL_TERMINAL=1 do pliku .env i uruchom panel ponownie. Wyłączenie: npm run host-setup -- --terminal-off');
	process.exit(0);
}

// 1. The panel's own key, readable only by this user.
if (!existsSync(cfg.key)) {
	if (!have('ssh-keygen')) fail('Brak programu ssh-keygen (Klient OpenSSH).');
	const r = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'lisekmovie-panel', '-f', cfg.key], { stdio: 'inherit' });
	if (r.status !== 0) fail('Nie udało się utworzyć klucza.');
	console.log(`Utworzono klucz panelu: ${cfg.key}`);
}
if (process.platform === 'win32') {
	// Windows ssh refuses a key that other users may read ("UNPROTECTED PRIVATE KEY FILE").
	const user = process.env.USERNAME || '';
	spawnSync('icacls', [cfg.key, '/inheritance:r', '/grant:r', `${user}:F`], { stdio: 'ignore' });
}
const pub = readFileSync(cfg.key + '.pub', 'utf8').trim().split(/\s+/).slice(0, 2).join(' ') + ' lisekmovie-panel';
if (!/^ssh-ed25519 [A-Za-z0-9+/=]+ lisekmovie-panel$/.test(pub)) fail('Klucz publiczny ma nieoczekiwany format.');

if (args.includes('--root') || args.includes('--allow-restart')) {
	const s = await sshRun(cfg, 'status').catch((e) => fail(e.message));
	const svc = s.service?.manager === 'system' ? s.service.name : '';
	if (svc && !/^[A-Za-z0-9@._-]+$/.test(svc)) fail('Nieoczekiwana nazwa usługi serwera.');
	const user = cfg.target.split('@')[0];
	const helper = Buffer.from(readFileSync(join(root, 'deploy/host-agent/lisek-panel-root.sh'), 'utf8').replace(/\r\n/g, '\n')).toString('base64');
	console.log('Instaluję pomocnika root: jeden skrypt z listą dozwolonych operacji (restart usług, aktualizacja serwera, sprzątanie dysku, logi systemowe).');
	console.log('sudo pozwoli panelowi uruchamiać tylko ten skrypt. ssh zapyta o hasło do maszyny, a potem sudo o hasło użytkownika.\n');
	const script = [
		'set -e',
		't="$HOME/.lisek-panel/root-helper.new"',
		'[ -s "$t" ]',
		'sudo install -o root -g root -m 755 -D "$t" /usr/local/libexec/lisek-panel-root; rm -f "$t"',
		// The server checkout that ~/update.sh updates with sudo (first `cd /path` in it); the helper updates only that folder.
		`src=$(sed -n 's/^[[:space:]]*cd[[:space:]]\\{1,\\}\\(\\/[A-Za-z0-9._\\/-]*\\).*/\\1/p' ~/update.sh 2>/dev/null | head -n 1) && { [ -f "$src/update-linux.sh" ] || src=''; }`,
		// No ~/update.sh (a server installed with install-linux.sh has none): keep a folder set by hand; the helper also finds the installation itself.
		`{ [ -n "$src" ] || src=$(sed -n 's/^SRC_DIR=//p' /etc/lisek-panel/root.conf 2>/dev/null | tail -n 1); true; }`,
		`{ printf 'SERVICE=%s\\nSRC_DIR=%s\\n' '${svc}' "$src"; grep -v '^SERVICE=\\|^SRC_DIR=' /etc/lisek-panel/root.conf 2>/dev/null || true; } | sudo install -o root -g root -m 644 -D /dev/stdin /etc/lisek-panel/root.conf`,
		'{ [ -n "$src" ] && echo "Aktualizacja serwera z panelu: przez pomocnika, folder $src" || echo "Sposób instalacji serwera pomocnik rozpozna sam (zobaczysz go w Maszyna → Serwer)."; }',
		`echo '${user} ALL=(root) NOPASSWD: /usr/local/libexec/lisek-panel-root' | sudo tee /etc/sudoers.d/lisek-panel.tmp >/dev/null`,
		'sudo visudo -cf /etc/sudoers.d/lisek-panel.tmp && sudo chmod 440 /etc/sudoers.d/lisek-panel.tmp && sudo mv /etc/sudoers.d/lisek-panel.tmp /etc/sudoers.d/lisek-panel',
		'echo OK'
	].join(' && ');
	// The helper is too long for one command line (Windows allows about 32 000 characters), so it goes
	// over stdin first; the second ssh has a terminal for sudo's password prompt.
	const up = await sshInteractive([cfg.target, 'bash -s'], `set -e\numask 077\nmkdir -p "$HOME/.lisek-panel"\necho '${helper}' | base64 -d > "$HOME/.lisek-panel/root-helper.new"\necho "Pomocnik skopiowany na maszynę, teraz instalacja (ssh może zapytać o hasło jeszcze raz)."\n`);
	if (up !== 0) fail('Nie udało się skopiować pomocnika (zobacz komunikat ssh wyżej).');
	const code = await sshInteractive(['-t', cfg.target, script]);
	if (code === 0) console.log('\n✔ Pomocnik root zainstalowany. Uruchom panel ponownie.');
	process.exit(code);
}

// 2. Install the agent and allow the key, in one ssh session (one password prompt).
// A Windows checkout may have turned LF into CRLF; bash on the machine needs LF.
const agent = Buffer.from(readFileSync(join(root, 'deploy/host-agent/lisek-host-agent.sh'), 'utf8').replace(/\r\n/g, '\n')).toString('base64');
const installer = `set -e
umask 077
mkdir -p "$HOME/.lisek-panel" "$HOME/.ssh"
echo '${agent}' | base64 -d > "$HOME/.lisek-panel/agent.sh.new"
chmod 700 "$HOME/.lisek-panel/agent.sh.new"
mv "$HOME/.lisek-panel/agent.sh.new" "$HOME/.lisek-panel/agent.sh"
f="$HOME/.ssh/authorized_keys"
touch "$f"
grep -v ' ${pub.split(' ')[1]} ' "$f" > "$f.tmp" || true
echo 'command="'"$HOME"'/.lisek-panel/agent.sh",restrict ${pub}' >> "$f.tmp"
cat "$f.tmp" > "$f" && rm -f "$f.tmp"
chmod 600 "$f"
echo "Agent zainstalowany w $HOME/.lisek-panel/agent.sh"
`;
console.log(`\nInstaluję agenta na ${cfg.target}. Jeśli ssh zapyta o hasło do maszyny, wpisz je (panel go nie widzi i nie zapisuje).\n`);
const code = await sshInteractive([cfg.target, 'bash -s'], installer);
if (code !== 0) fail('Instalacja się nie udała (zobacz komunikat ssh wyżej). Sprawdź WireGuard, adres i hasło. Jeśli ssh pisze „Host key verification failed”, a to nowa albo przeinstalowana maszyna, uruchom: npm run host-setup -- --new-machine');

// 3. Try the key.
try {
	const s = await sshRun(cfg, 'status');
	console.log(`\n✔ Działa. ${s.hostname}: CPU ${Math.round(s.cpu)}%, RAM ${Math.round(((s.mem.total - s.mem.available) / s.mem.total) * 100)}%, serwer LisekMovie ${s.service.running ? 'działa' : 'NIE działa'} (${s.service.name}, ${s.service.manager}).`);
	if (!s.rootHelper || !s.service.canRestart) {
		if (s.service.manager === 'system' && !s.rootHelper) console.log('Restart i sprzątanie z panelu: uruchom „npm run host-setup -- --root” (zapyta o hasło sudo).');
		else if (s.service.manager === 'none' && !newMachine) console.log('Restart z panelu: na maszynie nie ma usługi systemd dla serwera. Zobacz docs/HOST-MONITOR.md, „Restart”.');
	}
	if (newMachine) {
		const dead = !s.service.running;
		console.log(`
Co dalej, po kolei:
  1. npm run host-setup -- --root        (przyciski: restart, aktualizacja, kopie bazy, sprzątanie; zapyta o hasło)`
			+ (existsSync(join(dataDir, 'host_term_key')) ? '\n  2. npm run host-setup -- --terminal    (terminal w przeglądarce; zapyta o hasło)' : '')
			+ `\n  Potem uruchom panel ponownie i wejdź w Maszyna → Diagnostyka → „Sprawdź wszystko”.`
			+ (process.env.LISEK_STATS_KEY?.trim() ? '\n  Statystyki oglądania: nowy serwer nie zna starego klucza, chyba że przeniesiono na niego bazę. Nowy klucz (uprawnienie stats) wpisz w .env jako LISEK_STATS_KEY.' : '')
			+ (dead ? '\n  Uwaga: na maszynie nie działa jeszcze serwer LisekMovie. Krok 1 zrób dopiero, gdy będzie zainstalowany i uruchomiony (pomocnik zapisuje nazwę jego usługi).' : ''));
	} else console.log('Uruchom panel ponownie i otwórz zakładkę „Maszyna”.');
} catch (e) {
	fail('Agent zainstalowany, ale klucz nie działa: ' + /** @type {Error} */ (e).message);
}
