import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/lib/server/analyze.js';
import { DEFAULT_SETTINGS } from '../src/lib/server/defaults.js';

const run = (o) => ({ id: Math.random(), name: 'CI', event: 'push', status: 'completed', conclusion: 'success', branch: 'main', title: 'x', created: '2026-12-18T10:00:00Z', ...o });

test('state: real failure vs cancel vs running', () => {
	assert.equal(A.state({ status: 'completed', conclusion: 'failure' }), 'bad');
	assert.equal(A.state({ status: 'completed', conclusion: 'cancelled' }), 'cancelled');
	assert.equal(A.state({ status: 'in_progress' }), 'run');
	assert.equal(A.state({ status: 'queued' }), 'queued');
	assert.equal(A.state({ status: 'completed', conclusion: 'skipped' }), 'skipped');
});

test('cancelCause: newer push replaced the run', () => {
	const old = run({ id: 1, conclusion: 'cancelled', created: '2026-12-18T10:00:00Z' });
	const neu = run({ id: 2, created: '2026-12-18T10:05:00Z' });
	assert.equal(A.cancelCause(old, [neu, old], null).cause, 'superseded');
});

test('cancelCause: macOS ARM job never got a machine is GitHub, not a bug', () => {
	const r = run({ conclusion: 'cancelled' });
	const jobs = [
		{ name: 'build (linux-x86_64)', status: 'completed', conclusion: 'success', stepsDone: true, runner: 'r1', queuedMinutes: 0 },
		{ name: 'build (macos-aarch64)', status: 'completed', conclusion: 'cancelled', stepsDone: false, runner: null, queuedMinutes: 30 }
	];
	const c = A.cancelCause(r, [r], jobs);
	assert.equal(c.cause, 'github');
	assert.match(c.text, /macOS ARM/);
	assert.match(c.text, /NIE jest błąd/);
});

test('cancelCause: job stopped mid-way counts as manual', () => {
	const r = run({ conclusion: 'cancelled' });
	const jobs = [{ name: 'test', status: 'completed', conclusion: 'cancelled', stepsDone: true, runner: 'r', queuedMinutes: 0 }];
	assert.equal(A.cancelCause(r, [r], jobs).cause, 'manual');
});

test('explainFailure maps steps to plain words', () => {
	assert.equal(A.explainFailure('fmt, clippy, tests', 'Run cargo clippy --workspace').fix, 'code');
	assert.match(A.explainFailure('fmt, clippy, tests', 'Run cargo clippy').text, /Clippy/);
	assert.equal(A.explainFailure('build', 'Download libmpv').fix, 'retry');
});

test('compareVersions and parseVersion', () => {
	assert.equal(A.compareVersions('0.4.5', 'v0.4.4'), 1);
	assert.equal(A.compareVersions('v1.0.0-beta', '1.0.0'), -1);
	assert.equal(A.compareVersions('1.0.0-beta.2', '1.0.0-beta.10'), -1);
	assert.equal(A.compareVersions('0.4.4', 'v0.4.4'), 0);
	assert.equal(A.parseVersion('deps-libmpv-unix-2026-12-08'), null);
});

test('extractVersion reads each project type', () => {
	assert.equal(A.extractVersion('[workspace.package]\nversion = "0.4.4"\nedition="2021"', 'Cargo.toml').version, '0.4.4');
	const g = A.extractVersion('versionCode = 8\n versionName = "0.4.2"', 'app/build.gradle.kts');
	assert.deepEqual([g.version, g.build], ['0.4.2', '8']);
	const i = A.extractVersion('  MARKETING_VERSION: "0.1.2"\n  CURRENT_PROJECT_VERSION: "3"', 'project.yml');
	assert.deepEqual([i.version, i.build], ['0.1.2', '3']);
	assert.equal(A.extractVersion('{"version":"1.0.0-beta"}', 'package.json').version, '1.0.0-beta');
});

test('readmeVersion ignores history, reads explicit statements', () => {
	assert.equal(A.readmeVersion('Works from version 0.2.0 on, each with a checksum.'), null);
	assert.equal(A.readmeVersion('**Current version:** 0.4.4'), '0.4.4');
	assert.equal(A.readmeVersion('![v](https://img.shields.io/badge/version-1.0.0--beta-blue)'), '1.0.0-beta');
});

