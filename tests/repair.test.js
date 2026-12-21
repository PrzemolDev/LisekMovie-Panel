// Repairs in Diagnostyka, history of failures, and "is anyone watching".
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, audit } from '../src/lib/server/db.js';
import { createHostMonitor, hostReport } from '../src/lib/server/host.js';
import { incidentList, track } from '../src/lib/server/incidents.js';
import { watchVerdict } from '../src/lib/server/watching.js';
import { checks } from '../src/lib/server/diagnose.js';
import { FIXES, blocked } from '../src/lib/server/repair.js';
import { createServerProbe } from '../src/lib/server/lisekserver.js';
import { requiredRole } from '../src/lib/roles.js';

const status = (o = {}) => ({
	agent: 11, time: 1000, hostname: 'box', cpu: 5, cores: 4, load: [0, 0, 0], rootHelper: true,
	mem: { total: 8e9, available: 6e9 }, disks: [{ mount: '/', size: 100, used: 40, avail: 60 }], temps: [], net: { rx: 0, tx: 0 },
	service: { name: 'lisek-server.service', manager: 'system', state: 'active', running: true, canRestart: true },
	system: { failedUnits: 0, clients: 0, port: 8096 }, update: { state: 'never' }, ...o
});
const seen = (/** @type {any} */ s, more = {}) => ({ ok: true, status: s, report: hostReport(s, { ok: true, error: null }), ...more });
const down = status({ service: { name: 'lisek-server.service', manager: 'system', state: 'failed', running: false }, system: { failedUnits: 1 } });
const T = 1_800_000_000_000, MIN = 60e3;
/** @param {any} db @param {string} action @param {number} at */
const did = (db, action, at) => {
	audit(db, 'ola', action, 'box', 'ok');
	db.prepare('UPDATE audit SET at = ? WHERE id = (SELECT MAX(id) FROM audit)').run(at);
};

test('incidents: one failure with its length and what helped', () => {
	const db = openDb(':memory:');
	track(db, seen(status()), T);
	track(db, seen(down), T + MIN);
	track(db, seen(down), T + 2 * MIN);
	let l = incidentList(db, 10, T + 3 * MIN).list;
	assert.equal(l.length, 1, 'the failed unit of the server itself is not a second failure');
	assert.equal(l[0].end, null);
	did(db, 'Uruchom serwer', T + 5 * MIN);
	track(db, seen(status()), T + 6 * MIN);
	l = incidentList(db, 10, T + 7 * MIN).list;
	assert.deepEqual([l[0].kind, l[0].end - l[0].start, l[0].helped, l[0].by, l[0].gap], ['service', 5 * MIN, 'Uruchom serwer', 'ola', false]);
	// Falling again a few minutes later is the same failure.
	track(db, seen(down), T + 9 * MIN);
	assert.equal(incidentList(db, 10, T + 9 * MIN).total, 1);
});

test('incidents: stopping or restarting the server from the panel is not a failure, nor is its update', () => {
	const db = openDb(':memory:');
	did(db, 'Zatrzymaj serwer', T);
	track(db, seen(down), T + 60 * MIN);
	assert.equal(incidentList(db, 10, T).total, 0);
	did(db, 'Uruchom serwer ponownie', T + 100 * MIN);
	track(db, seen(down), T + 101 * MIN);
	assert.equal(incidentList(db, 10, T).total, 0);
	track(db, seen(down), T + 103 * MIN);
	assert.equal(incidentList(db, 10, T).total, 1, 'still down after the restart: a failure');
	const db2 = openDb(':memory:');
	track(db2, seen({ ...down, system: { failedUnits: 0 }, update: { state: 'running' } }), T);
	assert.equal(incidentList(db2, 10, T).total, 0);
});

test('incidents: lost connection leaves other failures open; the panel being off makes the time approximate', () => {
	const db = openDb(':memory:');
	const full = status({ disks: [{ mount: '/', size: 100, used: 97, avail: 3 }] });
	track(db, seen(full), T);
	track(db, { ok: false, downSince: T + MIN }, T + 4 * MIN);
	let l = incidentList(db, 10, T).list;
	assert.deepEqual(l.map((x) => [x.kind, x.end]).sort(), [['disk', null], ['down', null]]);
	track(db, seen(status()), T + 120 * MIN);
	l = incidentList(db, 10, T).list;
	assert.ok(l.every((x) => x.end && x.gap));
	assert.equal(l.find((x) => x.kind === 'down').start, T + MIN, 'counted from the first failed look');
	assert.equal(l.find((x) => x.kind === 'disk').helped, null);
});

test('incidents: a restart by the watchdog is noted, and what repeats is pointed out', async () => {
	const db = openDb(':memory:');
	const s = (/** @type {number} */ n) => status({ service: { ...status().service, restarts: n } });
	let cur = s(0);
	const m = createHostMonitor({ db, dataDir: '/x', env: { LISEK_HOST_SSH: 'a@b' }, run: async () => cur, onCheck: (x) => track(db, x), log: () => {} });
	await m.check();
	assert.equal(incidentList(db).total, 0);
	cur = s(1);
	await m.check();
	const l = incidentList(db);
	assert.match(l.list[0].helped, /Strażnik/);
	for (let i = 1; i <= 3; i++) {
		track(db, seen(status({ update: { state: 'done', exit: 1 } })), Date.now() + i * 60 * MIN);
		track(db, seen(status({ update: { state: 'done', exit: 0 } })), Date.now() + i * 60 * MIN + MIN);
	}
	assert.deepEqual(incidentList(db).often.map((o) => [o.key, o.n]), [['update', 3]]);
});

