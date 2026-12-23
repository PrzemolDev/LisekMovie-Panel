// A real PowerShell, cmd or bash window of the computer the panel runs on, for the browser terminal.
// node-pty gives programs a true console (colours, progress bars, questions). It comes ready-made for Windows.
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cleanEnv } from './pc-access.js';

export const SHELLS = process.platform === 'win32'
	? [{ id: 'powershell', label: 'PowerShell' }, { id: 'cmd', label: 'Wiersz polecenia (cmd)' }]
	: [{ id: 'bash', label: 'Bash' }];

/** @type {any} */
let pty;
/** The console library, or null when it could not be installed on this computer. */
export function consoles() {
	if (pty !== undefined) return pty;
	try {
		pty = createRequire(join(process.cwd(), 'package.json'))('node-pty');
	} catch {
		pty = null;
	}
	return pty;
}

/**
 * Start a shell; the answer looks like a child process, so the terminal code needs no second version.
 * @param {number} cols @param {number} rows @param {string} what
 */
export function startShell(cols, rows, what) {
	const lib = consoles();
	const out = new EventEmitter();
	const child = /** @type {any} */ (new EventEmitter());
	child.stdout = out;
	child.stderr = null;
	const [cmd, args] = process.platform !== 'win32' ? ['bash', ['-l']] : what === 'cmd' ? ['cmd.exe', ['/K', 'chcp 65001 >nul']] : ['powershell.exe', ['-NoLogo']];
	const env = { ...cleanEnv(), TERM: 'xterm-256color' };
	const p = lib.spawn(cmd, args, { name: 'xterm-256color', cols, rows, cwd: homedir(), env });
	p.onData((/** @type {string} */ d) => out.emit('data', Buffer.from(d, 'utf8')));
	p.onExit((/** @type {{ exitCode: number }} */ e) => child.emit('close', e.exitCode));
	child.stdin = { write: (/** @type {string} */ d) => p.write(d) };
	child.resize = (/** @type {number} */ c, /** @type {number} */ r) => { try { p.resize(c, r); } catch {} };
	let killed = false;
	child.kill = () => {
		if (killed) return;
		killed = true;
		// The whole tree: a command left running after the terminal closes would work on unseen.
		if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
		try { p.kill(); } catch {}
	};
	return child;
}