test('suggestNext follows semver in plain words', () => {
	assert.equal(A.suggestNext('v0.4.4', '0.4.4', ['Fix crash']).version, '0.4.5');
	assert.equal(A.suggestNext('v0.4.4', '0.4.4', ['Add music genres']).version, '0.5.0');
	assert.equal(A.suggestNext('v0.4.4', '0.5.0', []).version, '0.5.0');
	assert.equal(A.suggestNext('v1.2.3', '1.2.3', ['feat!: new API\n\nBREAKING']).version, '2.0.0');
});

test('versionIssues explains mismatches', () => {
	assert.equal(A.versionIssues({ code: '0.4.4', tag: 'v0.4.4', release: 'v0.4.4' }).length, 0);
	assert.equal(A.versionIssues({ code: '0.4.5', tag: 'v0.4.4', release: 'v0.4.4' })[0].level, 'info');
	assert.equal(A.versionIssues({ code: '0.4.3', tag: 'v0.4.4', release: 'v0.4.4' })[0].level, 'warn');
	assert.ok(A.versionIssues({ code: '0.4.4', readme: '0.3.0', tag: 'v0.4.4', release: 'v0.4.4' }).some((i) => /README/.test(i.text)));
	assert.ok(A.versionIssues({ code: '0.4.5', tag: 'v0.4.5', release: 'v0.4.4' }).some((i) => /buduje/.test(i.text)));
});

test('ciVerdict: one-off workflows do not turn the app red', () => {
	const wf = {
		CI: [run({ created: '2026-12-18T10:00:00Z' })],
		'Build libmpv': [run({ name: 'Build libmpv', event: 'workflow_dispatch', conclusion: 'failure', created: '2026-12-11T10:00:00Z' })]
	};
	assert.equal(A.ciVerdict(wf).level, 'ok');
});

test('ciVerdict: real failure is bad, GitHub cancel is only a warning', () => {
	assert.equal(A.ciVerdict({ CI: [run({ conclusion: 'failure' })] }).level, 'bad');
	const v = A.ciVerdict({ CI: [run({ conclusion: 'cancelled' })] }, { CI: { cancel: { cause: 'github', text: 'GitHub nie przydzielił maszyny' } } });
	assert.equal(v.level, 'warn');
	assert.match(v.title, /nie błąd/);
});

test('attention + summary', () => {
	const base = { label: 'Desktop', full_name: 'o/d', kind: 'desktop', versionIssues: [], releases: [{ tag: 'v1.0.0', draft: false }], tags: ['v1.0.0'], ahead: 0, next: { version: '1.0.1' }, info: { pushed: new Date().toISOString() } };
	const ok = A.attention([{ ...base, ci: { level: 'ok' } }], DEFAULT_SETTINGS);
	assert.equal(A.summary(ok).title, 'Stan projektu: wszystko działa');
	const bad = A.attention([{ ...base, ci: { level: 'bad', title: 'Coś się zepsuło', text: 't', next: 'n' } }], DEFAULT_SETTINGS);
	assert.equal(A.summary(bad).level, 'bad');
	assert.match(A.summary(bad).title, /1 rzecz wymaga uwagi/);
	const errs = A.attention([1, 2, 3].map((i) => ({ label: 'P' + i, full_name: 'o/p' + i, error: 'Nie znaleziono' })), DEFAULT_SETTINGS);
	assert.equal(errs.length, 1, 'same error on many repos is one item');
});

test('plural', () => {
	assert.equal(A.plural(1, 'zmiana', 'zmiany', 'zmian'), 'zmiana');
	assert.equal(A.plural(3, 'zmiana', 'zmiany', 'zmian'), 'zmiany');
	assert.equal(A.plural(12, 'zmiana', 'zmiany', 'zmian'), 'zmian');
	assert.equal(A.plural(22, 'zmiana', 'zmiany', 'zmian'), 'zmiany');
});

