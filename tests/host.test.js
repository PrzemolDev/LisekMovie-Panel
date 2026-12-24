import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { AGENT_VERSION, createHostMonitor, explainSsh, hostConfig, hostReport, sshArgs } from '../src/lib/server/host.js';

const status = (o = {}) => ({
	agent: 1, time: 1000, hostname: 'box', cpu: 12, cores: 4, load: [0.5, 0.4, 0.3],
	mem: { total: 8e9, available: 6e9, swapTotal: 0, swapFree: 0 },
	disks: [{ mount: '/', size: 100, used: 40, avail: 60 }],
	temps: [{ chip: 'coretemp', label: 'Package id 0', c: 55 }, { chip: 'acpitz', label: '', c: 99 }],
	power: { ac: true, batteries: [] }, net: { rx: 0, tx: 0 },
	service: { name: 'lisek-server', manager: 'system', state: 'active', running: true },
	update: { state: 'never' }, ...o
});

test('config: needs user@host, key and known_hosts live in the data folder', () => {
	assert.equal(hostConfig('/d', {}).configured, false);
	assert.equal(hostConfig('/d', { LISEK_HOST_SSH: 'lisek@192.168.1.20' }).configured, true);
	assert.equal(hostConfig('/d', { LISEK_HOST_SSH: 'lisek@x; rm -rf /' }).configured, false);
	const a = sshArgs(hostConfig('/d', { LISEK_HOST_SSH: 'lisek@h' }), 'status');
	assert.ok(a.includes('BatchMode=yes') && a.includes('StrictHostKeyChecking=accept-new'));
	assert.deepEqual(a.slice(-2), ['lisek@h', 'status']);
});

test('report: healthy machine; CPU temperature beats other sensors', () => {
	const r = hostReport(status(), { ok: true, error: null });
	assert.equal(r.level, 'ok');
	assert.equal(r.mem, 25);
	assert.equal(r.temp, 55);
	assert.equal(r.disks[0].pct, 40);
});

test('report: service down, full disk, on battery', () => {
	const r = hostReport(status({ service: { name: 'lisek-server', manager: 'system', state: 'failed', running: false }, disks: [{ mount: '/', size: 100, used: 95, avail: 5 }], power: { ac: false, batteries: [{ percent: 40 }] } }), { ok: true, error: null });
	assert.equal(r.level, 'bad');
	assert.ok(r.items.some((i) => /nie działa/.test(i.title)));
	assert.ok(r.items.some((i) => /prawie pełny/.test(i.title)));
	assert.ok(r.items.some((i) => /baterii/.test(i.title)));
});

test('ssh errors in plain words', () => {
	assert.match(explainSsh('ssh: connect to host 10.0.0.1 port 22: Connection timed out', 255), /WireGuard/);
	assert.match(explainSsh('lisek@h: Permission denied (publickey).', 255), /host-setup/);
	assert.match(explainSsh('Host key verification failed.', 255), /innym kluczem/);
});

test('monitor: notifies once when the service stops and once when it is back', async () => {
	const db = new DatabaseSync(':memory:');
	db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
	/** @type {any[]} */
	const sent = [];
	let s = status();
	const m = createHostMonitor({ db, dataDir: '/x', env: { LISEK_HOST_SSH: 'a@b' }, run: async () => s, notify: (e) => sent.push(...e), log: () => {} });
	await m.check();
	s = status({ time: 1060, service: { name: 'x', state: 'failed', running: false } });
	await m.check();
	await m.check();
	s = status({ time: 1120 });
	await m.check();
	assert.deepEqual(sent.map((e) => `${e.kind}:${e.level}`), ['host_service:bad', 'host_service:ok']);
	assert.match(sent[1].text, /Przerwa trwała 1 min/);
	assert.equal(m.history().length, 4);
});

test('agent script: valid JSON, refuses unknown commands', { skip: process.platform === 'win32' }, () => {
	const out = execFileSync('bash', ['deploy/host-agent/lisek-host-agent.sh', 'status'], { env: { ...process.env, HOME: process.env.TMPDIR || '/tmp' } }).toString();
	const j = JSON.parse(out);
	assert.equal(j.agent, AGENT_VERSION);
	assert.ok(Array.isArray(j.gpus) && Array.isArray(j.coreUse) && Array.isArray(j.drives) && j.top && j.system);
	assert.ok(j.mem.total > 0 && Array.isArray(j.disks));
	let code = 0;
	try {
		execFileSync('bash', ['deploy/host-agent/lisek-host-agent.sh'], { env: { ...process.env, SSH_ORIGINAL_COMMAND: 'bash -i' }, stdio: 'pipe' });
	} catch (e) {
		code = /** @type {any} */ (e).status;
	}
	assert.equal(code, 2);
});

