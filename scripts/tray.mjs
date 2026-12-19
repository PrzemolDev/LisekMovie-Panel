#!/usr/bin/env node
// Windows only: the panel as an icon in the notification area (tray), optionally started with Windows.
//   npm run tray                  start the panel with a tray icon (no console window)
//   npm run autostart -- on       start it by itself after signing in to Windows (shortcut in the Startup folder)
//   npm run autostart -- off      stop doing that
// The icon's menu has the same switch ("Uruchamiaj razem z Windows").
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const vbs = join(root, 'scripts', 'windows', 'tray.vbs');
if (process.platform !== 'win32') {
	console.error('Ikona w zasobniku i autostart są tylko dla Windows. Na Linuksie lub VPS użyj docker compose albo usługi systemd (docs/DEPLOY-VPS.md).');
	process.exit(1);
}
const [cmd, arg] = process.argv.slice(2);
if (cmd === 'autostart') {
	const appdata = process.env.APPDATA || '';
	const lnk = join(appdata, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'LisekMovie Panel.lnk');
	if (arg === 'off') {
		rmSync(lnk, { force: true });
		console.log('✔ Panel nie będzie się już uruchamiał razem z Windows.');
		process.exit(0);
	}
	if (arg !== 'on') {
		console.log(existsSync(lnk) ? 'Autostart jest włączony. Wyłączenie: npm run autostart -- off' : 'Autostart jest wyłączony. Włączenie: npm run autostart -- on');
		process.exit(0);
	}
	// The shortcut runs wscript.exe tray.vbs autostart: no window, no browser, just the icon.
	const ps = [
		'$w = New-Object -ComObject WScript.Shell',
		`$s = $w.CreateShortcut(${q(lnk)})`,
		`$s.TargetPath = ${q(join(process.env.WINDIR || 'C:\\Windows', 'System32', 'wscript.exe'))}`,
		`$s.Arguments = ${q(`"${vbs}" autostart`)}`,
		`$s.WorkingDirectory = ${q(root)}`,
		`$s.IconLocation = ${q(join(root, 'scripts', 'windows', 'panel.ico') + ',0')}`,
		"$s.Description = 'LisekMovie Panel (ikona w zasobniku)'",
		'$s.Save()'
	].join('; ');
	const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { stdio: 'inherit' });
	if (r.status !== 0) {
		console.error('Nie udało się utworzyć skrótu w folderze Autostart.');
		process.exit(1);
	}
	console.log('✔ Panel uruchomi się sam (jako ikona w zasobniku) po zalogowaniu do Windows.');
	console.log('  Wyłączenie: npm run autostart -- off, albo w menu ikony „Uruchamiaj razem z Windows”.');
	process.exit(0);
}
spawn('wscript.exe', [vbs], { detached: true, stdio: 'ignore', cwd: root }).unref();
console.log('✔ Panel startuje w tle. Jego ikona (lisek) jest w zasobniku obok zegara; za chwilę otworzy się przeglądarka.');
console.log('  Prawy przycisk na ikonie: dziennik, ponowne uruchomienie, autostart, zakończenie.');

/** A PowerShell single-quoted string. @param {string} s */
function q(s) {
	return `'${s.replace(/'/g, "''")}'`;
}
