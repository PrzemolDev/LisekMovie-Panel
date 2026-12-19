// Stage 3: network and security page helpers, and the new agent / helper verbs refusing bad input.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { portInfo, securityTodo } from '../src/lib/server/netinfo.js';
import { commandOk } from '../src/lib/server/host.js';

const unix = { skip: process.platform === 'win32' };

test('ports: plain names and who can reach them', () => {
	const s = portInfo('tcp\t0.0.0.0:8096\tlisek-server', 8096);
	assert.equal(s.port, 8096);
	assert.equal(s.local, false);
	assert.match(s.what, /serwer LisekMovie/);
	const db = portInfo('tcp\t127.0.0.1:5432\tpostgres');
	assert.equal(db.local, true);
	assert.match(db.what, /PostgreSQL/);
	const v6 = portInfo('tcp\t[::1]:631\tcupsd');
	assert.equal(v6.host, '::1');
	assert.equal(v6.local, true);
	assert.match(portInfo('udp\t0.0.0.0:9999\t').what, /nieznany/);
});

test('security to-do list: worst first, nothing when all is fine', () => {
	const bad = securityTodo(
		{ sshd: ['permitrootlogin yes', 'passwordauthentication yes'], sshFails7d: 120, autoUpdates: false },
		{ firewall: 'none', ports: [portInfo('tcp\t0.0.0.0:5432\tpostgres'), portInfo('tcp\t0.0.0.0:2375\tdockerd')] },
		{ system: { securityUpdates: 3 } }
	);
	assert.equal(bad[0].level, 'bad');
	assert.ok(bad.some((x) => /Baza danych/.test(x.title)));
	assert.ok(bad.some((x) => /Docker/.test(x.title)));
	assert.deepEqual(securityTodo({ sshd: ['permitrootlogin no', 'passwordauthentication no'], sshFails7d: 0, autoUpdates: true }, { firewall: 'ufw-on', ports: [] }, {}), []);
});

test('commands: stage 3 verbs and their arguments', () => {
	for (const c of ['net-info', 'net-test', 'net-root', 'security-info', 'ssh-password off', 'power-settings', 'power-set lid ignore', 'docker-list', 'docker-logs web_1', 'docker-restart web_1']) assert.ok(commandOk(c), c);
	for (const c of ['ssh-password off on', 'docker-logs a;b', 'net-test x y']) assert.equal(commandOk(c), false, c);
});

test('root helper: stage 3 verbs refuse bad options', unix, () => {
	const run = (/** @type {string[]} */ a) => JSON.parse(spawnSync('bash', ['deploy/host-agent/lisek-panel-root.sh', ...a]).stdout.toString().trim() || '{}');
	assert.equal(run(['ssh-password', 'maybe']).ok, false);
	assert.equal(run(['power-set', 'lid', 'explode']).ok, false);
	assert.equal(run(['power-set', 'fan', 'max']).ok, false);
	assert.equal(run(['docker-restart', '../x']).ok, false);
});

test('commands: container verbs', () => {
	for (const c of ['docker-unused', 'docker-prune', 'docker-update jellyseerr']) assert.ok(commandOk(c), c);
	assert.equal(commandOk('docker-update a b'), false);
});

test('diagnostic report: secrets are removed, the rest stays', async () => {
	const { redact } = await import('../src/lib/server/diagnose.js');
	const t = redact([
		'DATABASE_URL=postgres://lisekmovie:hunter2@localhost/lisekmovie',
		'LISEK_SECRET_KEY=abcdef0123456789',
		'GITHUB_TOKEN: ghp_abcdefghijklmnopqrstuvwxyz0123',
		'Authorization: Bearer abc.def.ghi',
		'{"smtp_password":"x1","name":"ok"}',
		'-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----',
		'LISEK_LOG_LEVEL=info'
	].join('\n'));
	for (const s of ['hunter2', 'abcdef0123456789', 'ghp_abc', 'abc.def.ghi', 'x1"', 'AAAA']) assert.ok(!t.includes(s), s);
	assert.ok(t.includes('postgres://lisekmovie:***@localhost/lisekmovie'));
	assert.ok(t.includes('LISEK_LOG_LEVEL=info'));
	assert.ok(t.includes('"name":"ok"'));
});