test('platformOf names the machine in plain words', () => {
	assert.equal(A.platformOf({ name: 'player tests (bundled libmpv, macos-aarch64)' }), 'macOS ARM');
	assert.equal(A.platformOf({ name: 'player tests (bundled libmpv, macos-x86_64)' }), 'macOS Intel');
	assert.equal(A.platformOf({ name: 'build', labels: ['macos-15'] }), 'macOS ARM');
	assert.equal(A.platformOf({ name: 'build', labels: ['windows-latest'] }), 'Windows');
	assert.equal(A.platformOf({ name: 'x', labels: ['ubuntu-24.04-arm'] }), 'Linux ARM');
	assert.equal(A.platformOf({ name: 'fmt, clippy, tests', labels: ['ubuntu-latest'] }), 'Linux');
	assert.equal(A.platformOf({ name: 'package ${{ matrix.target }}' }), 'GitHub');
});

test('jobDetail explains the failed step and spots a job that never started', () => {
	const bad = A.jobDetail({ id: 1, name: 'fmt, clippy, tests', status: 'completed', conclusion: 'failure', labels: ['ubuntu-latest'], created_at: '2026-12-18T10:00:00Z', started_at: '2026-12-18T10:00:30Z',
		steps: [{ number: 1, name: 'Set up job', status: 'completed', conclusion: 'success' }, { number: 2, name: 'Run cargo clippy', status: 'completed', conclusion: 'failure' }] });
	assert.equal(bad.state, 'bad');
	assert.equal(bad.failedStep, 'Run cargo clippy');
	assert.match(bad.explain.text, /Clippy/);
	assert.equal(bad.neverStarted, false);
	const stuck = A.jobDetail({ id: 2, name: 'macos-aarch64', status: 'completed', conclusion: 'cancelled', steps: [] });
	assert.equal(stuck.neverStarted, true);
	assert.equal(stuck.platform, 'macOS ARM');
});

test('runVerdict: failure says what broke, cancel is not an error', () => {
	const jobs = [A.jobDetail({ id: 1, name: 'tests', status: 'completed', conclusion: 'failure', steps: [{ number: 1, name: 'Run tests', status: 'completed', conclusion: 'failure' }] })];
	const v = A.runVerdict('bad', jobs, null);
	assert.equal(v.level, 'bad');
	assert.match(v.title, /tests/);
	const c = A.runVerdict('cancelled', [], { cause: 'github', text: 'brak maszyny' });
	assert.equal(c.level, 'warn');
	assert.match(c.title, /to nie błąd/);
	assert.match(c.next ?? '', /ponownie/);
	assert.equal(A.runVerdict('ok', jobs, null).level, 'ok');
});

test('dispatchInputs reads workflow_dispatch inputs', async () => {
	const { dispatchInputs, actionsFor } = await import('../src/lib/server/actions.js');
	assert.equal(dispatchInputs('on:\n  push:\n    branches: [main]\n'), null);
	assert.deepEqual(dispatchInputs('on:\n  workflow_dispatch:\n  push:\n'), []);
	assert.deepEqual(dispatchInputs('on: [push, workflow_dispatch]\n'), []);
	const y = `name: Release
on:
  workflow_dispatch:
    inputs:
      version:
        description: "Version to build" # e.g. 0.5.0
        required: true
        type: string
      channel:
        description: Channel
        type: choice
        default: beta
        options:
          - beta
          - stable
      dry_run:
        type: boolean
        default: 'true'
  push:
    tags: ['v*']
jobs:
  build:
    runs-on: ubuntu-latest
`;
	const r = dispatchInputs(y);
	assert.equal(r?.length, 3);
	assert.deepEqual(r?.[0], { name: 'version', description: 'Version to build', type: 'string', required: true, default: '', options: [] });
	assert.deepEqual(r?.[1].options, ['beta', 'stable']);
	assert.equal(r?.[1].default, 'beta');
	assert.equal(r?.[2].type, 'boolean');
	assert.equal(r?.[2].default, 'true');
	assert.deepEqual(actionsFor('run'), ['cancel']);
	assert.deepEqual(actionsFor('bad'), ['rerun-failed', 'rerun']);
});

