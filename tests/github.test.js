import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/lib/server/db.js';
import { createGitHub } from '../src/lib/server/github.js';

function fakeFetch() {
	const calls = [];
	const fn = async (url, opts) => {
		calls.push({ url, headers: opts.headers });
		const h = new Headers({ etag: '"v1"', 'x-ratelimit-remaining': '4990', 'x-ratelimit-limit': '5000', 'x-ratelimit-reset': '2000000000' });
		if (opts.headers['If-None-Match'] === '"v1"') return new Response(null, { status: 304, headers: h });
		if (url.includes('missing')) return new Response('{}', { status: 404, headers: h });
		return new Response(JSON.stringify({ ok: true }), { status: 200, headers: h });
	};
	return { fn, calls };
}

test('ETag cache: second call is a free 304', async () => {
	const db = openDb(':memory:');
	const f = fakeFetch();
	const gh = createGitHub({ token: 't', db, fetchImpl: f.fn, apiUrl: 'https://api.test' });
	assert.deepEqual(await gh.get('repos/a/b'), { ok: true });
	assert.deepEqual(await gh.get('repos/a/b'), { ok: true });
	assert.equal(f.calls[1].headers['If-None-Match'], '"v1"');
	assert.equal(gh.rate.saved, 1);
	assert.equal(gh.rate.remaining, 4990);
	assert.equal(f.calls[0].headers.Authorization, 'Bearer t');
});

test('404 becomes a plain-language error', async () => {
	const gh = createGitHub({ db: openDb(':memory:'), fetchImpl: fakeFetch().fn, apiUrl: 'https://api.test' });
	await assert.rejects(gh.get('repos/a/missing'), (e) => e.status === 404 && /Nie znaleziono/.test(e.message));
});

test('explainWriteError: plain words for refused actions', async () => {
	const { explainWriteError } = await import('../src/lib/server/github.js');
	assert.match(explainWriteError(403, 'Resource not accessible by personal access token'), /Resource owner/);
	assert.match(explainWriteError(403, 'Approval pending'), /zatwierdzić/);
	assert.match(explainWriteError(401), /wygasł/);
	assert.match(explainWriteError(403, ''), /Read and write/);
});

test('GitHub that hangs: saved data after the time limit, the next requests do not wait, and it is counted', async (t) => {
	const db = openDb(':memory:');
	let hang = false;
	let calls = 0;
	const f = fakeFetch();
	const gh = createGitHub({
		db, apiUrl: 'https://api.test', timeoutMs: 50,
		fetchImpl: /** @type {any} */ ((url, o) => {
			calls++;
			return hang ? new Promise((_, no) => o.signal.addEventListener('abort', () => no(o.signal.reason))) : f.fn(url, o);
		})
	});
	// The time limit alone does not keep Node running (a real, open connection does).
	const alive = setTimeout(() => {}, 5000);
	t.after(() => clearTimeout(alive));
	await gh.get('repos/a/b');
	assert.equal(gh.misses.count, 0);
	hang = true;
	assert.deepEqual(await gh.get('repos/a/b'), { ok: true });
	assert.deepEqual(await gh.get('repos/a/b'), { ok: true });
	assert.equal(calls, 2, 'the third request did not wait for a silent GitHub');
	assert.deepEqual(gh.misses, { count: 2, why: 'down' });
	await assert.rejects(gh.get('repos/a/new'), /Brak połączenia/);
});

test('a failure at GitHub (5xx) keeps the saved data and is counted', async () => {
	const f = fakeFetch();
	let broken = false;
	const gh = createGitHub({ db: openDb(':memory:'), apiUrl: 'https://api.test', fetchImpl: /** @type {any} */ ((u, o) => (broken ? new Response('oops', { status: 502 }) : f.fn(u, o))) });
	await gh.get('repos/a/b');
	broken = true;
	assert.deepEqual(await gh.get('repos/a/b'), { ok: true });
	assert.equal(gh.misses.count, 1);
});