test('agent script: Intel GPU busy from RC6, battery health, laptop model', { skip: process.platform === 'win32' }, () => {
	const F = mkdtempSync(join(tmpdir(), 'lmp-sys-'));
	const w = (/** @type {string} */ p, /** @type {string} */ v) => {
		mkdirSync(join(F, p, '..'), { recursive: true });
		writeFileSync(join(F, p), v + '\n');
	};
	try {
		w('devices/pci/0000:00:02.0/vendor', '0x8086');
		mkdirSync(join(F, 'bus/pci/drivers/i915'), { recursive: true });
		symlinkSync(join(F, 'bus/pci/drivers/i915'), join(F, 'devices/pci/0000:00:02.0/driver'));
		w('class/drm/card0/gt_act_freq_mhz', '450');
		w('class/drm/card0/gt_max_freq_mhz', '900');
		w('class/drm/card0/power/rc6_residency_ms', '0');
		symlinkSync(join(F, 'devices/pci/0000:00:02.0'), join(F, 'class/drm/card0/device'));
		w('class/power_supply/BAT0/capacity', '80');
		w('class/power_supply/BAT0/energy_full', '15000');
		w('class/power_supply/BAT0/energy_full_design', '20000');
		w('class/power_supply/BAT0/cycle_count', '300');
		w('class/dmi/id/product_version', 'ThinkPad T450s');
		const j = JSON.parse(execFileSync('bash', ['deploy/host-agent/lisek-host-agent.sh', 'status'], { env: { ...process.env, SYS_ROOT: F, HOME: F } }).toString());
		assert.equal(j.gpus.length, 1);
		assert.equal(j.gpus[0].driver, 'i915');
		assert.equal(j.gpus[0].mhz, 450);
		assert.equal(j.gpus[0].busy, 100, 'RC6 did not grow: the GPU was busy the whole second');
		assert.deepEqual(j.batteryHealth, { percent: 75, cycles: 300 });
		assert.equal(j.machine.version, 'ThinkPad T450s');
	} finally {
		rmSync(F, { recursive: true, force: true });
	}
});

test('stream: one ssh while watched, lines to every viewer, stops after the last one leaves', async () => {
	const { EventEmitter } = await import('node:events');
	const { PassThrough } = await import('node:stream');
	const { createStream } = await import('../src/lib/server/host.js');
	/** @type {any[]} */
	const spawned = [];
	const spawnImpl = /** @type {any} */ ((/** @type {string} */ cmd, /** @type {string[]} */ args) => {
		const p = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), killed: false, args, kill() { this.killed = true; this.emit('close', 0); } });
		spawned.push(p);
		return p;
	});
	const c = { ...hostConfig('/x', { LISEK_HOST_SSH: 'a@b' }), key: import.meta.filename };
	const s = createStream(c, 'follow-update', { keep: 10, spawnImpl, graceMs: 20, log: () => {} });
	/** @type {string[]} */
	const a = [];
	/** @type {string[]} */
	const b = [];
	const ua = s.subscribe((e) => e.type === 'line' && a.push(e.data));
	spawned[0].stdout.write('one\r\ntwo\n');
	const ub = s.subscribe((e) => e.type === 'line' && b.push(e.data));
	spawned[0].stdout.write('three\n');
	assert.equal(spawned.length, 1);
	assert.equal(spawned[0].args.at(-1), 'follow-update');
	assert.deepEqual(a, ['one', 'two', 'three']);
	assert.deepEqual(b, ['one', 'two', 'three'], 'a late viewer gets the recent lines first');
	ua();
	ub();
	await new Promise((r) => setTimeout(r, 50));
	assert.equal(spawned[0].killed, true);
	assert.equal(s.running(), false);
});

test('agent selects the server rather than SMART, scheduled jobs or the web service', { skip: process.platform === 'win32' }, () => {
	execFileSync('bash', ['tests/service-detection.sh']);
});
