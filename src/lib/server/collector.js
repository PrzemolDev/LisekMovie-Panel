// Background loop: asks GitHub about every repo, analyses the answers and keeps one
// "snapshot" in memory. Pages read the snapshot; the browser gets updates over SSE.
import { getSetting, setSetting } from './db.js';
import { DEFAULT_SETTINGS, KINDS } from './defaults.js';
import * as A from './analyze.js';
import { healthReport, loadHealth } from './health.js';
import { lastDays } from './days.js';

const VERSION_CANDIDATES = ['Cargo.toml', 'app/build.gradle.kts', 'build.gradle.kts', 'project.yml', 'package.json', 'web/package.json', 'pyproject.toml', 'VERSION'];
const SLOW_MS = 10 * 60 * 1000;
/** Test runs of so many days are kept for the statistics (the CI page can show 30). */
const HISTORY_DAYS = 30;
const HISTORY_MS = 6 * 3600 * 1000;
/** At most 10 pages of 100: GitHub gives no more for one question. */
const HISTORY_PAGES = 10;
/** Leave this many questions of GitHub's hourly limit for everything else. */
const SPARE = 300;

/** @param {any} r */
export const mapRun = (r) => ({
	id: r.id,
	name: r.name,
	workflowId: r.workflow_id,
	path: r.path,
	event: r.event,
	status: r.status,
	conclusion: r.conclusion,
	branch: r.head_branch,
	sha: String(r.head_sha || '').slice(0, 7),
	title: String(r.display_title || '').split('\n')[0],
	created: r.created_at,
	started: r.run_started_at || r.created_at,
	updated: r.updated_at,
	url: r.html_url,
	attempt: r.run_attempt,
	actor: r.triggering_actor?.login || r.actor?.login || ''
});

/** @param {any} j */
export const mapJob = (j) => {
	const steps = j.steps || [];
	return {
		id: j.id,
		name: j.name,
		status: j.status,
		conclusion: j.conclusion,
		created: j.created_at,
		started: j.started_at,
		completed: j.completed_at,
		url: j.html_url,
		runner: j.runner_name || null,
		labels: j.labels || [],
		stepsDone: steps.some((/** @type {any} */ s) => s.status === 'completed' && s.conclusion !== 'skipped'),
		failedSteps: steps.filter((/** @type {any} */ s) => ['failure', 'timed_out'].includes(s.conclusion)).map((/** @type {any} */ s) => s.name),
		current: steps.find((/** @type {any} */ s) => s.status === 'in_progress')?.name || null,
		queuedMinutes: j.created_at ? A.minutesBetween(j.created_at, j.started_at || new Date().toISOString()) : 0
	};
};

/** @param {any} r */
const mapRelease = (r) => ({
	tag: r.tag_name,
	helper: !A.parseVersion(r.tag_name),
	name: r.name || r.tag_name,
	date: r.published_at || r.created_at,
	draft: r.draft,
	pre: r.prerelease,
	url: r.html_url,
	body: String(r.body || '').slice(0, 20000),
	assets: (r.assets || []).map((/** @type {any} */ a) => ({ name: a.name, size: a.size, downloads: a.download_count, url: a.browser_download_url, state: a.state ?? null, digest: a.digest || null, updated: a.updated_at }))
});

/** @param {any} c */
const mapCommit = (c) => {
	const msg = String(c.commit?.message || '');
	const who = c.author?.login || c.commit?.author?.name || '';
	return {
		sha: String(c.sha).slice(0, 7),
		full: String(c.sha),
		message: msg.split('\n')[0],
		author: who,
		avatar: c.author?.avatar_url || null,
		byClaude: /claude/i.test(who) || /Co-Authored-By: Claude/i.test(msg),
		date: c.commit?.author?.date || c.commit?.committer?.date,
		url: c.html_url
	};
};

/**
 * @param {{ db: import('node:sqlite').DatabaseSync, gh: ReturnType<typeof import('./github.js').createGitHub>, log?: (m: string) => void }} deps
 */