test('checks: every problem the panel can fix has its repair, the rest none', () => {
	const diag = { http: 200, httpTime: 0.01, db: 0, dns: true, internet: 200, ntp: 'yes', ffmpeg: 'x', dri: 'y' };
	const fixOf = (/** @type {any} */ o, /** @type {string} */ id) => checks({ status: status(), diag, ...o }).find((c) => c.id === id)?.fix;
	assert.equal(fixOf({ status: down, diag: { ...diag, http: 0 } }, 'service'), 'server-start');
	assert.ok(!checks({ status: down, diag: { ...diag, http: 0 } }).some((c) => c.id === 'http'), 'a stopped server is one problem, not two');
	assert.equal(fixOf({ diag: { ...diag, http: 0 } }, 'http'), 'server-restart');
	assert.equal(fixOf({ diag: { ...diag, http: 0, db: 2 } }, 'http'), undefined, 'database first');
	assert.equal(fixOf({ diag: { ...diag, http: 0, db: 2 } }, 'db'), 'db-restart');
	assert.equal(fixOf({ status: status({ disks: [{ mount: '/', used: 96, avail: 4 }] }) }, 'disk/'), 'disk');
	assert.equal(fixOf({ status: status({ disks: [{ mount: '/mnt/films', used: 96, avail: 4 }] }) }, 'disk/mnt/films'), undefined, 'cleaning the system does not free a media disk');
	assert.equal(fixOf({ status: status({ disks: [{ mount: '/boot', used: 96, avail: 4 }] }) }, 'disk/boot'), 'boot');
	assert.equal(fixOf({ units: { failed: [{ unit: 'cups.service' }] } }, 'units'), 'units');
	const failed = status({ update: { state: 'done', exit: 1 } });
	for (const [cause, fix] of [['cleanup', 'disk'], ['git-stash', 'update-stash'], ['lowmem', 'update-lowmem'], ['retry', 'update'], [null, undefined]]) assert.equal(fixOf({ status: failed, update: { title: 't', text: 'x', fix: cause } }, 'update'), fix);
	assert.equal(fixOf({ diag: { ...diag, dns: false } }, 'net'), undefined);
});

test('repairs: blocked with a reason, and only the right roles', () => {
	assert.equal(blocked('server-start', status()), null);
	assert.match(blocked('server-start', status({ rootHelper: false })) ?? '', /pomocnika/);
	assert.match(blocked('server-restart', status({ update: { state: 'running' } })) ?? '', /Trwa aktualizacja/);
	assert.match(blocked('update', status({ disks: [{ mount: '/', used: 97, avail: 3 }] })) ?? '', /97%/);
	const need = (/** @type {string} */ fix) => requiredRole('/maszyna/diagnostyka', 'repair', (n) => (n === 'fix' ? [fix] : []));
	assert.deepEqual(Object.keys(FIXES).filter((f) => need(f) === 'admin').sort(), ['boot', 'disk', 'update-stash']);
	assert.equal(need('anything-else'), 'admin');
});

test('watching: the exact list when the server gives it, otherwise a careful guess', () => {
	const s = (o = {}) => ({ online: true, kind: 'movie', username: 'ola', title: 'Film', paused: false, ...o });
	assert.equal(watchVerdict({ sessions: [s(), s({ online: false }), s({ kind: 'ebook' })] }).title, 'Ogląda teraz: 1');
	assert.equal(watchVerdict({ sessions: [s({ paused: true })] }).level, 'info');
	assert.equal(watchVerdict({ sessions: [], clients: 9, tx: 9e6 }).level, 'ok');
	assert.deepEqual([watchVerdict({ clients: 0 }).level, watchVerdict({ clients: 0 }).sure], ['ok', true]);
	assert.deepEqual([watchVerdict({ clients: 2, tx: 900e3 }).level, watchVerdict({ clients: 2, tx: 900e3 }).sure], ['warn', false]);
	assert.equal(watchVerdict({ clients: 2, tx: 2000 }).level, 'info');
	assert.equal(watchVerdict({}).sure, false);
});

test('watching: a server that refuses the key is not asked again and again', async () => {
	let n = 0;
	const f = (/** @type {any} */ status, /** @type {any} */ body) => async () => (n++, new Response(JSON.stringify(body), { status }));
	const p = createServerProbe({ url: 'http://x', statsKey: 'k', fetchImpl: /** @type {any} */ (f(401, {})), log: () => {} });
	assert.equal(await p.sessions(), null);
	assert.equal(await p.sessions(), null);
	assert.equal(n, 1);
	const ok = createServerProbe({ url: 'http://x', statsKey: 'k', fetchImpl: /** @type {any} */ (f(200, { sessions: [{ kind: 'movie' }] })), log: () => {} });
	assert.equal((await ok.sessions())?.length, 1);
});
