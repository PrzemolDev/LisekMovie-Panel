// Saving a GitHub token from the browser: what is written to .env, and what a test of a token says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/lib/server/db.js';
import { createGitHub } from '../src/lib/server/github.js';
import { createTokenStore, looksLikeToken } from '../src/lib/server/token-store.js';

const NEW = 'github_pat_' + 'a'.repeat(40);

test('the token is changed in .env, everything else stays, the old one is gone', () => {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-token-'));
	try {
		const envFile = join(dir, '.env');
		writeFileSync(envFile, '# mine\r\nGITHUB_TOKEN=ghp_oldoldoldoldoldoldold\r\nPORT=3000\r\n');
		const env = /** @type {any} */ ({ GITHUB_TOKEN: 'ghp_oldoldoldoldoldoldold' });
		const s = createTokenStore({ env, envFile });
		assert.equal(s.blocked('read'), null);
		s.save('read', NEW);
		s.save('write', NEW + 'w');
		assert.equal(readFileSync(envFile, 'utf8'), `# mine\r\nGITHUB_TOKEN=${NEW}\r\nPORT=3000\r\nGITHUB_WRITE_TOKEN=${NEW}w\r\n`);
		assert.equal(env.GITHUB_TOKEN, NEW);
		assert.equal(existsSync(envFile + '.tmp'), false);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('never written: another line, a token the panel does not know, Docker', () => {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-token-'));
	try {
		const envFile = join(dir, '.env'), text = 'GITHUB_TOKEN=ghp_typedbyhandtypedbyhand\n';
		writeFileSync(envFile, text);
		assert.equal(looksLikeToken(NEW + '\nNODE_OPTIONS=x'), false);
		assert.equal(looksLikeToken('short'), false);
		for (const env of [{}, { GITHUB_TOKEN: 'ghp_fromthesystemfromthesystem' }]) {
			const s = createTokenStore({ env, envFile });
			assert.match(s.blocked('read') ?? '', /inny w pliku/);
			assert.throws(() => s.save('read', NEW));
		}
		const ok = createTokenStore({ env: { GITHUB_TOKEN: 'ghp_typedbyhandtypedbyhand' }, envFile });
		assert.throws(() => ok.save('read', NEW + '\nPORT=1'));
		assert.match(createTokenStore({ env: { PANEL_DOCKER: '1' }, envFile }).blocked('write') ?? '', /Docker/);
		assert.equal(readFileSync(envFile, 'utf8'), text);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('a test of a token: its end, the repositories it cannot see, and a wrong one', async () => {
	const db = openDb(':memory:');
	/** @type {string[]} */
	const used = [];
	const fetchImpl = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ o) => {
		used.push(o.headers.Authorization);
		if (o.headers.Authorization !== `Bearer ${NEW}`) return new Response('{}', { status: 401 });
		return new Response('{}', { status: url.endsWith('/hidden') ? 404 : 200, headers: { 'github-authentication-token-expiration': '2027-01-01 00:00:00 UTC' } });
	});
	const gh = createGitHub({ token: 'old', db, fetchImpl, apiUrl: 'https://x.test' });
	assert.deepEqual(await gh.probe(NEW, ['o/seen', 'o/hidden']), { expires: Date.UTC(2027, 0, 1), hidden: ['o/hidden'] });
	await assert.rejects(gh.probe('wrong', ['o/seen']), { status: 401 });
	assert.equal(gh.token, 'old', 'a test changes nothing');
	const full = createGitHub({ db, apiUrl: 'https://x.test', fetchImpl: /** @type {any} */ (async (/** @type {string} */ url) => new Response('{}', url.endsWith('rate_limit') ? {} : { status: 403, headers: { 'x-ratelimit-remaining': '0' } })) });
	await assert.rejects(full.probe(NEW, ['o/seen']), { status: 403 }, 'a used-up limit is not "cannot see it"');
	gh.setToken(NEW);
	await gh.get('x');
	assert.equal(used.at(-1), `Bearer ${NEW}`, 'the new one is used at once');
	db.close();
});