export function createCollector({ db, gh, log = console.log }) {
	/** @type {any} */
	let snapshot = { ready: false, updatedAt: null, repos: [], attention: [], summary: null, events: [], trouble: null, rate: gh.rate, hasToken: gh.hasToken };
	/** @type {Map<string, {slowAt: number, pushed: string|null, slow: any, starts: Map<string, 'all'|'some'|'never'|null>}>} */
	const perRepo = new Map();
	/** What is known about finished red runs. A finished attempt never changes, so this is kept. @type {Map<number, {attempt: number, noMachine: string[]|null, fails: {job: string, step: string}[]}>} */
	const failCache = new Map();
	/** Runs older than the newest page, asked for rarely. `from`: complete since then (0 = all there ever was). @type {Map<string, {at: number, tried: number, from: number, runs: any[]}>} */
	const older = new Map();
	/** @type {Set<(s: any) => void>} */
	const listeners = new Set();
	/** @type {ReturnType<typeof setTimeout>|undefined} */
	let timer;
	let busy = false;

	const settings = () => ({ ...DEFAULT_SETTINGS, ...getSetting(db, 'settings', {}) });
	const repoList = () => /** @type {any[]} */ (db.prepare('SELECT * FROM repos ORDER BY pinned DESC, sort, label').all());

	/** @param {any} cfg @param {string} branch */
	async function loadVersion(cfg, branch) {
		const remembered = getSetting(db, 'verpath:' + cfg.full_name, null);
		const paths = cfg.version_file ? [cfg.version_file] : remembered ? [remembered] : VERSION_CANDIDATES;
		for (const p of paths) {
			try {
				const text = await gh.get(`repos/${cfg.full_name}/contents/${p}?ref=${encodeURIComponent(branch)}`, { raw: true });
				const v = A.extractVersion(text, p);
				if (v) {
					if (!cfg.version_file && remembered !== p) setSetting(db, 'verpath:' + cfg.full_name, p);
					return v;
				}
			} catch (e) {
				if (/** @type {any} */ (e).status !== 404) throw e;
			}
		}
		return null;
	}

	/** Data that changes only when someone pushes or releases. @param {any} cfg @param {any} info */
	async function loadSlow(cfg, info) {
		const n = cfg.full_name;
		/** @type {string[]} */
		const errors = [];
		const safe = async (/** @type {string} */ what, /** @type {() => Promise<any>} */ f, /** @type {any} */ fallback) => {
			try {
				return await f();
			} catch (e) {
				if (/** @type {any} */ (e).status !== 404) errors.push(`${what}: ${/** @type {any} */ (e).message}`);
				return fallback;
			}
		};
		const [releases, tags, version, readme, commits, pulls, issues] = await Promise.all([
			safe('wydania', async () => (await gh.get(`repos/${n}/releases?per_page=15`)).map(mapRelease), []),
			safe('tagi', async () => (await gh.get(`repos/${n}/tags?per_page=10`)).map((/** @type {any} */ t) => t.name), []),
			safe('wersja', () => loadVersion(cfg, info.branch), null),
			safe('README', async () => A.readmeVersion(await gh.get(`repos/${n}/readme`, { raw: true })), null),
			safe('commity', async () => (await gh.get(`repos/${n}/commits?sha=${encodeURIComponent(info.branch)}&per_page=20`)).map(mapCommit), []),
			safe('pull requesty', async () =>
				(await gh.get(`repos/${n}/pulls?state=open&per_page=50`)).map((/** @type {any} */ p) => ({
					number: p.number, title: p.title, author: p.user?.login, draft: p.draft, url: p.html_url, created: p.created_at, updated: p.updated_at,
					labels: (p.labels || []).map((/** @type {any} */ l) => l.name)
				})), []),
			safe('zgłoszenia', async () =>
				(await gh.get(`repos/${n}/issues?state=open&per_page=50`))
					.filter((/** @type {any} */ i) => !i.pull_request)
					.map((/** @type {any} */ i) => ({ number: i.number, title: i.title, author: i.user?.login, url: i.html_url, created: i.created_at, updated: i.updated_at, comments: i.comments, labels: (i.labels || []).map((/** @type {any} */ l) => l.name) })), [])
		]);
		// Releases like "deps-libmpv-unix-…" are helper mirrors, not app versions.
		const published = releases.filter((/** @type {any} */ r) => !r.draft && A.parseVersion(r.tag));
		const lastTag = published[0]?.tag ?? tags.find((/** @type {string} */ t) => A.parseVersion(t)) ?? null;
		let compare = null;
		if (lastTag) {
			compare = await safe('porównanie', async () => {
				const c = await gh.get(`repos/${n}/compare/${encodeURIComponent(lastTag)}...${encodeURIComponent(info.branch)}`);
				return { ahead: c.ahead_by, url: c.html_url, commits: (c.commits || []).slice(-50).reverse().map(mapCommit) };
			}, null);
		}
		const health = await loadHealth(gh, n, info.branch).catch(() => null);
		// What the app needs from the server (compat.json in the client repos).
		const compat = await gh.get(`repos/${n}/contents/compat.json?ref=${encodeURIComponent(info.branch)}`, { raw: true }).then(
			(/** @type {string} */ t) => { try { return JSON.parse(t); } catch { return { invalid: true }; } },
			() => null
		);
		// Release notes kept in the repo (docs/releases/vX.Y.Z.md), for "ready to release?".
		const notes = await gh.get(`repos/${n}/contents/docs/releases?ref=${encodeURIComponent(info.branch)}`).then(
			(/** @type {any[]} */ l) => (Array.isArray(l) ? l.map((f) => f.name) : false),
			// No such folder is an answer too; anything else means "not known".
			(/** @type {any} */ e) => (e.status === 404 ? false : null)
		);
		return { releases, tags, version, readme, commits, pulls, issues, lastTag, compare, errors, health, compat, notes };
	}

	/**
	 * All runs of the last month: the newest page, which is read every time, and the older ones, which hardly change.
	 * @param {string} n @param {any[]} top the newest page @param {boolean} full the newest page may have more behind it
	 * @returns {Promise<{ runs: any[], from: number }>}
	 */
	async function loadHistory(n, top, full) {
		if (!full) return { runs: top, from: 0 };
		const time = (/** @type {any} */ r) => +new Date(r.created);
		const oldest = Math.min(...top.map(time)), first = lastDays(HISTORY_DAYS)[0].t - 864e5;
		if (oldest <= first) return { runs: top, from: oldest };
		let had = older.get(n);
		// The kept part must reach the newest page, or there is a hole between them.
		const joined = () => had && had.runs.some((r) => time(r) >= oldest);
		const due = !had || Date.now() - had.at > HISTORY_MS || !joined();
		if (due && Date.now() - (had?.tried ?? 0) > SLOW_MS && !(gh.rate.remaining != null && gh.rate.remaining < SPARE)) {
			try {
				/** @type {any[]} */
				const runs = [];
				let more = true;
				for (let page = 1; more && page <= HISTORY_PAGES; page++) {
					const got = (await gh.get(`repos/${n}/actions/runs?per_page=100&created=${encodeURIComponent('>=' + new Date(first).toISOString().slice(0, 10))}&page=${page}`, { keep: false })).workflow_runs || [];
					runs.push(...got.map(mapRun));
					more = got.length === 100;
				}
				had = { at: Date.now(), tried: 0, from: more ? Math.min(...runs.map(time)) : first, runs };
			} catch {
				had = { at: had?.at ?? 0, from: had?.from ?? 0, runs: had?.runs ?? [], tried: Date.now() };
			}
			older.set(n, had);
		}
		if (!had || !joined()) return { runs: top, from: oldest };
		const ids = new Set(top.map((r) => r.id));
		// Everything older is kept with what the newest page said last, for the time when it leaves that page.
		had.runs = [...top, ...had.runs.filter((r) => !ids.has(r.id) && time(r) >= first)];
		return { runs: had.runs, from: had.from };
	}

	/** @param {any} cfg */
	async function loadRepo(cfg) {
		const n = cfg.full_name;
		const kind = KINDS[/** @type {keyof typeof KINDS} */ (cfg.kind)] ?? KINDS.other;
		const base = { full_name: n, label: cfg.label, kind: cfg.kind, pinned: !!cfg.pinned, kindName: kind.name, icon: kind.icon, what: kind.what };
		let info;
		try {
			const r = await gh.get(`repos/${n}`);
			info = { url: r.html_url, description: r.description, branch: r.default_branch, pushed: r.pushed_at, archived: r.archived, private: r.private, language: r.language, license: r.license?.spdx_id ?? null, openIssues: r.open_issues_count, stars: r.stargazers_count };
		} catch (e) {
			return { ...base, error: /** @type {any} */ (e).message, ci: { level: 'warn' }, versionIssues: [] };
		}

		// Slow data: refresh after a push or every 10 minutes.
		let st = perRepo.get(n);
		if (!st || st.pushed !== info.pushed || Date.now() - st.slowAt > SLOW_MS) {
			const slow = await loadSlow(cfg, info);
			st = { slowAt: Date.now(), pushed: info.pushed, slow, starts: new Map() };
			perRepo.set(n, st);
		}
		const s = st.slow;

		// CI runs: every cycle.
		/** @type {any[]} */
		let runs = [];
		let runsUnread = false;
		/** @type {string[]} */
		const errors = [...s.errors];
		try {
			runs = ((await gh.get(`repos/${n}/actions/runs?per_page=50`)).workflow_runs || []).map(mapRun);
		} catch (e) {
			if (/** @type {any} */ (e).status !== 404) {
				errors.push('testy: ' + /** @type {any} */ (e).message);
				runsUnread = true;
			}
		}
		const past = await loadHistory(n, runs, runs.length >= 50);
		/** @type {Record<string, any[]>} */
		const byWorkflow = {};
		for (const r of runs) if (r.branch === info.branch && r.event !== 'pull_request') (byWorkflow[r.name] ||= []).push(r);

		// Runs already known to have only missed a machine; a re-run is a new attempt and is checked again.
		const known = (/** @type {any} */ r) => {
			const c = failCache.get(r.id);
			return c?.attempt === r.attempt ? c : null;
		};
		/** @param {any} r @param {any[]} jobs */
		const learn = (r, jobs) => {
			const noMachine = A.noMachineJobs(r, jobs);
			failCache.set(r.id, {
				attempt: r.attempt,
				noMachine,
				fails: jobs.filter((/** @type {any} */ j) => A.state(j) === 'bad').map((/** @type {any} */ j) => ({ job: j.name, step: j.failedSteps[0] ?? '' }))
			});
			A.settleNoMachine(r, noMachine);
		};
		for (const r of past.runs) A.settleNoMachine(r, known(r)?.noMachine ?? null);

		// For a red or cancelled latest run, load its jobs to say what broke and why.
		/** @type {Record<string, any>} */
		const details = {};
		for (const [name, wr] of A.countedWorkflows(byWorkflow)) {
			const last = A.newestResult(wr);
			if (!last) continue;
			const stt = A.state(last);
			if (stt !== 'bad' && stt !== 'cancelled') continue;
			try {
				const jobs = ((await gh.get(`repos/${n}/actions/runs/${last.id}/jobs?per_page=100`)).jobs || []).map(mapJob);
				if (stt === 'bad') learn(last, jobs);
				details[name] = { jobs, cancel: A.state(last) === 'cancelled' ? A.cancelCause(last, wr, jobs) : null };
			} catch {
				details[name] = { jobs: null, cancel: stt === 'cancelled' ? A.cancelCause(last, wr, null) : null };
			}
		}

		// What broke in older red runs too, for "most common reasons" on the CI page.
		// At most 5 new runs per repo per cycle, so the API limit is not eaten at once.
		let fresh = 0;
		for (const r of past.runs) {
			if (A.state(r) !== 'bad' || known(r) || fresh >= 5) continue;
			try {
				const jobs = ((await gh.get(`repos/${n}/actions/runs/${r.id}/jobs?per_page=100`)).jobs || []).map(mapJob);
				fresh++;
				learn(r, jobs);
			} catch {
				break;
			}
		}
		for (const r of past.runs) if (A.state(r) === 'bad') r.fails = known(r)?.fails;

		// Which tests GitHub starts for every change, from their own files.
		const counted = new Map(A.countedWorkflows(byWorkflow));
		await Promise.all([...counted].map(async ([, [r]]) => {
			const file = String(r.path ?? '').split('@')[0];
			if (st.starts.get(file)) return;
			st.starts.set(file, file.startsWith('.github/') ? await gh.get(`repos/${n}/contents/${file}?ref=${encodeURIComponent(info.branch)}`, { raw: true }).then(A.startsOn, () => null) : null);
		}));

		const release = s.releases.find((/** @type {any} */ r) => !r.draft && A.parseVersion(r.tag)) ?? null;
		const versionTags = s.tags.filter((/** @type {string} */ t) => A.parseVersion(t));
		const versions = { code: s.version?.version ?? null, build: s.version?.build ?? null, codePath: s.version?.path ?? null, readme: s.readme, tag: versionTags[0] ?? null, release: release?.tag ?? null };
		const sinceTag = s.compare?.commits ?? [];
		/** @type {any} */
		const out = {
			...base,
			info,
			runs,
			runsUnread,
			history: past.runs,
			historyFrom: past.from,
			workflows: Object.entries(byWorkflow).map(([name, wr]) => ({ name, latest: wr[0], result: A.newestResult(wr), history: wr.slice(0, 20), counted: counted.has(name), starts: st.starts.get(String(wr[0].path ?? '').split('@')[0]) ?? null, detail: details[name] ?? null })),
			ci: A.ciVerdict(byWorkflow, details, runsUnread),
			release,
			releases: s.releases,
			tags: s.tags,
			lastTag: s.lastTag,
			versions,
			versionIssues: A.versionIssues(versions),
			ahead: s.compare?.ahead ?? 0,
			compareUrl: s.compare?.url ?? null,
			unreleased: sinceTag,
			next: A.suggestNext(s.lastTag, versions.code, sinceTag.map((/** @type {any} */ c) => c.message)),
			commits: s.commits,
			pulls: s.pulls,
			issues: s.issues,
			compat: s.compat ?? null,
			notes: s.notes ?? null,
			errors
		};
		out.health = healthReport(s.health, out);
		out.readiness = A.releaseReadiness(out);
		out.progress = A.releaseProgress(out, getSetting(db, 'release_started', {})[n] ?? null);
		return out;
	}

	/** Merge recent happenings from all repos into one timeline. @param {any[]} repos */
	function timeline(repos) {
		/** @type {any[]} */
		const ev = [];
		for (const r of repos) {
			if (r.error) continue;
			for (const x of r.releases) if (!x.draft && !x.helper) ev.push({ type: 'release', at: x.date, repo: r.full_name, label: r.label, title: `Nowa wersja ${x.tag}`, text: x.pre ? 'Wersja testowa (pre-release).' : 'Wydanie z plikami do pobrania.', url: x.url, level: 'ok' });
			for (const c of r.commits) ev.push({ type: 'commit', at: c.date, repo: r.full_name, label: r.label, title: c.message, text: `Zmiana w kodzie, autor: ${c.byClaude ? 'Claude' : c.author}`, url: c.url, level: 'info', byClaude: c.byClaude });
			for (const x of r.runs.slice(0, 20)) {
				const s = A.state(x);
				if (s === 'run' || s === 'queued' || s === 'skipped') continue;
				ev.push({ type: 'ci', at: x.updated, repo: r.full_name, label: r.label, title: `Testy „${x.name}”: ${({ ok: 'przeszły', bad: 'nie przeszły', cancelled: x.noMachine ? 'niedokończone, GitHub nie miał maszyny' : 'anulowane' })[/** @type {'ok'|'bad'|'cancelled'} */ (s)]}`, text: `${x.branch} · ${x.title}`, url: x.url, level: s === 'ok' ? 'ok' : s === 'bad' ? 'bad' : 'warn' });
			}
		}
		return ev.filter((e) => e.at).sort((a, b) => +new Date(b.at) - +new Date(a.at)).slice(0, 300);
	}

	async function tick() {
		if (busy) return;
		busy = true;
		const t0 = Date.now();
		const missed = gh.misses?.count ?? 0;
		try {
			const cfgs = repoList();
			const repos = await Promise.all(cfgs.map(loadRepo));
			const att = A.attention(repos, settings());
			const live = new Set(repos.flatMap((/** @type {any} */ r) => (r.history ?? r.runs ?? []).map((/** @type {any} */ x) => x.id)));
			for (const id of failCache.keys()) if (!live.has(id)) failCache.delete(id);
			// Some answers did not come: say so, and keep the time of the last full check instead of claiming "just now".
			const trouble = (gh.misses?.count ?? 0) > missed ? { why: gh.misses.why, since: snapshot.trouble?.since ?? t0 } : null;
			snapshot = { ready: true, trouble, updatedAt: trouble ? snapshot.updatedAt : new Date().toISOString(), tookMs: Date.now() - t0, repos, attention: att, tests: A.testCount(repos), summary: A.summary(att, A.testCount(repos)), events: timeline(repos), rate: { ...gh.rate }, hasToken: gh.hasToken };
			for (const l of listeners) l(snapshot);
		} catch (e) {
			log('collector: ' + /** @type {any} */ (e).stack);
		} finally {
			busy = false;
			schedule();
		}
	}

	function schedule() {
		clearTimeout(timer);
		const s = settings();
		const running = snapshot.repos?.some((/** @type {any} */ r) => r.runs?.some((/** @type {any} */ x) => ['run', 'queued'].includes(A.state(x))));
		timer = setTimeout(tick, 1000 * (running ? s.pollBusySeconds : s.pollSeconds));
	}

	return {
		start() { tick(); },
		stop() { clearTimeout(timer); },
		/** Ask for a fresh check now (e.g. after changing the repo list). */
		refresh(forceSlow = false) {
			if (forceSlow) perRepo.clear();
			return tick();
		},
		get: () => snapshot,
		/**
		 * One repository read again now, for a decision that cannot be undone. Null when it is not on the list or some
		 * answer did not come: old answers are fine for looking, not for deciding.
		 * @param {string} name
		 */
		async recheck(name) {
			const cfg = repoList().find((r) => r.full_name === name);
			if (!cfg) return null;
			const missed = gh.misses?.count ?? 0;
			perRepo.delete(name);
			const r = await loadRepo(cfg);
			return r.error || (gh.misses?.count ?? 0) > missed ? null : r;
		},
		/** @param {(s: any) => void} fn */
		subscribe(fn) {
			listeners.add(fn);
			return () => listeners.delete(fn);
		}
	};
}