test('test message: says so when there is nowhere to send it', async () => {
	const { createNotifier } = await import('../src/lib/server/notify.js');
	const { openDb, setSetting } = await import('../src/lib/server/db.js');
	const db = openDb(':memory:');
	let sent = 0;
	const n = createNotifier({ db, collector: {}, fetchImpl: /** @type {any} */ (async () => (sent++, { ok: true })), log: () => {} });
	assert.match((await n.test('anna')).none, /Nie ma dokąd/);
	setSetting(db, 'notify', { email: 'owner@example.com' });
	assert.match((await n.test('anna')).none, /SMTP_URL/);
	setSetting(db, 'notify', { discord: 'https://discord.com/api/webhooks/1/x' });
	assert.deepEqual(await n.test('anna'), {});
	assert.equal(sent, 1);
	db.close();
});

test('notifications: detect new failures, fixes and releases once', async () => {
	const { detect, isQuiet, isDiscordUrl } = await import('../src/lib/server/notify.js');
	const run = (/** @type {number} */ id, /** @type {string} */ conclusion) => ({ id, name: 'CI', status: 'completed', conclusion, title: 'Change', sha: 'abc1234', url: 'u', created: '2026-12-18T10:00:00Z' });
	const repo = (/** @type {any} */ latest, /** @type {string[]} */ tags) => [{ full_name: 'o/r', label: 'Desktop', workflows: [{ name: 'CI', counted: true, latest, detail: null }], releases: tags.map((t) => ({ tag: t, url: 'r', assets: [] })) }];
	const seen = { wf: {}, releases: {} };
	const s = { queueStuckMinutes: 15 };
	assert.deepEqual(detect(repo(run(1, 'success'), ['v1.0.0']), seen, s), [], 'first look only remembers');
	assert.deepEqual(detect(repo(run(1, 'success'), ['v1.0.0']), seen, s), []);
	const bad = detect(repo(run(2, 'failure'), ['v1.0.0']), seen, s);
	assert.equal(bad.length, 1);
	assert.equal(bad[0].kind, 'ci_failed');
	assert.deepEqual(detect(repo(run(2, 'failure'), ['v1.0.0']), seen, s), [], 'same failure is not repeated');
	const fixed = detect(repo(run(3, 'success'), ['v1.1.0', 'v1.0.0']), seen, s);
	assert.deepEqual(fixed.map((e) => e.kind).sort(), ['ci_fixed', 'release']);
	assert.equal(isQuiet({ on: true, from: 22, to: 8 }, 'Europe/Warsaw', new Date('2026-12-18T22:30:00Z')), true);
	assert.equal(isQuiet({ on: true, from: 22, to: 8 }, 'Europe/Warsaw', new Date('2026-12-18T12:00:00Z')), false);
	assert.equal(isQuiet({ on: false, from: 22, to: 8 }, 'Europe/Warsaw', new Date('2026-12-18T22:30:00Z')), false);
	assert.equal(isDiscordUrl('https://discord.com/api/webhooks/123/abc-DEF_1'), true);
	assert.equal(isDiscordUrl('https://evil.example/api/webhooks/123/abc'), false);
});

test('healthReport: serious alerts are bad, missing licence is a warning', async () => {
	const { healthReport } = await import('../src/lib/server/health.js');
	const base = { readme: true, license: true, security: true, dependabotConfig: true, percent: 80 };
	const ok = healthReport({ ...base, alerts: { critical: 0, high: 0, medium: 0, low: 0, total: 0 } }, { info: { description: 'x' }, workflows: [{}], pulls: [] });
	assert.equal(ok.level, 'ok');
	assert.equal(ok.score, 100);
	const bad = healthReport({ ...base, license: false, alerts: { critical: 1, high: 2, medium: 0, low: 0, total: 3 } }, { info: { description: 'x' }, workflows: [{}], pulls: [{ author: 'dependabot[bot]', created: new Date().toISOString() }] });
	assert.equal(bad.level, 'bad');
	assert.equal(bad.depPrs, 1);
	assert.ok(bad.items.some((i) => /Brak licencji/.test(i.title)));
	const perm = healthReport({ ...base, alerts: { unknown: 'permission' } }, { info: { description: 'x' }, workflows: [{}], pulls: [] });
	assert.match(perm.items[0].text, /Dependabot alerts: Read-only/);
});

