// Other computers of the owner: the code they give, the way to them, and what happens when one goes away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/lib/server/db.js';
import { createPcs, explainPc } from '../src/lib/server/pc.js';
import { connectCommand, createRemotes, panelKey, readCode, wake } from '../src/lib/server/pc-remote.js';

const KEY = 'ssh-ed25519 ' + 'A'.repeat(68);
const code = (/** @type {any} */ o) => 'LISEK-' + Buffer.from(JSON.stringify({ v: 1, name: 'STACJONARNY', ips: ['192.168.1.30'], port: 22, mac: 'aa:bb:cc:dd:ee:ff', key: KEY, ...o })).toString('base64url');

test('the code from another computer is read, also cut into lines', () => {
	const c = code({});
	assert.deepEqual(readCode('  ' + c.slice(0, 50) + '\r\n' + c.slice(50) + ' '), { name: 'STACJONARNY', ips: ['192.168.1.30'], port: 22, mac: 'aa:bb:cc:dd:ee:ff', key: KEY });
	assert.equal(readCode(code({ ips: '10.0.0.5' }))?.ips[0], '10.0.0.5');
	assert.equal(readCode(code({ mac: '' }))?.mac, '');
});

test('a code that could smuggle something into a command is refused', () => {
	for (const bad of ['', 'LISEK-', 'x']) assert.equal(readCode(bad), null);
	for (const o of [{ ips: ['8.8.8.8'] }, { ips: ['-oProxyCommand=x'] }, { ips: [] }, { port: 0 }, { port: '22 -o x' }, { key: KEY + '\nx' }, { key: 'ssh-rsa AAAA' }, { v: 2 }]) assert.equal(readCode(code(o)), null, JSON.stringify(o));
	assert.equal(readCode(code({ mac: '$(x)' }))?.mac, '');
	assert.equal(readCode(code({ name: '<b>"a"; rm\n' }))?.name, 'ba rm');
});

test('one key for the panel, the computer pinned to its own key, the same computer twice is one', () => {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-far-'));
	const db = openDb(join(dir, 'panel.db'));
	const k = panelKey(dir);
	assert.match(k, /^ssh-ed25519 \S+$/);
	assert.equal(panelKey(dir), k);
	assert.ok(connectCommand(k).includes(k));
	const r = createRemotes(db, dir);
	const one = r.add({ name: 'A', host: '192.168.1.30', port: 22, mac: '', key: KEY });
	const again = r.add({ name: 'A', host: '192.168.1.31', port: 22, mac: '', key: KEY });
	assert.equal(again.id, one.id);
	assert.equal(r.list().length, 1);
	assert.equal(readFileSync(join(dir, 'pc_known_hosts'), 'utf8'), `${one.id} ${KEY}\n`);
	const a = r.agent(one.id);
	assert.ok(a?.args.includes('StrictHostKeyChecking=yes') && a.args.includes(`HostKeyAlias=${one.id}`));
	assert.equal(a?.args.at(-1), 'lisek-panel@192.168.1.31');
	r.remove(one.id);
	assert.equal(r.agent(one.id), null);
	assert.equal(readFileSync(join(dir, 'pc_known_hosts'), 'utf8'), '');
	db.close();
	rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('a computer that goes away is told about once, and once when it is back', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-far-'));
	const db = openDb(join(dir, 'panel.db'));
	const remotes = createRemotes(db, dir);
	const r = remotes.add({ name: 'STACJONARNY', host: '192.168.1.30', port: 22, mac: '', key: KEY });
	/** @type {any[]} */
	const told = [];
	let up = true;
	const status = { agent: 1, pc: true, time: Math.round(Date.now() / 1000), hostname: 'STACJONARNY', os: 'Windows 11', uptime: 100, cpu: 5, cores: 4, mem: { total: 8e9, available: 6e9, swapTotal: 0, swapFree: 0 }, disks: [], drives: [], gpus: [], net: [], top: { cpu: [], mem: [] } };
	const pcs = createPcs({ db, remotes, env: {}, notify: (/** @type {any[]} */ e) => void told.push(...e), log: () => {}, ask: async () => {
		if (!up) throw new Error(explainPc('ssh: connect to host 192.168.1.30 port 22: Connection timed out'));
		return status;
	} });
	const pc = pcs.find(r.id);
	assert.ok(pc?.far);
	await pc.check();
	assert.equal(pc.get().ok, true);
	up = false;
	for (let i = 0; i < 6; i++) await pc.check().catch(() => {});
	up = true;
	for (let i = 0; i < 2; i++) await pc.check();
	assert.deepEqual(told.filter((e) => e.kind === 'pc_gone').map((e) => e.title), ['💻 STACJONARNY zniknął z sieci', '💻 STACJONARNY jest znowu online']);
	pcs.remove(r.id);
	assert.equal(pcs.find(r.id), null);
	db.close();
	rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('trouble with the connection in plain words', () => {
	assert.match(explainPc('ssh: connect to host x port 22: No route to host'), /wyłączony, uśpiony/);
	assert.match(explainPc('No ED25519 host key is known for pc1 and you have requested strict checking.\nHost key verification failed.'), /inny komputer/);
	assert.match(explainPc('lisek-panel@x: Permission denied (publickey).'), /nie wpuścił/);
});

test('the wake-up signal needs a real card address', async () => {
	await assert.rejects(wake(''), /karty sieciowej/);
	await wake('aa:bb:cc:dd:ee:ff').catch((e) => assert.match(e.message, /budzenia/));
});
