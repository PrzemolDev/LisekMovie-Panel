// The panel must not say "passed" or "ready" without results that prove it (audit of 1.3.0, points 01, 04, 05).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/server/analyze.js';
import { DEFAULT_SETTINGS } from '../src/lib/server/defaults.js';

const NOW = Date.parse('2026-12-27T12:00:00Z');
const ago = (/** @type {number} */ min) => new Date(NOW - min * 60000).toISOString();
let id = 0;
const run = (/** @type {any} */ o = {}) => ({ id: ++id, name: 'CI', path: '.github/workflows/ci.yml', event: 'push', status: 'completed', conclusion: 'success', branch: 'main', sha: 'aaaaaaa', title: 'x', created: ago(60), ...o });

/** A repository with a version ready to go out: only the tests decide. @param {Record<string, any[]>} by @param {any} [o] */
function repo(by, { age = 60, starts = {}, ...o } = {}) {
	const counted = new Set(A.countedWorkflows(by).map(([n]) => n));
	return {
		full_name: 'o/r', label: 'Desktop', kind: 'desktop', ahead: 2, next: { version: '1.1.0' }, lastTag: 'v1.0.0', tags: ['v1.0.0'], notes: ['v1.1.0.md'], releases: [{ tag: 'v1.0.0' }],
		versions: { code: '1.1.0', release: 'v1.0.0', tag: 'v1.0.0' }, versionIssues: [], info: { branch: 'main', pushed: ago(1) }, errors: [],
		commits: [{ sha: 'aaaaaaa', full: 'a'.repeat(40), date: ago(age) }], runs: Object.values(by).flat(),
		workflows: Object.entries(by).map(([name, r]) => ({ name, latest: r[0], result: A.newestResult(r), counted: counted.has(name), starts: /** @type {any} */ (starts)[name] === undefined ? 'all' : /** @type {any} */ (starts)[name] })),
		ci: A.ciVerdict(by), ...o
	};
}
const tests = (/** @type {any} */ r) => A.releaseReadiness(r, NOW).checks.find((c) => c.label === 'Testy');

test('ready: every test of the newest change passed', () => {
	const r = A.releaseReadiness(repo({ CI: [run()] }), NOW);
	assert.equal(r.ready, true);
	assert.match(r.text, /testy zielone/);
});

test('results of older code never open the way, however old the change is', () => {
	const by = () => ({ CI: [run({ sha: 'bbbbbbb' })] });
	assert.equal(A.releaseReadiness(repo(by(), { age: 1 }), NOW).level, 'run', 'just pushed: wait');
	const late = A.releaseReadiness(repo(by(), { age: 16 }), NOW);
	assert.equal(late.ready, false);
	assert.match(tests(repo(by(), { age: 16 }))?.text ?? '', /Brakuje: CI/);
});

test('one of two tests is missing: it is named', () => {
	const by = { CI: [run()], Windows: [run({ name: 'Windows', sha: 'bbbbbbb' })] };
	const r = repo(by, { age: 60 });
	assert.equal(A.releaseReadiness(r, NOW).ready, false);
	assert.match(tests(r)?.text ?? '', /1 z 2.*Windows/);
});

test('a workflow that by its own file runs only for some files is not required for the others', () => {
	const by = { CI: [run()], 'Build libmpv': [run({ name: 'Build libmpv', sha: 'bbbbbbb' })] };
	assert.equal(A.releaseReadiness(repo(by, { starts: { 'Build libmpv': 'some' } }), NOW).ready, true);
	assert.equal(A.releaseReadiness(repo(by, { starts: { 'Build libmpv': null } }), NOW).ready, false, 'its file could not be read');
	// The only tests skip documentation: accepted when they had time to start, and said plainly.
	const docs = repo({ CI: [run({ sha: 'bbbbbbb' })] }, { starts: { CI: 'some' }, age: 60 });
	assert.equal(A.releaseReadiness(docs, NOW).ready, true);
	assert.match(tests(docs)?.text ?? '', /nie uruchamia/);
	assert.equal(A.releaseReadiness(repo({ CI: [run({ event: 'schedule', sha: 'bbbbbbb' })] }, { starts: { CI: 'never' } }), NOW).ready, false, 'weekly tests saw older code');
	assert.equal(A.releaseReadiness({ ...docs, commits: [{ ...docs.commits[0], date: ago(1) }] }, NOW).ready, false);
});

