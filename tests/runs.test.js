import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyActivity, dailyRuns } from '../src/lib/server/runs.js';

const now = Date.parse('2026-12-20T12:00:00Z');
const ago = (/** @type {number} */ d) => new Date(now - d * 86400000).toISOString();

test('dailyRuns: average wait counts every finished run, and is unknown on a day without runs', () => {
	const run = (/** @type {any} */ x) => ({ state: 'ok', created: ago(0), queued: 0, ...x });
	const d = dailyRuns([run({ queued: 4 }), run({ state: 'bad', queued: 2 }), run({ state: 'run', queued: 99 })], 2, now);
	assert.equal(d[1].wait, 3);
	assert.equal(d[0].wait, null);
});

test('dailyActivity: counts by kind and skips drafts', () => {
	const d = dailyActivity([{ commits: [{ date: ago(1) }, { date: ago(0) }], runs: [], releases: [{ date: ago(0) }, { date: ago(0), draft: true }] }], 3, now);
	assert.deepEqual(d.map((x) => [x.commit, x.release]), [[0, 0], [1, 0], [1, 1]]);
});

test('dailyActivity: a cut list hides the days it does not cover in full', () => {
	const commits = [{ date: ago(0) }, { date: ago(1) }, { date: ago(2) }];
	const caps = { runs: 50, commits: 3, releases: 15 };
	assert.deepEqual(dailyActivity([{ commits, runs: [], releases: [] }], 14, now, caps).map((x) => x.commit), [1, 1]);
	assert.equal(dailyActivity([{ commits, runs: [], releases: [] }], 14, now, { ...caps, commits: 4 }).length, 14);
	assert.equal(dailyActivity([{ error: 'x' }], 14, now, caps).length, 14);
});