test('compatMatrix: version, API level and features against the live server', () => {
	const app = (/** @type {string} */ label, /** @type {any} */ compat) => ({ full_name: 'o/' + label, label, kind: label.toLowerCase(), compat, versions: { release: 'v1.0.0' } });
	const repos = [
		{ full_name: 'o/s', label: 'Serwer', kind: 'server', release: { tag: 'v1.1.0' } },
		app('Desktop', { server: { min_version: '1.0.0-beta', api_levels: [0, 1] }, features: { bug_reports: { required: false, what: 'x' }, device_code: { required: false } } }),
		app('iOS', { server: { min_version: '1.2.0', api_levels: [1] }, features: {} })
	];
	const m = A.compatMatrix(repos, { configured: true, ok: true, version: '1.1.0', apiVersion: 1, features: ['device_code'] });
	assert.equal(m.verdict.level, 'bad');
	assert.equal(m.apps.find((a) => a.label === 'Desktop')?.level, 'ok');
	assert.match(m.apps.find((a) => a.label === 'iOS')?.notes[0].text ?? '', /1\.2\.0/);
	assert.equal(m.features.find((f) => f.name === 'bug_reports')?.server, false);
	assert.equal(m.features.find((f) => f.name === 'device_code')?.apps.Desktop, 'uses');
	assert.equal(A.compatMatrix(repos, { configured: false, ok: false, version: null, apiVersion: null, features: [] }).verdict.level, 'info');
});

test('ciStats: pass rate, average time, failure causes, machine time', () => {
	const now = Date.parse('2026-12-18T12:00:00Z');
	const run = (/** @type {number} */ id, /** @type {string} */ conclusion, /** @type {any} */ extra = {}) => ({
		id, repo: 'o/a', label: 'A', name: 'CI', status: 'completed', conclusion, title: 't',
		created: '2026-12-17T10:00:00Z', started: '2026-12-17T10:00:00Z', updated: '2026-12-17T10:10:00Z', ...extra
	});
	const s = A.ciStats([
		run(1, 'success'),
		run(2, 'success', { updated: '2026-12-17T10:20:00Z' }),
		run(3, 'failure', { fails: [{ job: 'linux', step: 'Run cargo clippy' }] }),
		run(4, 'failure', { created: '2026-12-17T11:00:00Z', fails: [{ job: 'mac', step: 'Run cargo clippy' }] }),
		run(5, 'cancelled'),
		run(6, 'failure', { created: '2026-11-01T10:00:00Z' })
	], 14, now);
	assert.equal(s.workflows.length, 1);
	const w = s.workflows[0];
	assert.equal(w.rate, 50);
	assert.equal(w.avgMinutes, 15);
	assert.equal(w.cancelled, 1);
	assert.equal(w.lastBad.id, 4);
	assert.equal(s.causes[0].what, 'Run cargo clippy');
	assert.equal(s.causes[0].count, 2);
	assert.equal(s.causes[0].fix, 'code');
	assert.equal(s.machine[0].minutes, 60);
	assert.equal(s.failedWithoutDetail, 0);
});

test('releaseReadiness: ready only with green tests on the newest commit, bumped version and notes', () => {
	const base = {
		versions: { code: '0.4.5', release: 'v0.4.4', tag: 'v0.4.4' }, lastTag: 'v0.4.4', tags: ['v0.4.4'], ahead: 3, next: { version: '0.4.5' },
		ci: { level: 'ok' }, commits: [{ sha: 'abc1234', full: 'abc1234ffff', date: new Date().toISOString() }],
		workflows: [{ name: 'CI', counted: true, latest: { sha: 'abc1234' } }, { name: 'Release', counted: false, latest: { sha: 'old' } }],
		runs: [], notes: ['v0.4.4.md', 'v0.4.5.md'], versionIssues: []
	};
	let r = A.releaseReadiness(base);
	assert.equal(r.ready, true);
	assert.equal(r.tag, 'v0.4.5');
	assert.equal(r.sha, 'abc1234ffff');
	r = A.releaseReadiness({ ...base, notes: ['v0.4.4.md'] });
	assert.equal(r.ready, false);
	assert.equal(r.level, 'bad');
	r = A.releaseReadiness({ ...base, versions: { ...base.versions, code: '0.4.4' } });
	assert.equal(r.ready, false);
	r = A.releaseReadiness({ ...base, workflows: [{ name: 'CI', counted: true, latest: { sha: 'older00' } }] });
	assert.equal(r.level, 'run');
	r = A.releaseReadiness({ ...base, ahead: 0 });
	assert.equal(r.ready, false);
	r = A.releaseReadiness({ ...base, ci: { level: 'bad' } });
	assert.equal(r.level, 'bad');
});