test('no tests, unread tests, unread notes and unread versions are not a yes', () => {
	const none = A.releaseReadiness(repo({}), NOW);
	assert.equal(none.ready, false);
	const unread = repo({}, { runsUnread: true, ci: A.ciVerdict({}, {}, true) });
	assert.equal(A.releaseReadiness(unread, NOW).ready, false);
	assert.match(tests(unread)?.text ?? '', /Nie udało się odczytać/);
	assert.doesNotMatch(unread.ci.title, /Brak testów|OK/);
	const notes = A.releaseReadiness(repo({ CI: [run()] }, { notes: null }), NOW);
	assert.equal(notes.ready, false);
	assert.equal(notes.level, 'warn');
	assert.match(notes.title, /Nie wiadomo/);
	const noFolder = A.releaseReadiness(repo({ CI: [run()] }, { notes: false }), NOW);
	assert.equal(noFolder.ready, true, 'a repository that does not keep notes this way');
	assert.doesNotMatch(noFolder.text, /opis zmian jest/);
	assert.equal(A.releaseReadiness(repo({ CI: [run()] }, { errors: ['wydania: GitHub nie odpowiada'] }), NOW).ready, false);
	assert.equal(A.releaseReadiness(repo({ CI: [run()] }, { commits: [] }), NOW).ready, false, 'nothing known to put the tag on');
});

test('tests started by hand count, also instead of a cancelled automatic run (iOS, 2026-12-24)', () => {
	const by = { CI: [run({ event: 'workflow_dispatch', created: ago(10) }), run({ conclusion: 'cancelled', created: ago(30) })] };
	assert.deepEqual(A.countedWorkflows(by).map(([n]) => n), ['CI']);
	assert.equal(A.ciVerdict(by).level, 'ok');
	assert.equal(A.releaseReadiness(repo(by), NOW).ready, true);
	by.CI.unshift(run({ event: 'workflow_dispatch', conclusion: 'failure', created: ago(5) }));
	assert.equal(A.ciVerdict(by).level, 'bad');
	assert.equal(A.ciVerdict({ Tests: [run({ name: 'Tests', path: '.github/workflows/tests.yml', event: 'workflow_dispatch' })] }).level, 'ok', 'tests that only ever run by hand');
});

test('jobs that are not tests neither count nor push the tests out', () => {
	const by = {
		CI: [run({ created: ago(5 * 1440) })],
		'github_actions in / - Update #1': [run({ name: 'github_actions in / - Update #1', path: 'dynamic/dependabot/dependabot-updates', event: 'dynamic', created: ago(10) })],
		Release: [run({ name: 'Release', path: '.github/workflows/release.yml', event: 'workflow_dispatch', conclusion: 'failure', created: ago(5) })]
	};
	assert.deepEqual(A.countedWorkflows(by).map(([n]) => n), ['CI']);
	// A weekly scan of the same code does not make the tests old.
	assert.equal(A.countedWorkflows({ CI: by.CI, CodeQL: [run({ name: 'CodeQL', event: 'schedule', created: ago(10) })] }).length, 2);
});

test('a skipped run is not a passed one', () => {
	assert.notEqual(A.ciVerdict({ CI: [run({ conclusion: 'skipped' })] }).level, 'ok');
	assert.equal(A.ciVerdict({ CI: [run({ conclusion: 'skipped' }), run({ conclusion: 'failure', created: ago(90) })] }).level, 'bad', 'the last real result still stands');
	assert.equal(A.releaseReadiness(repo({ CI: [run({ conclusion: 'skipped' }), run({ sha: 'bbbbbbb', created: ago(90) })] }), NOW).ready, false);
});

test('Overview: says how many repositories were really checked', () => {
	const base = { kind: 'desktop', versionIssues: [], releases: [{ tag: 'v1' }], tags: ['v1'], ahead: 0, next: {}, info: { pushed: ago(1) } };
	const of = (/** @type {string} */ label, /** @type {any} */ by) => ({ ...base, label, full_name: 'o/' + label, ci: A.ciVerdict(by) });
	const say = (/** @type {any[]} */ repos) => A.summary(A.attention(repos, DEFAULT_SETTINGS, NOW), A.testCount(repos));
	const ok = of('Desktop', { CI: [run()] }), going = of('Android', { CI: [run({ status: 'in_progress', conclusion: null })] }), none = of('iOS', {});
	assert.match(say([ok]).text, /Wszystkie testy przeszły/);
	assert.equal(say([ok]).level, 'ok');
	const mixed = say([ok, going, none]);
	assert.doesNotMatch(mixed.text, /Wszystkie testy przeszły/);
	assert.match(mixed.text, /Testy przeszły: 1\. Testy trwają: 1\. Bez wyników testów: iOS\./);
	assert.notEqual(mixed.level, 'ok');
	assert.doesNotMatch(say([none]).text, /Wszystkie testy przeszły/);
	assert.doesNotMatch(say([]).text, /Wszystkie testy przeszły/);
});

