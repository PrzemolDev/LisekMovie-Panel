// What the panel puts on the server's machine, as shell text, and the keys it uses. Shared by host-setup.mjs
// (single steps) and connect.mjs (everything at once), so both install exactly the same.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** A file from deploy/host-agent as base64. A Windows checkout may have turned LF into CRLF; bash needs LF. @param {string} root @param {string} name */
export const payload = (root, name) => Buffer.from(readFileSync(join(root, 'deploy/host-agent', name), 'utf8').replace(/\r\n/g, '\n')).toString('base64');

/** Is a program there? @param {string} cmd */
export const have = (cmd) => !spawnSync(cmd, ['-V'], { stdio: 'ignore' }).error;

/**
 * Make an SSH key when there is none yet, and let only this user read it.
 * @param {string} file @param {string} comment
 * @returns {string} the public key line, "ssh-ed25519 AAAA… comment"
 */
export function ensureKey(file, comment) {
	if (!existsSync(file)) {
		if (!have('ssh-keygen')) throw new Error('Brak programu ssh-keygen (Klient OpenSSH).');
		const r = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', comment, '-f', file], { stdio: 'inherit' });
		if (r.status !== 0) throw new Error('Nie udało się utworzyć klucza.');
	}
	// Windows ssh refuses a key that other users may read ("UNPROTECTED PRIVATE KEY FILE").
	// /reset first: the second call alone keeps rights that were given to someone by name.
	if (process.platform === 'win32') for (const args of [['/reset'], ['/inheritance:r', '/grant:r', `${process.env.USERNAME || ''}:F`]]) spawnSync('icacls', [file, ...args], { stdio: 'ignore' });
	const pub = readFileSync(file + '.pub', 'utf8').trim().split(/\s+/).slice(0, 2).join(' ') + ' ' + comment;
	if (!/^ssh-ed25519 [A-Za-z0-9+/=]+ [a-z-]+$/.test(pub)) throw new Error('Klucz publiczny ma nieoczekiwany format.');
	return pub;
}

/** Shell: put one line for this key into authorized_keys, in place of an older one. @param {string} options shell text @param {string} pub */
export const allowKey = (options, pub) => `f="$HOME/.ssh/authorized_keys"
touch "$f"
grep -v ' ${pub.split(' ')[1]}\\( \\|$\\)' "$f" > "$f.tmp" || true
echo ${options}' ${pub}' >> "$f.tmp"
cat "$f.tmp" > "$f" && rm -f "$f.tmp"
chmod 600 "$f"
`;

/** Shell: take a key out of authorized_keys. @param {string} pub */
export const dropKey = (pub) => `f="$HOME/.ssh/authorized_keys"
{ grep -v ' ${pub.split(' ')[1]}\\( \\|$\\)' "$f" || true; } > "$f.tmp"
cat "$f.tmp" > "$f" && rm -f "$f.tmp"
`;

/** Shell: the agent and the key that may run only the agent. @param {string} root @param {string} pub */
export const agentInstall = (root, pub) => `set -e
umask 077
mkdir -p "$HOME/.lisek-panel" "$HOME/.ssh"
echo '${payload(root, 'lisek-host-agent.sh')}' | base64 -d > "$HOME/.lisek-panel/agent.sh.new"
chmod 700 "$HOME/.lisek-panel/agent.sh.new"
mv "$HOME/.lisek-panel/agent.sh.new" "$HOME/.lisek-panel/agent.sh"
${allowKey(`'command="'"$HOME"'/.lisek-panel/agent.sh",restrict'`, pub)}echo "Agent zainstalowany w $HOME/.lisek-panel/agent.sh"
`;

/** Shell: the browser terminal's script and the key that may run only it. @param {string} root @param {string} pub */
export const terminalInstall = (root, pub) => `set -e
umask 077
mkdir -p "$HOME/.lisek-panel" "$HOME/.ssh"
echo '${payload(root, 'lisek-terminal.sh')}' | base64 -d > "$HOME/.lisek-panel/terminal.sh.new"
chmod 700 "$HOME/.lisek-panel/terminal.sh.new"
mv "$HOME/.lisek-panel/terminal.sh.new" "$HOME/.lisek-panel/terminal.sh"
${allowKey(`'command="'"$HOME"'/.lisek-panel/terminal.sh",restrict,pty'`, pub)}echo "Terminal zainstalowany w $HOME/.lisek-panel/terminal.sh"
`;

/**
 * Shell: install the root helper (already copied to ~/.lisek-panel/root-helper.new) and allow it in sudo.
 * @param {string} service the server's systemd service, or '' when it is not known yet @param {string} user
 */
export function rootInstall(service, user) {
	if (service && !/^[A-Za-z0-9@._-]+$/.test(service)) throw new Error('Nieoczekiwana nazwa usługi serwera.');
	if (!/^[A-Za-z0-9._-]+$/.test(user)) throw new Error('Nieoczekiwana nazwa użytkownika.');
	return [
		'set -e',
		't="$HOME/.lisek-panel/root-helper.new"',
		'[ -s "$t" ]',
		'sudo install -o root -g root -m 755 -D "$t" /usr/local/libexec/lisek-panel-root; rm -f "$t"',
		// The server checkout that ~/update.sh updates with sudo (first `cd /path` in it); the helper updates only that folder.
		`src=$(sed -n 's/^[[:space:]]*cd[[:space:]]\\{1,\\}\\(\\/[A-Za-z0-9._\\/-]*\\).*/\\1/p' ~/update.sh 2>/dev/null | head -n 1) && { [ -f "$src/update-linux.sh" ] || src=''; }`,
		// No ~/update.sh (a server installed with install-linux.sh has none): keep a folder set by hand; the helper also finds the installation itself.
		`{ [ -n "$src" ] || src=$(sed -n 's/^SRC_DIR=//p' /etc/lisek-panel/root.conf 2>/dev/null | tail -n 1); true; }`,
		`{ printf 'SERVICE=%s\\nSRC_DIR=%s\\n' '${service}' "$src"; grep -v '^SERVICE=\\|^SRC_DIR=' /etc/lisek-panel/root.conf 2>/dev/null || true; } | sudo install -o root -g root -m 644 -D /dev/stdin /etc/lisek-panel/root.conf`,
		'{ [ -n "$src" ] && echo "Aktualizacja serwera z panelu: przez pomocnika, folder $src" || echo "Sposób instalacji serwera pomocnik rozpozna sam (zobaczysz go w Maszyna → Serwer)."; }',
		`echo '${user} ALL=(root) NOPASSWD: /usr/local/libexec/lisek-panel-root' | sudo tee /etc/sudoers.d/lisek-panel.tmp >/dev/null`,
		'sudo visudo -cf /etc/sudoers.d/lisek-panel.tmp && sudo chmod 440 /etc/sudoers.d/lisek-panel.tmp && sudo mv /etc/sudoers.d/lisek-panel.tmp /etc/sudoers.d/lisek-panel',
		'echo OK'
	].join(' && ');
}
