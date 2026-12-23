// The Komputer category on a real Windows: the agent, PowerShell and cmd, the Recycle Bin, and with --connect
// (administrator, throwaway computer such as the CI runner) also podlacz.ps1 against this very computer.
// It never restarts, puts to sleep or empties anything. Run: npm run test:pc-windows [-- --connect]
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openDb } from '../src/lib/server/db.js';
import { askAgent, createPcs } from '../src/lib/server/pc.js';
import { createRemotes, panelKey, readCode } from '../src/lib/server/pc-remote.js';
import { consoles, startShell } from '../src/lib/server/pc-shell.js';

if (process.platform !== 'win32') {
	console.log('pc-windows: only on Windows, skipped');
	process.exit(0);
}
const connect = process.argv.includes('--connect');
const dir = mkdtempSync(join(tmpdir(), 'lmp-win-'));
const db = openDb(join(dir, 'panel.db'));
const remotes = createRemotes(db, dir);
/** What came back when an answer could not be read, for whoever reads this log. @param {string} cmd @param {string[]} args @param {any} o */
const watched = (cmd, args, o) => {
	const p = spawn(cmd, args, o), t = Date.now();
	let out = '', err = '';
	p.stdout?.on('data', (d) => (out += d));
	p.stderr?.on('data', (d) => (err += d));
	p.on('close', (code) => { if (!/^\{.*\}\s*$/s.test(out)) console.log(`  ${args.at(-1)}: ${Date.now() - t} ms, exit ${code}, out: ${JSON.stringify(out.slice(0, 600))}, err: ${JSON.stringify(err.slice(0, 600))}`); });
	return p;
};
const pcs = createPcs({ db, remotes, log: () => {}, ask: (a, cmd, ms, input) => askAgent(a, cmd, ms, input, /** @type {any} */ (watched)) });
const pc = pcs.find('local');
assert.ok(pc);
/** @type {string[]} */
const bad = [];
/** @param {string} name @param {() => Promise<any>} run */
async function step(name, run) {
	const t = Date.now();
	try {
		const note = await run();
		console.log(`ok    ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)${note ? ': ' + note : ''}`);
	} catch (e) {
		bad.push(name);
		console.error(`FAIL  ${name}: ${/** @type {Error} */ (e).message}`);
	}
}
/** @param {any} s */
function readable(s) {
	assert.equal(s.pc, true);
	assert.ok(s.hostname && s.os && s.uptime > 0, 'name, system, time since start');
	assert.ok(s.cpu >= 0 && s.cpu <= 100 && s.cores > 0, 'processor');
	assert.ok(s.mem.total > 1e9 && s.mem.available > 0, 'memory');
	assert.ok(s.disks.some((/** @type {any} */ d) => /^[A-Z]:/.test(d.mount) && d.size > 1e9), 'disks');
	assert.ok(s.top.mem.length > 2, 'programs');
	return `${s.os}, cpu ${s.cpu}%, ${s.disks.map((/** @type {any} */ d) => d.mount).join(' ')}, ${s.top.mem.length} programs, temp ${s.temp ?? '-'}, gpu ${s.gpus?.length ?? 0}`;
}

await step('status', async () => {
	await pc.check();
	assert.equal(pc.get().ok, true, pc.get().error ?? '');
	return readable(pc.get().status);
});
await step('the changing numbers', () => new Promise((ok, no) => {
	const late = setTimeout(() => { stop(); no(new Error('nothing for 40 s')); }, 40000);
	const stop = pc.live.subscribe((/** @type {any} */ e) => {
		if (e.type !== 'sample') return;
		clearTimeout(late);
		stop();
		ok(`cpu ${e.data.cpu}%`);
	});
}));
await step('a file goes to the Recycle Bin', async () => {
	const f = join(dir, 'zażółć gęślą.txt');
	writeFileSync(f, 'x');
	const r = await pc.run(['recycle'], 60000, Buffer.from(f, 'utf8').toString('base64') + '\n');
	if (r.message === 'no bin') return 'this computer has no bin here, refused as it should be';
	assert.equal(r.ok, true, r.message);
	assert.equal(existsSync(f), false);
});
await step('how much can be cleaned', async () => {
	const r = await pc.job('clean-scan');
	assert.ok(r.temp.count >= 0 && r.bin.count >= 0);
	return `${r.temp.count} old files, ${r.bin.count} in the bin`;
});
await step('errors of the last days', async () => `${(await pc.job('errors')).items.length} kinds`);
await step('no restart to call off', async () => (await pc.run(['power', 'p' + Buffer.from('cancel').toString('base64url')])).message ?? 'called off');
await step('picture of the screen', async () => {
	const r = await pc.run(['shot']);
	if (!r.ok) return 'no screen here: ' + r.message;
	assert.equal(Buffer.from(r.jpeg, 'base64').readUInt16BE(0), 0xffd8);
});
for (const [shell, line, want] of [['powershell', 'Write-Output ("li" + "sek " + $PSVersionTable.PSVersion.Major)', /lisek \d/], ['cmd', 'echo li^sek za\u017c\u00f3\u0142\u0107', /lisek zażółć/]]) {
	await step(`terminal: ${shell}`, () => new Promise((ok, no) => {
		assert.ok(consoles(), 'node-pty is missing');
		let text = '';
		const c = startShell(100, 30, String(shell));
		const end = (/** @type {Error|null} */ e) => { clearTimeout(late); c.kill(); e ? no(e) : ok(''); };
		const late = setTimeout(() => end(new Error('no answer: ' + JSON.stringify(text.slice(-300)))), 40000);
		let sent = false;
		c.stdout.on('data', (/** @type {Buffer} */ d) => {
			text += d.toString('utf8');
			// The prompt, without the window title that may come after it.
			if (!sent && />\s*$/.test(text.replace(/\x1b\][^\x07]*\x07|\x1b\[[0-9;?]*[a-zA-Z]/g, ''))) {
				sent = true;
				c.stdin.write(line + '\r');
			}
			if (/** @type {RegExp} */ (want).test(text)) end(null);
		});
	}));
}

