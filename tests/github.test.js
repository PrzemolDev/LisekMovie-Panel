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
