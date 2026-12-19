import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createHostMonitor, explainSsh, hostConfig, hostReport, sshArgs } from '../src/lib/server/host.js';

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
	assert.equal(hostConfig('/d', { LISEK_HOST_SSH: 'lemon@192.168.1.20' }).configured, true);
	assert.equal(hostConfig('/d', { LISEK_HOST_SSH: 'lemon@x; rm -rf /' }).configured, false);
	const a = sshArgs(hostConfig('/d', { LISEK_HOST_SSH: 'lemon@h' }), 'status');
	assert.ok(a.includes('BatchMode=yes') && a.includes('StrictHostKeyChecking=accept-new'));
	assert.deepEqual(a.slice(-2), ['lemon@h', 'status']);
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
	assert.match(explainSsh('lemon@h: Permission denied (publickey).', 255), /host-setup/);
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
	assert.equal(m.history().length, 4);
});

test('agent script: valid JSON, refuses unknown commands', { skip: process.platform === 'win32' }, () => {
	const out = execFileSync('bash', ['deploy/host-agent/lisek-host-agent.sh', 'status'], { env: { ...process.env, HOME: process.env.TMPDIR || '/tmp' } }).toString();
	const j = JSON.parse(out);
	assert.equal(j.agent, 1);
	assert.ok(j.mem.total > 0 && Array.isArray(j.disks));
	let code = 0;
	try {
		execFileSync('bash', ['deploy/host-agent/lisek-host-agent.sh'], { env: { ...process.env, SSH_ORIGINAL_COMMAND: 'bash -i' }, stdio: 'pipe' });
	} catch (e) {
		code = /** @type {any} */ (e).status;
	}
	assert.equal(code, 2);
});