const job = (/** @type {any} */ o) => ({ name: 'linux', status: 'completed', conclusion: 'success', stepsDone: true, runner: 'r', failedSteps: [], ...o });
const noRunner = job({ name: 'player tests (macos-aarch64)', conclusion: 'cancelled', stepsDone: false, runner: null });

test('noMachineJobs: a red run counts as "no machine" only when that is its only problem', () => {
	const red = run({ conclusion: 'failure' });
	assert.deepEqual(A.noMachineJobs(red, [job({}), noRunner, job({ conclusion: 'skipped', stepsDone: false, runner: null })]), ['player tests (macos-aarch64)']);
	assert.equal(A.noMachineJobs(red, [noRunner, job({ conclusion: 'failure' })]), null, 'something really failed');
	assert.equal(A.noMachineJobs(red, [noRunner, job({ conclusion: 'cancelled' })]), null, 'a job was stopped half-way');
	assert.equal(A.noMachineJobs(red, [job({})]), null);
	assert.equal(A.noMachineJobs(red, []), null, 'e.g. a broken workflow file');
	assert.equal(A.noMachineJobs(run({}), [noRunner]), null, 'the run passed');
});

test('a run without a machine: same words in the verdict, the alert and the release check', () => {
	const x = A.settleNoMachine(run({ conclusion: 'failure' }), ['player tests (macos-aarch64)']);
	assert.equal(A.state(x), 'cancelled');
	const cancel = A.cancelCause(x, [run({ created: '2026-12-18T10:05:00Z' }), x], null);
	assert.equal(cancel.cause, 'github', 'also when a newer run came soon after');
	const ci = A.ciVerdict({ CI: [x] }, { CI: { cancel } });
	assert.equal(ci.level, 'warn');
	assert.match(ci.title, /nie miał maszyny/);
	assert.match(ci.next, /Uruchom ponownie nieudane/);
	assert.doesNotMatch(A.runVerdict('cancelled', [], cancel).next ?? '', /Claude|wydawać/);
	const checks = A.releaseReadiness({ versions: { code: '1.1.0', release: 'v1.0.0' }, ahead: 1, lastTag: 'v1.0.0', tags: [], commits: [], runs: [x], workflows: [{ name: 'CI', counted: true, latest: x }], ci }).checks;
	assert.equal(checks.find((c) => c.label === 'Testy')?.level, 'run');
});

test('notifications: no machine is not a failure, and a fix after it is still announced', async () => {
	const { detect } = await import('../src/lib/server/notify.js');
	const look = (/** @type {any} */ latest, /** @type {any} */ cancel = null) => [{ full_name: 'o/r', label: 'Desktop', workflows: [{ name: 'CI', counted: true, latest, detail: { cancel } }], releases: [] }];
	const seen = { wf: {}, releases: {} };
	const s = { queueStuckMinutes: 15 };
	detect(look(run({ id: 1 })), seen, s);
	assert.deepEqual(detect(look(run({ id: 2, conclusion: 'failure' })), seen, s).map((e) => e.kind), ['ci_failed']);
	const x = A.settleNoMachine(run({ id: 3, conclusion: 'failure' }), ['mac']);
	assert.deepEqual(detect(look(x, A.cancelCause(x, [x], null)), seen, s).map((e) => e.kind), ['ci_cancelled_github']);
	assert.deepEqual(detect(look(run({ id: 4 })), seen, s).map((e) => e.kind), ['ci_fixed']);
});

test('repo problem: a bad token, GitHub down and a wrong name get different advice', () => {
	assert.equal(A.repoProblem('Token GitHuba jest nieprawidłowy albo wygasł').title, 'Token GitHuba nie działa');
	assert.equal(A.repoProblem('GitHub odpowiedział błędem 502').title, 'GitHub nie odpowiada');
	assert.equal(A.repoProblem('Brak połączenia z GitHubem').title, 'GitHub nie odpowiada');
	assert.equal(A.repoProblem('Nie znaleziono (repo nie istnieje)').title, 'Panel nie widzi tego repozytorium');
});