test('collector: while GitHub is silent the time of the last check stays, with the reason', async () => {
	const { createCollector } = await import('../src/lib/server/collector.js');
	const gh = { rate: {}, hasToken: true, misses: { count: 0, why: 'down' }, get: async () => { throw Object.assign(new Error('x'), { status: 404 }); } };
	const c = createCollector({ db: openDb(':memory:'), gh: /** @type {any} */ (gh), log: () => {} });
	await c.refresh();
	const at = c.get().updatedAt;
	assert.ok(at);
	assert.equal(c.get().trouble, null);
	let n = 0;
	Object.defineProperty(gh.misses, 'count', { get: () => n++ }); // one more missing answer each time it is read
	await c.refresh();
	c.stop();
	assert.equal(c.get().updatedAt, at);
	assert.equal(c.get().trouble.why, 'down');
});

test('collector: a red run whose job only got no machine is a warning, until a re-run really fails', async () => {
	const { createCollector } = await import('../src/lib/server/collector.js');
	const db = openDb(':memory:');
	const n = 'o/r';
	db.prepare("INSERT INTO repos (full_name, label, kind) VALUES (?, 'Desktop', 'desktop')").run(n);
	const at = new Date().toISOString();
	let attempt = 1;
	const step = (/** @type {string} */ conclusion) => [{ name: 'Run tests', status: 'completed', conclusion }];
	const get = async (/** @type {string} */ p) => {
		if (p === `repos/${n}`) return { default_branch: 'main', pushed_at: at };
		if (p.includes('/actions/runs?')) return { workflow_runs: [{ id: 7, name: 'CI', event: 'push', status: 'completed', conclusion: 'failure', head_branch: 'main', created_at: at, updated_at: at, run_attempt: attempt }] };
		if (p.includes('/actions/runs/7/jobs')) return { jobs: [
			{ name: 'linux', status: 'completed', conclusion: 'success', runner_name: 'r', steps: step('success') },
			attempt === 1 ? { name: 'macos-aarch64', status: 'completed', conclusion: 'cancelled', runner_name: '', steps: [] } : { name: 'macos-aarch64', status: 'completed', conclusion: 'failure', runner_name: 'r', steps: step('failure') }
		] };
		throw Object.assign(new Error('x'), { status: 404 });
	};
	const c = createCollector({ db, gh: /** @type {any} */ ({ rate: {}, hasToken: true, misses: { count: 0 }, get }), log: () => {} });
	for (let i = 0; i < 2; i++) { // the second look uses what is remembered
		await c.refresh();
		assert.equal(c.get().repos[0].ci.level, 'warn');
		assert.match(c.get().events.find((/** @type {any} */ e) => e.type === 'ci').title, /niedokończone/);
	}
	attempt = 2;
	await c.refresh();
	c.stop();
	assert.equal(c.get().repos[0].ci.level, 'bad');
	assert.deepEqual(c.get().repos[0].runs[0].fails, [{ job: 'macos-aarch64', step: 'Run tests' }]);
});

test('an answer that never changes counts as used, so tidying up leaves it', async () => {
	const { prune, CACHE_DAYS } = await import('../src/lib/server/db.js');
	const db = openDb(':memory:');
	const old = Date.now() - (CACHE_DAYS + 1) * 864e5;
	const put = db.prepare('INSERT INTO cache (url, etag, body, fetched_at) VALUES (?, ?, ?, ?)');
	put.run('https://x.test/used', 'e', '{"a":1}', old);
	put.run('https://x.test/unused', 'e', '{}', old);
	const gh = createGitHub({ apiUrl: 'https://x.test', db, fetchImpl: /** @type {any} */ (async () => new Response(null, { status: 304 })) });
	assert.deepEqual(await gh.get('used'), { a: 1 });
	prune(db);
	assert.deepEqual(/** @type {any[]} */ (db.prepare('SELECT url FROM cache').all()).map((r) => r.url), ['https://x.test/used']);
});

test('the audit log keeps a year, and the date of the last password change', async () => {
	const { prune, AUDIT_DAYS } = await import('../src/lib/server/db.js');
	const db = openDb(':memory:');
	const add = db.prepare("INSERT INTO audit (at, user, action, target, result) VALUES (?, 'ola', ?, '', 'ok')");
	const old = Date.now() - (AUDIT_DAYS + 1) * 864e5;
	add.run(old, 'logowanie');
	add.run(old, 'zmiana hasła');
	add.run(old + 2 * 864e5, 'wylogowanie');
	prune(db);
	assert.deepEqual(/** @type {any[]} */ (db.prepare('SELECT action FROM audit ORDER BY id').all()).map((r) => r.action), ['zmiana hasła', 'wylogowanie']);
});