test('which files a workflow runs for is read from its own file', () => {
	assert.equal(A.startsOn('on:\n  push:\n    branches: [main]\n    paths:\n      - a.json\n  workflow_dispatch:\n'), 'some');
	assert.equal(A.startsOn("on:\n  push:\n    branches: [main]\n    paths-ignore: ['docs/**']\njobs:\n"), 'some');
	assert.equal(A.startsOn('on:\n  push:\n    branches: [main]\n  pull_request:\n    paths: [a]\njobs:\n  a:\n    steps:\n      - with:\n          paths: x\n'), 'all');
	assert.equal(A.startsOn('on: [push]\n'), 'all');
	assert.equal(A.startsOn('on:\n  schedule:\n    - cron: "1 1 * * 1"\n'), 'never', 'never starts after a change');
});

test('a release step by step: the tag is not yet a build, a build is not yet a release', () => {
	const at = NOW - 60000;
	const base = { url: 'https://github.com/o/r', info: { url: 'https://github.com/o/r', branch: 'main' }, tags: ['v1.1.0', 'v1.0.0'], releases: [{ tag: 'v1.0.0', assets: [{ name: 'App-1.0.0.apk', size: 5 }, { name: 'SHA256SUMS', size: 5 }] }], runs: [], workflows: [], builds: true };
	const p = (/** @type {any} */ o, /** @type {number} */ now = NOW, /** @type {any} */ started = { tag: 'v1.1.0', at }) => A.releaseProgress({ ...base, ...o }, started, now);
	const steps = (/** @type {any} */ x) => x.steps.map((/** @type {any} */ s) => s.level).join(' ');
	assert.equal(steps(p({})), 'ok run wait wait wait');
	assert.doesNotMatch(p({})?.text ?? '', /buduje/i);
	const lost = p({}, NOW + 20 * 60000);
	assert.equal(steps(lost), 'ok warn wait wait wait');
	assert.equal(lost?.url, 'https://github.com/o/r/actions');
	const build = run({ name: 'Release', branch: 'v1.1.0', status: 'in_progress', conclusion: null, url: 'u' });
	assert.equal(steps(p({ runs: [build] })), 'ok ok run wait wait');
	assert.equal(steps(p({ runs: [{ ...build, status: 'completed', conclusion: 'failure' }] })), 'ok ok bad wait wait');
	assert.equal(steps(p({ runs: [{ ...build, status: 'completed', conclusion: 'success' }] })), 'ok ok ok warn wait');
	const rel = (/** @type {any[]} */ assets, /** @type {any} */ o = {}) => ({ runs: [{ ...build, status: 'completed', conclusion: 'success' }], releases: [{ tag: 'v1.1.0', date: ago(1), assets, ...o }, ...base.releases] });
	assert.equal(steps(p(rel([{ name: 'App-1.1.0.apk', size: 5 }, { name: 'SHA256SUMS', size: 5 }]))), 'ok ok ok ok ok');
	const less = p(rel([{ name: 'App-1.1.0.apk', size: 5 }]));
	assert.equal(steps(less), 'ok ok ok ok warn');
	assert.match(less?.text ?? '', /SHA256SUMS/);
	assert.equal(steps(p(rel([{ name: 'App-1.1.0.apk', size: 0 }, { name: 'SHA256SUMS', size: 5 }]))), 'ok ok ok ok warn');
	assert.equal(steps(p(rel([], { draft: true }))), 'ok ok ok warn wait');
	assert.match(p({ builds: false })?.text ?? '', /samo nie buduje/);
	assert.equal(A.releaseProgress({ ...base, tags: ['v1.0.0'] }, null, NOW), null, 'nothing is being released');
	assert.equal(steps(A.releaseProgress(base, null, NOW)), 'ok warn wait wait wait', 'a tag made elsewhere, without a build');
});