test('check everything: worst first, plain words', async () => {
	const { checks } = await import('../src/lib/server/diagnose.js');
	const l = checks({
		status: { service: { name: 'lisekmovie-server.service', running: false }, disks: [{ mount: '/', used: 96, avail: 4 }], mem: { total: 100, available: 50 }, system: { failedUnits: 0, port: 8096 } },
		diag: { http: 0, db: 0, dri: '/dev/dri/renderD128 ', ffmpeg: '/usr/bin/ffmpeg', hwaccels: 'vaapi qsv', dns: true, internet: 200, ntp: 'yes' },
		cert: { host: 'lisek.example', days: 5, issuer: "Let's Encrypt" }
	});
	assert.equal(l[0].level, 'bad');
	assert.ok(l.some((c) => c.id === 'service' && c.level === 'bad'));
	assert.ok(l.some((c) => c.id === 'disk/' && c.level === 'bad'));
	assert.ok(l.some((c) => c.id === 'cert' && c.level === 'bad'));
	assert.ok(l.some((c) => c.id === 'gpu' && c.level === 'ok'));
	assert.equal(l.at(-1).level, 'ok');
});

test('schedules: plain words and the format the helper accepts', async () => {
	const { makeSpec, specOk, specText } = await import('../src/lib/schedule.js');
	assert.equal(makeSpec([], '04:00'), 'daily@04:00');
	assert.equal(makeSpec(['thu', 'mon', 'mon'], '03:30'), 'mon+thu@03:30');
	assert.equal(makeSpec(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], '01:00'), 'daily@01:00');
	assert.equal(specText('mon+thu@03:30'), 'pon, czw o 03:30');
	assert.ok(specOk('sat+sun@05:15'));
	for (const bad of ['daily@24:00', 'mon,thu@03:30', 'xyz@03:00', 'daily@3:00']) assert.equal(specOk(bad), false, bad);
	for (const c of ['sched-set cleanup sat+sun@05:15', 'sched-del cleanup', 'watchdog on 5', 'sched-list']) assert.ok(commandOk(c), c);
	assert.equal(commandOk('sched-set cleanup mon,thu@03:30'), false);
});

test('root helper: schedules and watchdog refuse bad input', unix, () => {
	const run = (/** @type {string[]} */ a) => JSON.parse(spawnSync('bash', ['deploy/host-agent/lisek-panel-root.sh', ...a]).stdout.toString().trim() || '{}');
	assert.equal(run(['sched-set', 'rm-rf', 'daily@04:00']).ok, false);
	assert.equal(run(['sched-set', 'cleanup', 'daily@25:00']).ok, false);
	assert.equal(run(['sched-del', '../../etc']).ok, false);
	assert.equal(run(['watchdog', 'on', '99']).ok, false);
});

test('machine backups: only names and folders the helper itself uses', () => {
	for (const c of ['mb-list', 'mb-backup', 'mb-backup /media/usb1', 'mb-verify lisek-machine-20261219-174209.tar.gz', 'mb-restore lisek-machine-20261219-174209.tar.gz']) assert.ok(commandOk(c), c);
	assert.equal(commandOk('mb-backup /media/../etc'), false);
	const run = (/** @type {string[]} */ a) => JSON.parse(spawnSync('bash', ['deploy/host-agent/lisek-panel-root.sh', ...a]).stdout.toString().trim().split('\n').pop() || '{}');
	if (process.platform === 'win32') return;
	assert.equal(run(['mb-verify', '../../etc/shadow']).ok, false);
	assert.equal(run(['mb-restore', 'x.tar.gz']).ok, false);
	assert.equal(run(['mb-backup', '/etc']).ok, false);
});