if (connect) {
	const ps = (/** @type {string[]} */ args) => {
		// As the owner does it: the script's text run as a script block in an administrator PowerShell.
		const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `& ([scriptblock]::Create((Get-Content -Raw -Encoding UTF8 '${resolve('deploy/pc-agent/podlacz.ps1')}'))) ${args.join(' ')}`], { encoding: 'utf8', timeout: 480000 });
		if (r.status !== 0) throw new Error((r.stdout + r.stderr).slice(-1500));
		return r.stdout;
	};
	const conf = join(process.env.ProgramData ?? '', 'ssh', 'sshd_config');
	const before = existsSync(conf) ? readFileSync(conf, 'utf8') : null;
	// Who may read the computer's state in Windows (WMI), one line each.
	const readers = () => {
		const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', "foreach ($n in 'root/cimv2', 'root/wmi', 'root/microsoft/windows/storage') { (New-Object Security.AccessControl.RawSecurityDescriptor ([byte[]](Invoke-CimMethod -Namespace $n -ClassName __SystemSecurity -MethodName GetSD).SD), 0).GetSddlForm('Access') }"], { encoding: 'utf8', timeout: 60000 });
		assert.ok(r.stdout.split('D:').length === 4, r.stderr);
		return r.stdout;
	};
	const readersBefore = readers();
	/** @type {any} */
	let far = null;
	await step('podlacz.ps1 connects this computer', async () => {
		const c = readCode(ps(['-Key', `'${panelKey(dir)}'`, '-Agent', `'${resolve('deploy/pc-agent/lisek-pc.ps1')}'`]));
		assert.ok(c, 'no code');
		const r = remotes.add({ name: c.name, host: c.ips[0], port: c.port, mac: c.mac, key: c.key });
		far = pcs.add(r);
		return `mac ${c.mac ? 'yes' : 'no'}`;
	});
	if (far) {
		await step('state over the encrypted connection', async () => {
			await far.check();
			assert.equal(far.get().ok, true, far.get().error ?? '');
			return readable(far.get().status);
		});
		if (!far.get().ok) {
			// Why Windows did not let the panel in, for whoever reads this log.
			const why = spawnSync('powershell.exe', ['-NoProfile', '-Command', "Get-WinEvent -LogName OpenSSH/Operational -MaxEvents 15 | ForEach-Object { $_.Message }; Select-String -Path \"$env:ProgramData\\ssh\\sshd_config\" -Pattern '^\\s*[^#\\s]' | ForEach-Object { $_.Line }"], { encoding: 'utf8', env: { ...process.env, PSModulePath: undefined } });
			console.log((why.stdout + why.stderr).slice(-4000));
		}
		await step('errors over the connection', async () => `${(await far.job('errors')).items.length} kinds`);
		await step('the panel\'s key opens nothing else there', async () => {
			for (const cmd of [['kill', 'pbm90ZXBhZA'], ['shot'], ['recycle'], ['clean', 'pdGVtcA'], ['whoami'], ['powershell', '-Command', 'whoami']]) {
				const r = await far.run(cmd, 30000).catch((/** @type {Error} */ e) => ({ ok: false, message: e.message }));
				assert.notEqual(r.ok, true, cmd.join(' '));
			}
			const a = remotes.agent(far.id);
			const t = spawnSync('ssh', [...(a?.args ?? []).slice(0, -2), '-N', '-o', 'ExitOnForwardFailure=yes', '-R', '39999:127.0.0.1:22', a?.args.at(-1) ?? ''], { encoding: 'utf8', timeout: 8000 });
			assert.notEqual(t.status, 0);
			assert.match(t.stderr, /forwarding failed|prohibited/i);
		});
		await step('podlacz.ps1 a second time changes nothing', async () => {
			ps(['-Key', `'${panelKey(dir)}'`, '-Agent', `'${resolve('deploy/pc-agent/lisek-pc.ps1')}'`]);
			assert.equal(readFileSync(conf, 'utf8').split('# >>> LisekMovie Panel').length <= 3, true);
			await far.check();
			assert.equal(far.get().ok, true, far.get().error ?? '');
		});
	}
	await step('podlacz.ps1 -Remove leaves nothing behind', async () => {
		ps(['-Remove']);
		const u = spawnSync('net', ['user', 'lisek-panel'], { encoding: 'utf8' });
		assert.notEqual(u.status, 0, 'the account is still there');
		assert.equal(existsSync(join(process.env.ProgramFiles ?? '', 'LisekPanel')), false);
		assert.equal(existsSync(join(process.env.ProgramData ?? '', 'ssh', 'lisek_panel_keys')), false);
		assert.equal(readers(), readersBefore, 'the right to read the state is still there');
		if (before && existsSync(conf)) assert.equal(readFileSync(conf, 'utf8').replace(/\r\n/g, '\n').trim(), before.replace(/\r\n/g, '\n').trim());
	});
}
pcs.stop();
db.close();
rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
console.log(bad.length ? `pc-windows: ${bad.length} failed: ${bad.join('; ')}` : 'pc-windows: OK');
process.exit(bad.length ? 1 : 0);
