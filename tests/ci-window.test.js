// CI statistics: the chart and the table cover the same days, and those days are complete or said not to be (audit, point 06).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/lib/server/db.js';
import { ciStats } from '../src/lib/server/analyze.js';
import { collectRuns, coverage, dailyRuns } from '../src/lib/server/runs.js';
import { createCollector } from '../src/lib/server/collector.js';

const DAY = 864e5;
const one = (/** @type {string} */ created, /** @type {any} */ o = {}) => ({ id: created, repo: 'o/r', label: 'A', name: 'CI', status: 'completed', conclusion: 'success', state: 'ok', created, started: created, updated: created, ...o });

test('the table and the chart count the same runs on both edges of the window', () => {
	const now = Date.parse('2026-12-27T12:00:00Z');
	// 13 Dec 21:00 UTC is still the 13th in Warsaw (outside), 23:30 UTC is already the 14th (inside).
	const runs = [one('2026-12-13T21:00:00Z'), one('2026-12-13T23:30:00Z'), one('2026-12-27T11:00:00Z')];
	const chart = dailyRuns(runs, 14, now).reduce((n, d) => n + d.ok, 0);
	const table = ciStats(runs, 14, now).workflows.reduce((n, w) => n + w.total, 0);
	assert.equal(chart, 2);
	assert.equal(table, chart);
});

test('days around both changes of the clock: each once, in order', () => {
	assert.deepEqual(dailyRuns([], 3, Date.parse('2026-10-25T22:30:00Z')).map((d) => d.day), ['2026-10-23', '2026-10-24', '2026-10-25']);
	assert.deepEqual(dailyRuns([], 3, Date.parse('2026-03-29T22:30:00Z')).map((d) => d.day), ['2026-03-28', '2026-03-29', '2026-03-30']);
	assert.deepEqual(dailyRuns([], 2, Date.parse('2026-01-01T00:10:00Z')).map((d) => d.day), ['2025-12-31', '2026-01-01']);
});

/** GitHub with `n` runs, one every `every` minutes, the newest a minute old. @param {number} n @param {number} every @param {any} [o] */
function github(n, every, { remaining = 4000, broken = false } = {}) {
	const t0 = Date.now() - 60e3;
	const runs = Array.from({ length: n }, (_, i) => ({ id: n - i, name: 'CI', path: '.github/workflows/ci.yml', event: 'push', status: 'completed', conclusion: 'success', head_branch: 'main', head_sha: 'a'.repeat(40), created_at: new Date(t0 - i * every * 60e3).toISOString(), updated_at: new Date(t0 - i * every * 60e3).toISOString(), run_attempt: 1 }));
	/** @type {string[]} */
	const asked = [];
	const gh = {
		hasToken: true, rate: { remaining }, misses: { count: 0, why: 'down' },
		async get(/** @type {string} */ p) {
			asked.push(p);
			const u = new URL('http://x/' + p);
			if (/actions\/runs$/.test(u.pathname)) {
				const page = Number(u.searchParams.get('page') ?? 1), per = Number(u.searchParams.get('per_page')), from = u.searchParams.get('created')?.replace('>=', '');
				if (from && broken) throw Object.assign(new Error('GitHub nie odpowiada'), { status: 502 });
				return { workflow_runs: runs.filter((r) => !from || r.created_at >= from).slice((page - 1) * per, page * per) };
			}
			if (/^\/repos\/[^/]+\/[^/]+$/.test(u.pathname)) return { default_branch: 'main', pushed_at: 'x', html_url: 'u' };
			if (/ci\.yml/.test(p)) return 'on:\n  push:\n    branches: [main]\n';
			throw Object.assign(new Error('nie ma'), { status: 404 });
		}
	};
	const db = openDb(':memory:');
	db.prepare("INSERT INTO repos (full_name, label, kind) VALUES ('o/r', 'A', 'desktop')").run();
	return { runs, asked, collector: createCollector({ db, gh: /** @type {any} */ (gh), log: () => {} }) };
}

for (const [n, every] of [[51, 60], [401, 45], [30, 60]])
	test(`${n} runs in the window: all are counted`, async () => {
		const { collector } = github(n, every);
		await collector.refresh();
		collector.stop();
		const s = collector.get();
		assert.equal(dailyRuns(collectRuns(s), 14).reduce((a, d) => a + d.ok, 0), n);
		assert.equal(coverage(s, 14).complete, true);
		assert.equal(s.repos[0].runs.length, Math.min(50, n), 'the pages that show the newest runs keep their short list');
	});

test('the older part is asked for once, not every minute; new runs still come in', async () => {
	const { collector, asked, runs } = github(200, 60);
	await collector.refresh();
	const first = asked.filter((p) => p.includes('created=')).length;
	assert.ok(first >= 1 && first <= 3, String(first));
	runs.unshift({ ...runs[0], id: 999, conclusion: 'failure', created_at: new Date().toISOString() });
	await collector.refresh();
	collector.stop();
	assert.equal(asked.filter((p) => p.includes('created=')).length, first);
	assert.equal(collectRuns(collector.get()).filter((r) => r.state === 'bad').length, 1);
	assert.equal(collectRuns(collector.get()).length, 201);
});

test('GitHub does not give the older part, or its limit runs low: the page says from when the numbers are full', async () => {
	for (const o of [{ broken: true }, { remaining: 100 }]) {
		const { collector } = github(200, 60, o);
		await collector.refresh();
		collector.stop();
		const c = coverage(collector.get(), 14);
		assert.equal(c.complete, false);
		assert.deepEqual(c.missing, ['A']);
		assert.ok(c.from && c.from > new Date(Date.now() - 4 * DAY).toISOString().slice(0, 10), String(c.from));
	}
});

test('a release is judged on answers asked for now, and not when GitHub is silent', async () => {
	const { collector, runs } = github(3, 60);
	await collector.refresh();
	collector.stop();
	runs[0].conclusion = 'failure';
	assert.equal((await collector.recheck('o/r'))?.ci.level, 'bad');
	assert.equal(await collector.recheck('o/none'), null);
});
