// Reminders about a GitHub token that is about to stop working.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/lib/server/db.js';
import { createGitHub, tokenExpiry } from '../src/lib/server/github.js';
import { ownAlerts, tokenAlerts, watchTokens } from '../src/lib/server/own-alerts.js';

const DAY = 864e5, NOW = Date.UTC(2026, 11, 23, 12);
const head = (/** @type {string} */ v) => new Headers({ 'github-authentication-token-expiration': v });

test("GitHub's date of expiry is read in both forms", () => {
	assert.equal(tokenExpiry(head('2026-12-29 12:00:00 UTC')), Date.UTC(2026, 11, 29, 12));
	assert.equal(tokenExpiry(head('2026-12-29 12:00:00 +0100')), Date.UTC(2026, 11, 29, 11));
	assert.equal(tokenExpiry(head('soon')), null);
	assert.equal(tokenExpiry(new Headers()), null, 'a token without an end');
});

test('a reminder from 14 days before, in plain words', () => {
	const at = (/** @type {number} */ d) => tokenAlerts([{ which: 'read', expires: NOW + d * DAY }], NOW)[0];
	assert.equal(at(15), undefined);
	assert.equal(at(6)?.title, 'Token GitHuba wygaśnie za 6 dni');
	assert.equal(at(0.5)?.title, 'Token GitHuba wygaśnie za 1 dzień');
	assert.equal(at(6)?.level, 'warn');
	assert.equal(at(-1)?.title, 'Token GitHuba wygasł');
	assert.equal(at(-1)?.level, 'bad');
	assert.deepEqual(tokenAlerts([{ which: 'write', expires: null }], NOW), []);
});

test('each reminder is sent once per step, again for a new token; both tokens are watched', async () => {
	const db = openDb(':memory:');
	let ends = '2026-12-29 12:00:00 UTC', now = NOW;
	const fetchImpl = /** @type {any} */ (async (/** @type {string} */ _, /** @type {any} */ o) => new Response('{}', { headers: head(o.headers.Authorization === 'Bearer w' ? '2027-12-01 12:00:00 UTC' : ends) }));
	const gh = createGitHub({ token: 'r', db, fetchImpl });
	/** @type {any[]} */
	const sent = [];
	const w = watchTokens({ db, gh, writeToken: () => 'w', collector: { subscribe() {} }, notify: (e) => sent.push(...e), now: () => now });
	await gh.get('x');
	await w.look();
	await w.look();
	assert.equal(sent.length, 1);
	assert.match(sent[0].title, /za 6 dni/);
	assert.equal(w.list()[1].expires, Date.UTC(2027, 11, 1, 12));
	now += 4 * DAY;
	await w.look();
	assert.equal(sent.length, 2, 'once more when it is close');
	ends = '2027-06-01 12:00:00 UTC';
	await gh.get('x');
	await w.look();
	assert.equal(sent.length, 2);
	assert.deepEqual(w.alerts(), []);
	assert.equal(ownAlerts({ tokens: w, backups: { error: () => 'pełny dysk' } })[0].title, 'Nie udała się dzienna kopia panelu');
	db.close();
});
