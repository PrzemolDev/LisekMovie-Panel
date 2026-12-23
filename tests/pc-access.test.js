// The locks on the terminal, the files and the power of the owner's computers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/lib/server/db.js';
import { OPEN_MINUTES, cleanEnv, createPcAccess, exposure, isHome } from '../src/lib/server/pc-access.js';

test('home, VPN and public addresses', () => {
	for (const ip of ['127.0.0.1', '::1', '192.168.1.20', '10.8.0.2', '172.20.1.1', '100.100.1.1', '::ffff:192.168.1.5', 'fe80::1%eth0', 'fd00::5']) assert.ok(isHome(ip), ip);
	for (const ip of ['8.8.8.8', '172.32.0.1', '::ffff:1.2.3.4', '2a00:1450::1', 'x', '']) assert.ok(!isHome(ip), ip);
});

test('who can reach the panel', () => {
	assert.equal(exposure({ HOST: '127.0.0.1' }).level, 'here');
	assert.equal(exposure({ HOST: '0.0.0.0', ORIGIN: 'http://192.168.1.10:3000' }).level, 'home');
	assert.equal(exposure({ HOST: '0.0.0.0', ORIGIN: 'http://laptop.local:3000' }).level, 'home');
	assert.equal(exposure({ HOST: '127.0.0.1', ORIGIN: 'http://localhost:3000' }).level, 'here');
	assert.equal(exposure({ ORIGIN: 'https://panel.example.com' }).level, 'public');
	assert.equal(exposure({ HOST: '127.0.0.1', PANEL_DOMAIN: 'panel.example.com' }).level, 'public');
	assert.equal(exposure({ PANEL_DOCKER: '1' }).level, 'public');
	assert.equal(exposure({ HOST: '0.0.0.0' }, true).level, 'public');
});

test('off by default, opened for a short time, closed by a visit from the internet', () => {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-acc-'));
	const db = openDb(join(dir, 'panel.db'));
	let t = 1e12;
	const a = createPcAccess({ db, actionsEnabled: true, env: { HOST: '0.0.0.0' }, now: () => t });
	a.unlock('s1');
	assert.equal(a.opened('s1'), false, 'the switch is off');
	a.set(true);
	assert.equal(a.opened('s1'), false);
	a.unlock('s1');
	assert.ok(a.opened('s1'));
	assert.equal(a.opened('s2'), false, 'another sign-in is not open');
	assert.equal(a.opened(null), false);
	t += (OPEN_MINUTES - 1) * 60000;
	assert.ok(a.opened('s1'), 'using it keeps it open');
	t += (OPEN_MINUTES - 1) * 60000;
	assert.ok(a.opened('s1', false));
	t += 2 * 60000;
	assert.equal(a.opened('s1'), false, 'only looking does not');
	a.unlock('s1');
	a.saw('192.168.1.7', '192.168.1.10:3000');
	a.saw('100.100.0.3', 'laptop.tail12.ts.net:3000');
	assert.ok(a.opened('s1'));
	a.saw('127.0.0.1', 'x.ngrok-free.app');
	assert.equal(a.opened('s1'), false, 'a tunnel');
	a.forget();
	a.unlock('s1');
	assert.ok(a.opened('s1'));
	a.saw('8.8.8.8', '1.2.3.4:3000');
	assert.match(a.blocked() ?? '', /spoza sieci domowej/);
	t += 8 * 864e5;
	assert.equal(a.blocked(), null, 'a week without such a visit');
	db.close();
	rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

test('programs started by the panel do not get its secrets', () => {
	const e = cleanEnv({ PATH: '/bin', GITHUB_TOKEN: 'x', GITHUB_WRITE_TOKEN: 'x', SMTP_URL: 'x', LISEK_STATS_KEY: 'x', PANEL_SETUP_CODE: 'x', DATA_DIR: 'x', ORIGIN: 'x', USERPROFILE: 'C:\\Users\\Ala' });
	assert.deepEqual(e, { PATH: '/bin', USERPROFILE: 'C:\\Users\\Ala' });
});
