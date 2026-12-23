// Long machine history, the audit log filters and the public status page's uptime.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb, audit } from '../src/lib/server/db.js';
import { rollup, series } from '../src/lib/server/metrics.js';
import { noteState, recordUptime, serverUp, since, uptimeSummary } from '../src/lib/server/uptime.js';
import { auditFilter, csvCell } from '../src/lib/server/auditlog.js';

const H = 3600e3;
const T0 = Date.UTC(2026, 11, 1, 0, 0, 0);

test('history: minutes roll up into 10-minute and hourly rows once, and ranges read them', () => {
	const db = openDb(':memory:');
	const minutes = [];
	for (let i = 0; i < 24 * 60; i++) minutes.push({ t: T0 + i * 60e3, cpu: i % 60, mem: 50, temp: 40 + (i % 10), rx: 1, tx: 2, gpu: null, disk: 70 });
	const now = T0 + 24 * H + 30e3;
	const added = rollup(db, minutes, now);
	assert.equal(added, 144 + 24);
	assert.equal(rollup(db, minutes, now), 0, 'nothing twice');
	const h = /** @type {any} */ (db.prepare('SELECT * FROM host_metrics WHERE res = 60 ORDER BY t LIMIT 1').get());
	assert.equal(h.n, 60);
	assert.equal(h.cpu, 29.5);
	assert.equal(h.cpu_max, 59);
	assert.equal(h.temp_max, 49);
	const week = series(db, '7d', minutes, now);
	assert.equal(week.points.length, 48, '30-minute points');
	assert.equal(week.points[0].disk, 70);
	assert.ok(week.points[0].tempMax >= 49);
	assert.equal(series(db, '24h', minutes, now).points.length, 288);
	assert.equal(series(db, 'nonsense', minutes, now).points.length, 288);
	// Old rows go: 10-minute rows after 15 days.
	rollup(db, [{ t: now + 20 * 864e5, cpu: 1 }], now + 20 * 864e5 + 11 * 60e3);
	assert.equal(/** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM host_metrics WHERE res = 10 AND t < ?').get(now)).n, 0);
});

test('uptime: per-hour counts, percentages, days without data, since when', () => {
	const db = openDb(':memory:');
	const now = Date.now();
	for (let i = 0; i < 120; i++) recordUptime(db, i !== 100, now - (120 - i) * 60e3);
	const s = uptimeSummary(db, now);
	assert.equal(s.days.length, 90);
	assert.ok(s.day != null && s.day > 99 && s.day < 100);
	assert.equal(s.days.filter((d) => d.total).length >= 1, true);
	assert.equal(s.days[0].total, 0, 'old days: no data, not down');
	assert.equal(since(db, true), null, 'not seen yet');
	noteState(db, true, 1000);
	noteState(db, true, 2000);
	assert.equal(since(db, true), 1000);
	noteState(db, false, 3000);
	assert.equal(since(db, false), 3000);
	assert.equal(since(db, true), null);
	assert.equal(serverUp({ configured: true, ok: false, checkedAt: 'x' }, { configured: true, ok: true, status: { service: { running: true } } }), false, 'the address probe wins');
	assert.equal(serverUp({ configured: false, ok: false, checkedAt: null }, { configured: true, ok: true, status: { service: { running: true } } }), true);
	assert.equal(serverUp({ configured: false, ok: false, checkedAt: null }, { configured: false, ok: false, status: null }), null);
});

test('audit log: filters combine, LIKE characters are plain text, CSV is spreadsheet-safe', () => {
	const db = openDb(':memory:');
	audit(db, 'Przemol', 'logowanie', '10.0.0.5', 'ok');
	audit(db, 'Ania', 'Terminal: wpisano', 'thinkpad', 'df -h');
	audit(db, 'Przemol', 'Przenieś do kosza (biblioteka)', '/srv/media/a_b%.mkv', 'odmowa: zły kod');
	const rows = (/** @type {Record<string, string>} */ q) => {
		const f = auditFilter(new URLSearchParams(q), true);
		return /** @type {any[]} */ (db.prepare(`SELECT action FROM audit ${f.sql}`).all(...f.args)).map((r) => r.action);
	};
	assert.equal(rows({}).length, 3);
	assert.deepEqual(rows({ kto: 'Ania' }), ['Terminal: wpisano']);
	assert.deepEqual(rows({ rodzaj: 'terminal' }), ['Terminal: wpisano']);
	assert.deepEqual(rows({ q: 'a_b%' }), ['Przenieś do kosza (biblioteka)']);
	assert.deepEqual(rows({ q: '_' }), ['Przenieś do kosza (biblioteka)']);
	assert.deepEqual(rows({ wynik: 'bad' }), ['Terminal: wpisano', 'Przenieś do kosza (biblioteka)']);
	assert.deepEqual(rows({ rodzaj: 'login', wynik: 'ok' }), ['logowanie']);
	assert.equal(rows({ od: '2000-01-01', do: '2000-01-02' }).length, 0);
	assert.equal(rows({ od: 'x; DROP TABLE audit' }).length, 3, 'bad dates are ignored');
	assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
	assert.equal(csvCell('a;b'), '"a;b"');
	assert.equal(csvCell(null), '');
});
