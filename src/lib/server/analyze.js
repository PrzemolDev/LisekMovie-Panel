// Pure functions that turn raw GitHub data into plain-language verdicts.
// No network or database here, so everything is unit-tested in tests/analyze.test.js.

import { dayKey, lastDays } from './days.js';

/** @typedef {'ok'|'warn'|'bad'|'run'|'info'} Level */

/**
 * Status of one run or job: what happened, in our own words.
 * - ok: passed
 * - bad: really failed (tests or build broke)
 * - run: running now
 * - queued: waiting for a GitHub machine
 * - cancelled: stopped (by a person, by GitHub, or replaced by a newer run)
 * - skipped: not needed this time
 * @param {{status?: string|null, conclusion?: string|null}} x
 */
export function state(x) {
	if (x.status === 'queued' || x.status === 'waiting' || x.status === 'pending' || x.status === 'requested') return 'queued';
	if (x.status && x.status !== 'completed') return 'run';
	switch (x.conclusion) {
		case 'success':
			return 'ok';
		case 'failure':
		case 'timed_out':
		case 'startup_failure':
			return 'bad';
		case 'action_required':
			return 'bad';
		case 'skipped':
		case 'neutral':
			return 'skipped';
		case 'cancelled':
		case 'stale':
			return 'cancelled';
		default:
			return 'skipped';
	}
}

/**
 * GitHub marks a run as failed also when nothing failed and a job only never got a machine.
 * @param {any} run mapped run
 * @param {any[]} jobs mapped jobs of its latest attempt
 * @returns {string[]|null} names of the jobs without a machine, or null when that is not the (only) reason
 */
export function noMachineJobs(run, jobs) {
	if (state(run) !== 'bad' || jobs.length >= 100) return null; // 100 = one page: there may be more jobs we did not see
	const rest = jobs.filter((j) => !['ok', 'skipped'].includes(state(j)));
	return rest.length && rest.every((j) => state(j) === 'cancelled' && !j.stepsDone && !j.runner) ? rest.map((j) => j.name) : null;
}

/**
 * Turn such a run into a cancelled one, so every page, chart, alert and notification says the same.
 * @param {any} run mapped run, changed in place @param {string[]|null} names from noMachineJobs()
 */
export function settleNoMachine(run, names) {
	if (names) Object.assign(run, { conclusion: 'cancelled', noMachine: names });
	return run;
}

/** @param {string[]} names */
const noMachineText = (names) =>
	`GitHub nie przydzielił wolnej maszyny${/mac|arm|aarch64/i.test(names.join(' ')) ? ' (najczęściej macOS ARM)' : ''} dla: ${names.join(', ')}. ` +
	'Te zadania nawet nie wystartowały. To NIE jest błąd w programie, tylko brak miejsca po stronie GitHuba.';

/**
 * Why a run was cancelled. Real failures and cancellations look alike on GitHub,
 * but for a non-programmer only one of them means "the program is broken".
 * @param {any} run mapped run
 * @param {any[]} sameWorkflowRuns all runs of this workflow, newest first
 * @param {any[]|null} jobs mapped jobs of this run, if loaded
 * @returns {{cause: 'superseded'|'github'|'manual'|'unknown', text: string}}
 */
export function cancelCause(run, sameWorkflowRuns, jobs) {
	if (run.noMachine) return { cause: 'github', text: noMachineText(run.noMachine) + ' Reszta przeszła.' };
	const newer = sameWorkflowRuns.find(
		(r) => r.id !== run.id && r.branch === run.branch && new Date(r.created) > new Date(run.created)
	);
	if (newer && minutesBetween(run.created, newer.created) < 120) {
		return {
			cause: 'superseded',
			text: 'Zastąpione nowszym uruchomieniem: w międzyczasie przyszła nowa zmiana, więc GitHub przerwał stare testy i zaczął od nowa. To normalne i nie jest błędem.'
		};
	}
	if (jobs) {
		const cancelled = jobs.filter((j) => state(j) === 'cancelled');
		// A job GitHub could not give a machine to never runs a single step.
		const neverStarted = cancelled.filter((j) => !j.stepsDone && (!j.runner || j.queuedMinutes >= 10));
		if (neverStarted.length && neverStarted.length === cancelled.length) {
			return { cause: 'github', text: noMachineText(neverStarted.map((j) => j.name)) };
		}
	}
	return {
		cause: jobs ? 'manual' : 'unknown',
		text: 'Ktoś zatrzymał ten przebieg ręcznie albo przekroczył on limit czasu. Program raczej nie jest zepsuty.'
	};
}

/** @param {string} a @param {string} b */
export function minutesBetween(a, b) {
	return Math.abs(new Date(b).getTime() - new Date(a).getTime()) / 60000;
}

// Plain-language meaning of a failed step, so a red cross explains itself.
const STEP_HELP = [
	[/clippy/i, 'Clippy to automatyczny „recenzent” kodu Rust. Znalazł w kodzie coś do poprawy. Program zwykle działa, ale przed wydaniem trzeba to poprawić.', 'code'],
	[/\bfmt\b|format/i, 'Sprawdzanie wyglądu kodu (wcięcia, odstępy). Program działa, to kosmetyka, łatwa do poprawy.', 'code'],
	[/lint|swiftlint|ktlint|detekt/i, 'Automatyczny recenzent kodu znalazł problem do poprawy.', 'code'],
	[/test/i, 'Automatyczne testy sprawdzają, czy funkcje działają jak trzeba. Któryś nie przeszedł, więc to może być prawdziwy błąd w programie.', 'code'],
	[/fetch|download|checkout|set ?up|install|cache|toolchain|dependenc|mirror/i, 'Nie udało się pobrać narzędzi albo bibliotek. Zwykle to chwilowy problem po stronie GitHuba albo sieci, a nie błąd w kodzie.', 'retry'],
	[/package|dmg|msi|appimage|\bdeb\b|ipa|apk|sign|bundle/i, 'Program się zbudował, ale nie udało się go spakować w plik do instalacji.', 'code'],
	[/upload|release|publish|notes|artifact/i, 'Nie udało się wysłać plików albo opublikować wydania na GitHubie.', 'retry'],
	[/build|compile|assemble|xcode|cargo|gradle|vite|npm/i, 'Program się nie skompilował, czyli kod w tej wersji się nie buduje.', 'code']
];

/**
 * @param {string} jobName @param {string|undefined} stepName
 * @returns {{text: string, fix: 'retry'|'code'}}
 */
export function explainFailure(jobName, stepName) {
	const hit = STEP_HELP.find(([re]) => /** @type {RegExp} */ (re).test(stepName || '')) || STEP_HELP.find(([re]) => /** @type {RegExp} */ (re).test(jobName || ''));
	if (!hit) return { text: 'Ten krok się nie udał. Szczegóły są w logu na GitHubie.', fix: 'code' };
	return { text: /** @type {string} */ (hit[1]), fix: /** @type {'retry'|'code'} */ (hit[2]) };
}

export const FIX_TEXT = {
	retry: 'Co dalej: kliknij „Uruchom ponownie nieudane”. Jeśli znowu się nie uda, pokaż to Claude’owi albo programiście.',
	code: 'Co dalej: pokaż to Claude’owi albo programiście (np. „napraw CI w REPO”). Do czasu naprawy lepiej nie wydawać nowej wersji.'
};

const NO_MACHINE = 'GitHub nie miał maszyny, to nie błąd w programie';
const RETRY_MACHINE = 'Co dalej: kliknij „Uruchom ponownie nieudane”. W kodzie nie trzeba nic naprawiać. Zwykle za drugim razem maszyna się znajdzie.';

// ---------- versions ----------

/** Parse "v1.2.3-beta.1" into comparable parts. @param {string|null|undefined} v */
export function parseVersion(v) {
	const m = String(v ?? '').trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+]?([0-9A-Za-z.-]+))?$/);
	if (!m) return null;
	return { major: +m[1], minor: +(m[2] ?? 0), patch: +(m[3] ?? 0), pre: m[4] && !/^\d+$/.test(m[4]) ? m[4] : '' };
}

/** Semver-ish compare: 1 if a > b, -1 if a < b, 0 if equal. A pre-release is lower than the release. */
export function compareVersions(/** @type {string} */ a, /** @type {string} */ b) {
	const x = parseVersion(a), y = parseVersion(b);
	if (!x || !y) return String(a).localeCompare(String(b));
	for (const k of /** @type {const} */ (['major', 'minor', 'patch'])) if (x[k] !== y[k]) return x[k] > y[k] ? 1 : -1;
	if (x.pre === y.pre) return 0;
	if (!x.pre) return 1;
	if (!y.pre) return -1;
	return x.pre.localeCompare(y.pre, 'en', { numeric: true });
}

/** Read a version number out of a file, by file name. @param {string} text @param {string} path */
export function extractVersion(text, path) {
	const f = path.split('/').pop() || '';
	/** @type {string|null} */ let v = null;
	/** @type {string|null} */ let build = null;
	/** @type {RegExpMatchArray|null} */ let m;
	if (f === 'Cargo.toml' || f === 'pyproject.toml') {
		// Prefer [workspace.package] / [package] version.
		m = text.match(/^\s*version\s*=\s*"([^"]+)"/m);
		v = m && m[1];
	} else if (/\.gradle(\.kts)?$/.test(f)) {
		m = text.match(/versionName\s*=?\s*"([^"]+)"/);
		v = m && m[1];
		m = text.match(/versionCode\s*=?\s*(\d+)/);
		build = m && m[1];
	} else if (f === 'project.yml') {
		m = text.match(/MARKETING_VERSION:\s*"?([\w.\-]+)/);
		v = m && m[1];
		m = text.match(/CURRENT_PROJECT_VERSION:\s*"?(\d+)/);
		build = m && m[1];
	} else if (f === 'package.json') {
		try {
			v = JSON.parse(text).version ?? null;
		} catch {
			v = null;
		}
	} else {
		m = text.match(/\d+\.\d+(?:\.\d+)?(?:-[\w.]+)?/);
		v = m && m[0];
	}
	return v ? { version: v, build, path } : null;
}

/**
 * The version a README talks about, e.g. "Version 0.4.4", "wersja 0.4.4" or a version badge.
 * Returns null when the README doesn't name one clearly.
 * @param {string} text
 */
export function readmeVersion(text) {
	// Only explicit statements count; "works from version 0.2.0 on" is history, not the current version.
	const pats = [
		/^[\s>*_-]*(?:current|latest|aktualna|najnowsza)\s+(?:version|wersja)[*_]*\s*[:\-–]?[*_`\s]*v?(\d+\.\d+\.\d+(?:-[\w.]+)?)/im,
		/^[\s>*_-]*(?:version|wersja)[*_]*\s*:[*_`\s]*v?(\d+\.\d+\.\d+(?:-[\w.]+)?)/im,
		/badge\/(?:version|release|wersja)-v?(\d+\.\d+\.\d+(?:--?[\w.]+)?)-/i
	];
	for (const re of pats) {
		const m = text.match(re);
		if (m) return m[1].replace(/--/g, '-');
	}
	return null;
}

/**
 * Next version to suggest, with the reason in plain words.
 * Semver: MAJOR.MINOR.PATCH. Before 1.0, the minor number is the "big" one.
 * @param {string|null} last last released tag
 * @param {string|null} code version in the code
 * @param {string[]} messages commit messages since the last tag
 */
export function suggestNext(last, code, messages) {
	if (code && (!last || compareVersions(code, last) > 0)) {
		return { version: code.replace(/^v/, ''), why: 'Ten numer jest już wpisany w kodzie.' };
	}
	const p = parseVersion(last ?? '0.0.0') ?? { major: 0, minor: 0, patch: 0, pre: '' };
	const breaking = messages.some((m) => /BREAKING|!:/.test(m));
	const feature = messages.some((m) => /^(feat|add|new)\b|^Add |dodan/i.test(m));
	if (breaking) {
		if (p.major === 0) return { version: `0.${p.minor + 1}.0`, why: 'Są zmiany, które coś psują w zgodności (BREAKING), więc podnosimy środkową cyfrę (przed wersją 1.0 to „duża” zmiana).' };
		return { version: `${p.major + 1}.0.0`, why: 'Są zmiany, które coś psują w zgodności (BREAKING), więc podnosimy pierwszą cyfrę.' };
	}
	if (feature) return { version: `${p.major}.${p.minor + 1}.0`, why: 'Są nowe funkcje, więc podnosimy środkową cyfrę.' };
	return { version: `${p.major}.${p.minor}.${p.patch + 1}`, why: 'Same poprawki i drobne zmiany, więc podnosimy ostatnią cyfrę.' };
}

// ---------- repo verdict ----------

/** Runs GitHub starts by itself on the main branch. */
const AUTOMATIC = new Set(['push', 'schedule', 'merge_group']);
/** Tests that people only ever start by hand are known by their name: "CI", "Tests", ".github/workflows/test.yml". @param {any} run */
const namedTests = (run) => [run.name, String(run.path ?? '').split('@')[0].split('/').pop()].some((n) => /(^|[^a-z])(ci|tests?|testy|checks?)([^a-z]|$)/i.test(n ?? ''));

/** The newest run that says something: a skipped one checked nothing. @param {any[]} runs newest first */
export const newestResult = (runs) => runs.find((r) => state(r) !== 'skipped') ?? null;

/**
 * Workflows that decide whether main is OK: the ones GitHub starts by itself, also when somebody started them by
 * hand the last time, and tests that only run by hand. Other manual jobs (e.g. building a library once, publishing)
 * don't turn the whole app red, and neither does one that last ran days before the rest, on older code.
 * @param {Record<string, any[]>} byWorkflow name -> runs on main, newest first
 */
export function countedWorkflows(byWorkflow) {
	const tests = Object.entries(byWorkflow).filter(([, runs]) => runs.some((r) => AUTOMATIC.has(r.event)) || (runs[0].event === 'workflow_dispatch' && namedTests(runs[0])));
	const newest = tests.map(([, runs]) => runs[0]).sort((a, b) => +new Date(b.created) - +new Date(a.created))[0];
	return tests.filter(([, [r]]) => +new Date(newest.created) - +new Date(r.created) < 3 * 864e5 || (!!r.sha && r.sha === newest.sha));
}

/**
 * When GitHub starts a workflow, read from its own file: after every change ('all'), only after changes of some
 * files ('some': paths, paths-ignore), or never after a change ('never': by the clock or by hand).
 * @param {string} yaml @returns {'all'|'some'|'never'}
 */
export function startsOn(yaml) {
	const lines = String(yaml).replace(/\r/g, '').split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'));
	const at = lines.findIndex((l) => /^(on|'on'|"on")\s*:/.test(l));
	if (at < 0) return 'all';
	const ind = (/** @type {string} */ l) => l.length - l.trimStart().length;
	const end = lines.findIndex((l, i) => i > at && ind(l) === 0 && !l.startsWith('-'));
	const on = lines.slice(at, end < 0 ? undefined : end);
	const push = on.findIndex((l, i) => i > 0 && /^\s*push\s*:/.test(l));
	if (push < 0) return /:.*\bpush\b/.test(on[0]) || on.some((l) => /^\s*-\s*push\s*$/.test(l)) ? 'all' : 'never';
	const rest = on.slice(push + 1), stop = rest.findIndex((l) => ind(l) <= ind(on[push]));
	const block = [on[push].replace(/^\s*push\s*:/, ''), ...rest.slice(0, stop < 0 ? undefined : stop)];
	return block.some((l) => /(^|[\s{,])paths(-ignore)?\s*:/.test(l)) ? 'some' : 'all';
}

/**
 * Overall verdict for one repo's CI on its main branch.
 * @param {Record<string, any[]>} byWorkflow
 * @param {Record<string, any>} details workflow name -> {jobs, cancel} for the latest run, when loaded
 * @param {boolean} [unread] GitHub did not give the list of runs: nothing may be said about the tests
 * @returns {{level: Level, title: string, text: string, next: string, noMachine?: boolean, unread?: boolean}}
 */
export function ciVerdict(byWorkflow, details = {}, unread = false) {
	if (unread) return { level: 'warn', title: 'Nie wiadomo, czy testy przeszły', text: 'Panel nie mógł odczytać wyników testów z GitHuba.', next: 'Zwykle to chwilowe i panel sam spróbuje jeszcze raz. Jeśli to nie minie, sprawdź, czy token ma prawo „Actions: Read”.', unread: true };
	const counted = countedWorkflows(byWorkflow);
	if (!counted.length) {
		return { level: 'info', title: 'Brak testów', text: 'To repozytorium nie ma ostatnio automatycznych testów na głównej gałęzi.', next: 'Nic nie musisz robić.' };
	}
	const latest = counted.flatMap(([name, runs]) => { const run = newestResult(runs); return run ? [{ name, run, st: state(run), d: details[name] }] : []; });
	if (!latest.length) return { level: 'info', title: 'Brak wyniku testów', text: 'GitHub pominął ostatnie testy, więc nie wiadomo, czy program działa.', next: 'Możesz uruchomić testy ręcznie na stronie aplikacji.' };
	const bad = latest.filter((x) => x.st === 'bad');
	if (bad.length) {
		const x = bad[0];
		const failed = x.d?.jobs?.filter((/** @type {any} */ j) => state(j) === 'bad') ?? [];
		const ex = failed[0] ? explainFailure(failed[0].name, failed[0].failedSteps?.[0]) : null;
		return {
			level: 'bad',
			title: 'Coś się zepsuło',
			text:
				`Testy „${x.name}” nie przeszły po zmianie „${x.run.title}”.` +
				(failed[0] ? ` Padło: ${failed[0].name}${failed[0].failedSteps?.[0] ? `, krok „${failed[0].failedSteps[0]}”` : ''}. ${ex?.text}` : ''),
			next: FIX_TEXT[ex?.fix ?? 'code']
		};
	}
	const running = latest.filter((x) => x.st === 'run' || x.st === 'queued');
	if (running.length) {
		return { level: 'run', title: 'Testy właśnie trwają', text: `Teraz sprawdzane: ${running.map((x) => x.name).join(', ')}.`, next: 'Nic nie musisz robić. Panel sam pokaże wynik.' };
	}
	const cancelled = latest.filter((x) => x.st === 'cancelled');
	if (cancelled.length) {
		const c = cancelled[0].d?.cancel;
		if (c?.cause === 'github') {
			return { level: 'warn', title: NO_MACHINE, text: `Testy „${cancelled[0].name}” są niedokończone. ${c.text}`, next: RETRY_MACHINE, noMachine: true };
		}
		return {
			level: 'warn',
			title: 'Uwaga, ale to nie błąd w programie',
			text: `Ostatnie testy „${cancelled[0].name}” zostały anulowane. ${c?.text ?? ''}`.trim(),
			next: 'Możesz kliknąć „Uruchom ponownie”, żeby spróbować jeszcze raz.'
		};
	}
	return { level: 'ok', title: 'Wszystko OK', text: 'Ostatnie automatyczne testy na głównej gałęzi przeszły.', next: 'Nic nie musisz robić.' };
}

/**
 * Compare the versions found in the code, README, newest tag and newest release.
 * @param {{code?: string|null, readme?: string|null, tag?: string|null, release?: string|null}} v
 * @returns {{level: Level, text: string}[]}
 */
export function versionIssues(v) {
	/** @type {{level: Level, text: string}[]} */
	const out = [];
	const norm = (/** @type {string|null|undefined} */ x) => (x ? x.replace(/^v/, '') : null);
	const code = norm(v.code), readme = norm(v.readme), tag = norm(v.tag), rel = norm(v.release);
	if (tag && rel && tag !== rel && compareVersions(tag, rel) > 0) {
		out.push({ level: 'warn', text: `Jest tag v${tag}, ale najnowsze wydanie to v${rel}. Wydanie dla v${tag} albo się jeszcze buduje, albo budowanie się nie udało.` });
	}
	const published = rel ?? tag;
	if (code && published && compareVersions(code, published) < 0) {
		out.push({ level: 'warn', text: `W kodzie jest wersja ${code}, niższa niż wydana v${published}. Ktoś mógł zapomnieć podbić numer w kodzie.` });
	}
	if (code && published && compareVersions(code, published) > 0) {
		out.push({ level: 'info', text: `W kodzie jest już wersja ${code}, a wydana to v${published}. Nowa wersja jest przygotowana i czeka na wydanie.` });
	}
	if (readme && (published || code) && readme !== published && readme !== code) {
		out.push({ level: 'warn', text: `README podaje wersję ${readme}, a ${published ? `wydana jest v${published}` : `w kodzie jest ${code}`}. Opis na stronie repo jest nieaktualny.` });
	}
	return out;
}

/** @param {string|null|undefined} iso */
export function daysSince(iso, now = Date.now()) {
	return iso ? Math.floor((now - new Date(iso).getTime()) / 864e5) : null;
}

const ONE_CARD = new Set(['Token GitHuba nie działa', 'GitHub nie odpowiada', 'Panel nie widzi tego repozytorium', 'Uśpione repozytorium']);

/**
 * Why a repository could not be read: a bad token, GitHub being down and a wrong name need different advice.
 * @param {string} error
 */
export function repoProblem(error) {
	if (/Token GitHuba jest nieprawidłowy/.test(error)) return { title: 'Token GitHuba nie działa', text: error + '.', next: 'Zrób na GitHubie nowy token i wklej go w Ustawienia → GitHub i repozytoria.' };
	if (/błędem 5\d\d|nie odpowi|Brak połączenia/i.test(error)) return { title: 'GitHub nie odpowiada', text: error, next: 'Zwykle to chwilowe. Panel sam spróbuje jeszcze raz za kilka minut.' };
	return { title: 'Panel nie widzi tego repozytorium', text: error, next: 'Sprawdź w Ustawieniach, czy nazwa jest dobra i czy token ma do niego dostęp.' };
}

/**
 * Everything that needs attention across all repos, worst first, in plain words.
 * @param {any[]} repos analysed repo states
 * @param {typeof import('./defaults.js').DEFAULT_SETTINGS} settings
 */
export function attention(repos, settings, now = Date.now()) {
	/** @type {{level: Level, kind: string, repo: string, label: string, title: string, text: string, next: string}[]} */
	const items = [];
	for (const r of repos) {
		let kind = 'other';
		const add = (/** @type {Level} */ level, /** @type {string} */ title, /** @type {string} */ text, /** @type {string} */ next) =>
			items.push({ level, kind, repo: r.full_name, label: r.label, title, text, next });
		if (r.error) {
			kind = 'access';
			const p = repoProblem(r.error);
			add('warn', p.title, p.text, p.next);
			continue;
		}
		kind = 'ci';
		if (r.ci.level === 'bad' || r.ci.level === 'warn') add(r.ci.level, r.ci.title, r.ci.text, r.ci.next);
		kind = 'version';
		for (const v of r.versionIssues) if (v.level === 'warn') add('warn', 'Numery wersji się nie zgadzają', v.text, 'Pokaż to Claude’owi albo programiście, żeby poprawił numer.');
		const days = daysSince(r.release?.date, now);
		kind = 'release';
		if (r.ahead >= settings.releaseHintCommits || (r.ahead > 0 && days != null && days >= settings.releaseHintDays)) {
			add('info', 'Może pora na nowe wydanie', `${r.ahead} ${plural(r.ahead, 'zmiana czeka', 'zmiany czekają', 'zmian czeka')} na wydanie${days != null ? `, ostatnie wydanie było ${days} ${plural(days, 'dzień', 'dni', 'dni')} temu` : ''}.`, `Zobacz „Wydania”: proponowana wersja v${r.next.version}.`);
		}
		const drafts = (r.releases ?? []).filter((/** @type {any} */ x) => x.draft);
		if (drafts.length) add('info', 'Niewysłany szkic wydania', `Szkic ${drafts[0].tag} czeka na opublikowanie.`, 'Opublikuj go na GitHubie albo usuń, jeśli nie jest potrzebny.');
		if (r.kind !== 'plugin' && !(r.releases ?? []).length && !r.tags?.length) add('info', 'Brak wydań', 'To repozytorium nie ma jeszcze żadnego wydania ani tagu, więc nie ma gotowych plików do pobrania.', 'Gdy kod będzie gotowy, warto wydać pierwszą wersję.');
		kind = 'health';
		for (const h of r.health?.items ?? []) if (h.level === 'bad') add('bad', h.title, h.text, 'Zobacz zakładkę „Zdrowie”.');
		kind = 'dormant';
		const idle = daysSince(r.info?.pushed, now);
		if (idle != null && idle >= settings.dormantDays) add('info', 'Uśpione repozytorium', `Nikt nic tu nie zmieniał od ${idle} dni.`, 'To nic złego, jeśli ten element po prostu działa. Tylko przypomnienie.');
	}
	// Many repos failing the same way (e.g. no access) become one item, not a wall of cards.
	const merged = [];
	/** @type {Map<string, any>} */
	const seen = new Map();
	for (const it of items) {
		const key = ONE_CARD.has(it.title) ? it.title + '|' + it.text.replace(/\d+/g, '#') : null;
		const prev = key && seen.get(key);
		if (prev) {
			prev.labels.push(it.label);
			prev.label = `${prev.labels.length} repozytoriów`;
			prev.repo = '';
			continue;
		}
		const copy = { ...it, labels: [it.label] };
		if (key) seen.set(key, copy);
		merged.push(copy);
	}
	for (const m of merged) if (m.labels.length > 1) m.text = `${m.labels.join(', ')}. ${m.title === 'Uśpione repozytorium' ? 'Nikt nic tam nie zmieniał od dłuższego czasu.' : m.text}`;
	const order = { bad: 0, warn: 1, run: 2, info: 3, ok: 4 };
	return merged.sort((a, b) => order[a.level] - order[b.level]);
}

/** Polish plural: 1 zmiana, 2 zmiany, 5 zmian. */
export function plural(/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ few, /** @type {string} */ many) {
	if (n === 1) return one;
	const d = n % 10, h = n % 100;
	return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

/**
 * How many repositories have a test result, so nobody reads "all passed" when some were not checked.
 * @param {any[]} repos analysed repo states
 */
export function testCount(repos) {
	/** @type {{ ok: string[], run: string[], none: string[], other: string[] }} */
	const out = { ok: [], run: [], none: [], other: [] };
	for (const r of repos) {
		const l = r.error || r.ci?.unread ? 'none' : r.ci?.level;
		(l === 'ok' ? out.ok : l === 'run' ? out.run : l === 'bad' || l === 'warn' ? out.other : out.none).push(r.label);
	}
	return out;
}

/**
 * One-line project summary for the top of the page.
 * @param {ReturnType<typeof attention>} items
 * @param {ReturnType<typeof testCount>} [tests] without it nothing is said about the tests
 */
export function summary(items, tests) {
	const bad = items.filter((i) => i.level === 'bad').length;
	const warn = items.filter((i) => i.level === 'warn').length;
	const n = bad + warn;
	if (bad) return { level: /** @type {Level} */ ('bad'), title: `Stan projektu: ${n} ${plural(n, 'rzecz wymaga', 'rzeczy wymagają', 'rzeczy wymaga')} uwagi`, text: 'Coś się zepsuło. Poniżej lista prostymi słowami, co i co z tym zrobić.' };
	if (warn) return { level: /** @type {Level} */ ('warn'), title: `Stan projektu: ${n} ${plural(n, 'rzecz wymaga', 'rzeczy wymagają', 'rzeczy wymaga')} uwagi`, text: 'Nic nie jest zepsute, ale warto rzucić okiem.' };
	if (tests && !tests.run.length && !tests.none.length && tests.ok.length) return { level: /** @type {Level} */ ('ok'), title: 'Stan projektu: wszystko działa', text: 'Wszystkie testy przeszły i nic nie wymaga uwagi. Nic nie musisz robić.' };
	if (!tests) return { level: /** @type {Level} */ ('ok'), title: 'Stan projektu: wszystko działa', text: 'Nic nie wymaga uwagi. Nic nie musisz robić.' };
	if (!tests.run.length && !tests.none.length) return { level: /** @type {Level} */ ('info'), title: 'Stan projektu: brak danych', text: 'Panel nie śledzi jeszcze żadnego repozytorium.' };
	const names = (/** @type {string[]} */ a) => `${a.slice(0, 4).join(', ')}${a.length > 4 ? '…' : ''}`;
	const parts = [tests.ok.length && `przeszły: ${tests.ok.length}`, tests.run.length && `trwają: ${tests.run.length}`, tests.none.length && `bez wyników: ${tests.none.length} (${names(tests.none)})`].filter(Boolean);
	return { level: /** @type {Level} */ (tests.run.length ? 'run' : 'info'), title: 'Stan projektu: nic nie wymaga uwagi', text: `Testy w repozytoriach: ${parts.join(', ')}.` };
}

// ---------- one run in detail ----------

/**
 * Plain name of the machine a job ran on, from its name and runner labels.
 * @param {{name?: string, labels?: string[]}} job
 */
export function platformOf(job) {
	const s = `${job.name ?? ''} ${(job.labels ?? []).join(' ')}`.toLowerCase();
	const arm = /arm|aarch64|-14\b|-15\b|-26\b|macos-latest(?!-large)/.test(s) && !/x64|x86|intel|-13\b/.test(s);
	if (/mac|darwin|ios|xcode/.test(s)) return arm ? 'macOS ARM' : /x64|x86|intel|-13\b/.test(s) ? 'macOS Intel' : 'macOS';
	if (/win/.test(s)) return /arm/.test(s) ? 'Windows ARM' : 'Windows';
	if (/ubuntu|linux/.test(s)) return /arm|aarch64/.test(s) ? 'Linux ARM' : 'Linux';
	return 'GitHub';
}

/**
 * What one job did, with the failed step explained in plain words.
 * @param {any} j raw job from the GitHub API (with steps)
 */
export function jobDetail(j) {
	const steps = (j.steps || []).map((/** @type {any} */ s) => ({ n: s.number, name: s.name, state: state(s), started: s.started_at, completed: s.completed_at }));
	const failed = steps.find((/** @type {any} */ s) => s.state === 'bad');
	const st = state(j);
	const queued = j.created_at && j.started_at ? minutesBetween(j.created_at, j.started_at) : null;
	const neverStarted = st === 'cancelled' && !steps.some((/** @type {any} */ s) => s.state !== 'skipped' && s.state !== 'queued' && s.state !== 'cancelled');
	return {
		id: j.id,
		name: j.name,
		platform: platformOf({ name: j.name, labels: j.labels }),
		state: st,
		started: j.started_at,
		completed: j.completed_at,
		queuedMinutes: queued,
		runner: j.runner_name || null,
		url: j.html_url,
		steps,
		failedStep: failed?.name ?? null,
		explain: st === 'bad' ? explainFailure(j.name, failed?.name) : null,
		neverStarted
	};
}

/**
 * One verdict for a whole run, for the run details page.
 * @param {string} st state of the run
 * @param {any[]} jobs from jobDetail()
 * @param {{cause: string, text: string}|null} cause from cancelCause()
 * @returns {{level: Level, title: string, text: string, next?: string}}
 */
export function runVerdict(st, jobs, cause) {
	const bad = jobs.filter((j) => j.state === 'bad');
	if (st === 'ok') return { level: 'ok', title: 'Wszystko przeszło', text: `Wszystkie ${jobs.length} ${plural(jobs.length, 'zadanie', 'zadania', 'zadań')} zakończyły się sukcesem.`, next: 'Nic nie musisz robić.' };
	if (st === 'run' || st === 'queued') {
		const waiting = jobs.filter((j) => j.state === 'queued');
		return {
			level: 'run',
			title: st === 'queued' ? 'Czeka na maszynę GitHuba' : 'Testy właśnie trwają',
			text: waiting.length ? `Czekają na wolną maszynę: ${waiting.map((j) => j.platform).filter((v, i, a) => a.indexOf(v) === i).join(', ')}.` : 'Strona odświeży się sama, gdy będzie wynik.',
			next: 'Poczekaj. Zwykle trwa to kilka do kilkunastu minut.'
		};
	}
	if (st === 'cancelled') {
		if (cause?.cause === 'github') return { level: 'warn', title: NO_MACHINE, text: cause.text, next: RETRY_MACHINE };
		return { level: 'warn', title: 'Anulowane, to nie jest błąd w programie', text: cause?.text ?? '', next: 'Nic nie musisz robić.' };
	}
	if (st === 'bad') {
		const retryOnly = bad.length > 0 && bad.every((j) => j.explain?.fix === 'retry');
		return {
			level: 'bad',
			title: `Nie udało się: ${bad.map((j) => j.name).join(', ') || 'jedno z zadań'}`,
			text: bad[0]?.explain?.text ?? 'Szczegóły są w logu na GitHubie.',
			next: FIX_TEXT[retryOnly ? 'retry' : 'code']
		};
	}
	return { level: 'info', title: 'Pominięte', text: 'GitHub uznał, że tym razem testy nie są potrzebne.' };
}

// ---------- compatibility: apps vs. the LisekMovie server the apps use ----------

/** Server features in plain words. Unknown names fall back to the app's own description. */
export const FEATURE_TEXT = /** @type {Record<string, string>} */ ({
	device_code: 'Logowanie kodem z innego urządzenia (/link)',
	image_variants: 'Mniejsze kopie plakatów, szybsze ładowanie bibliotek',
	bug_reports: '„Zgłoś problem” w ustawieniach aplikacji',
	refresh_tokens: 'Dłuższe logowanie bez wpisywania hasła',
	http_compression: 'Kompresja odpowiedzi serwera',
	hls: 'Odtwarzanie z dzieleniem na fragmenty (HLS)',
	password_login: 'Logowanie nazwą i hasłem',
	media_tokens: 'Osobne, krótko ważne klucze do odtwarzania',
	client_headers: 'Rozpoznawanie, która aplikacja się łączy',
	devices: 'Lista zalogowanych urządzeń',
	direct_play: 'Odtwarzanie oryginalnego pliku bez przeróbek',
	remux: 'Przepakowanie filmu bez utraty jakości',
	transcode: 'Przeróbka filmu dla słabszych urządzeń i sieci',
	subtitles: 'Napisy',
	trickplay: 'Podgląd klatek na pasku przewijania',
	chapters: 'Rozdziały filmów',
	syncplay: 'Wspólne oglądanie',
	downloads: 'Pobieranie do oglądania bez internetu',
	music: 'Muzyka',
	audiobooks: 'Audiobooki',
	ebooks: 'E-booki',
	concerts: 'Koncerty',
	livetv: 'Telewizja na żywo',
	tv_channels: 'Własne kanały TV z filmów z biblioteki',
	notifications_socket: 'Powiadomienia na żywo w aplikacjach',
	video_playlists: 'Playlisty filmów',
	continue_watching: 'Oglądaj dalej',
	remote_commands: 'Sterowanie odtwarzaniem na innym urządzeniu',
	file_status: 'Informacja, że pliku filmu brakuje na dysku',
	item_removal: 'Bezpieczne usuwanie filmów z biblioteki'
});

/**
 * Compatibility of every app (compat.json) with the LisekMovie server the apps use (live probe).
 * @param {any[]} repos collector repos
 * @param {{configured: boolean, ok: boolean, version: string|null, apiVersion: number|null, features: string[]}} server
 */
export function compatMatrix(repos, server) {
	const live = server.ok ? server : null;
	const serverRepo = repos.find((r) => r.kind === 'server' && !r.error);
	const clients = repos.filter((r) => !r.error && r.compat && !r.compat.invalid && r.kind !== 'server' && r.kind !== 'plugin');
	const missing = repos.filter((r) => !r.error && ['desktop', 'android', 'ios'].includes(r.kind) && !r.compat).map((r) => r.label);
	const invalid = repos.filter((r) => r.compat?.invalid).map((r) => r.label);
	/** @type {string[]} */
	const names = [];
	for (const c of clients) for (const f of Object.keys(c.compat.features ?? {})) if (!names.includes(f)) names.push(f);
	for (const f of live?.features ?? []) if (!names.includes(f)) names.push(f);

	const apps = clients.map((r) => {
		const c = r.compat;
		const min = c.server?.min_version ?? null;
		const levels = Array.isArray(c.server?.api_levels) ? c.server.api_levels : null;
		/** @type {{level: Level, text: string}[]} */
		const notes = [];
		if (live && min && live.version && compareVersions(live.version, min) < 0) notes.push({ level: 'bad', text: `Wymaga serwera ${min} lub nowszego, a serwer ma ${live.version}. Serwer trzeba zaktualizować (to robi osoba, która go prowadzi).` });
		if (live && levels && live.apiVersion != null && !levels.includes(live.apiVersion)) notes.push({ level: 'bad', text: `Serwer mówi w wersji API ${live.apiVersion}, a aplikacja zna tylko ${levels.join(', ')}. Potrzebna nowsza aplikacja.` });
		for (const [f, d] of Object.entries(c.features ?? {})) {
			if (!live || live.features.includes(f)) continue;
			const what = FEATURE_TEXT[f] ?? /** @type {any} */ (d).what ?? f;
			notes.push(/** @type {any} */ (d).required ? { level: 'bad', text: `Wymaga funkcji serwera „${f}” (${what}), a serwer jej nie ma.` } : { level: 'info', text: `Bez tej funkcji serwera aplikacja po prostu jej nie pokaże: ${what}.` });
		}
		const level = !live ? 'info' : notes.some((n) => n.level === 'bad') ? 'bad' : 'ok';
		return { repo: r.full_name, label: r.label, icon: r.icon, version: r.versions?.release ?? r.versions?.code ?? null, min, levels, level, notes, uses: c.features ?? {} };
	});

	const features = names.map((f) => ({
		name: f,
		text: FEATURE_TEXT[f] ?? clients.map((r) => r.compat.features?.[f]?.what).find(Boolean) ?? f,
		server: live ? live.features.includes(f) : null,
		apps: Object.fromEntries(clients.map((r) => [r.label, r.compat.features?.[f] ? (r.compat.features[f].required ? 'required' : 'uses') : null]))
	}));

	/** @type {{level: Level, title: string, text: string, next?: string}} */
	let verdict;
	if (!server.configured) verdict = { level: 'info', title: 'Panel nie zna adresu serwera LisekMovie', text: 'Tabela pokazuje, czego aplikacje potrzebują, ale nie wiadomo, co ma serwer.', next: 'Dopisz w pliku .env linię LISEK_SERVER_URL=http://adres-serwera:8096 i uruchom panel ponownie.' };
	else if (!live) verdict = { level: 'warn', title: 'Nie mogę połączyć się z serwerem LisekMovie', text: /** @type {any} */ (server).error ?? '', next: 'Sprawdź, czy serwer działa i czy komputer z panelem jest w tej samej sieci (albo ma WireGuarda).' };
	else if (apps.some((a) => a.level === 'bad')) verdict = { level: 'bad', title: 'Któraś aplikacja nie dogada się z serwerem', text: 'Szczegóły są przy aplikacji niżej.', next: 'Zwykle pomaga aktualizacja serwera albo aplikacji.' };
	else verdict = { level: 'ok', title: `Wszystkie aplikacje działają z serwerem ${live.version ?? ''}`.trim(), text: features.some((f) => f.server === false && Object.values(f.apps).some(Boolean)) ? 'Niektóre dodatki są wyłączone, bo serwer ich jeszcze nie ma. Aplikacje po prostu ich nie pokazują.' : 'Serwer ma wszystko, czego aplikacje używają.', next: 'Nic nie musisz robić.' };

	return { verdict, apps, features, missing, invalid, server: { ...server }, serverRelease: serverRepo?.release?.tag ?? serverRepo?.versions?.tag ?? null, serverLabel: serverRepo?.label ?? 'Serwer' };
}

// ---------- CI statistics ----------

/**
 * Numbers for the "Statystyki" part of the CI page: how often each workflow passes,
 * how long it takes, the most common reasons for failures and machine time per app.
 * Runs are mapped runs with `repo`, `label` and optional `fails` ([{job, step}]).
 * @param {any[]} runs @param {number} days @param {number} [now]
 */
export function ciStats(runs, days = 14, now = Date.now()) {
	// The same calendar days as the chart (dailyRuns).
	const window = new Set(lastDays(days, now).map((d) => d.day));
	const inWindow = runs.filter((r) => window.has(dayKey(new Date(r.created).getTime())));
	/** @type {Map<string, any>} */
	const wf = new Map();
	/** @type {Map<string, any>} */
	const causes = new Map();
	/** @type {Map<string, any>} */
	const machine = new Map();
	for (const r of inWindow) {
		const s = state(r);
		if (s !== 'ok' && s !== 'bad' && s !== 'cancelled') continue;
		const k = r.repo + '\u0000' + r.name;
		const w = wf.get(k) ?? { repo: r.repo, label: r.label, name: r.name, ok: 0, bad: 0, cancelled: 0, okMinutes: 0, lastBad: null };
		w[s]++;
		const mins = r.started && r.updated ? minutesBetween(r.started, r.updated) : 0;
		if (s === 'ok') w.okMinutes += mins;
		if (s === 'bad' && (!w.lastBad || r.created > w.lastBad.created)) w.lastBad = { id: r.id, created: r.created, title: r.title };
		wf.set(k, w);
		const m = machine.get(r.repo) ?? { repo: r.repo, label: r.label, minutes: 0, runs: 0 };
		m.minutes += mins;
		m.runs++;
		machine.set(r.repo, m);
		if (s === 'bad') {
			for (const f of r.fails ?? []) {
				const ex = explainFailure(f.job, f.step);
				const ck = f.step || f.job;
				const c = causes.get(ck) ?? { what: ck, count: 0, text: ex.text, fix: ex.fix, apps: new Set(), last: null };
				c.count++;
				c.apps.add(r.label);
				if (!c.last || r.created > c.last.created) c.last = { repo: r.repo, id: r.id, created: r.created };
				causes.set(ck, c);
			}
		}
	}
	const workflows = [...wf.values()]
		.map((w) => {
			const finished = w.ok + w.bad;
			return { ...w, total: w.ok + w.bad + w.cancelled, rate: finished ? Math.round((w.ok / finished) * 100) : null, avgMinutes: w.ok ? w.okMinutes / w.ok : null };
		})
		.sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101) || b.total - a.total);
	return {
		days,
		workflows,
		causes: [...causes.values()].map((c) => ({ ...c, apps: [...c.apps] })).sort((a, b) => b.count - a.count).slice(0, 8),
		machine: [...machine.values()].sort((a, b) => b.minutes - a.minutes),
		failedWithoutDetail: inWindow.filter((r) => state(r) === 'bad' && !r.fails).length
	};
}

// ---------- ready to release? ----------

/** How long GitHub may take to start tests after a change, and a build after a tag. */
const START_MINUTES = 15;

/**
 * Are there passed tests of exactly the newest change? Every counted workflow needs its own result, except one that
 * by its own file (startsOn) does not start for this change.
 * @param {any} r repo from the collector @param {any} head newest commit @param {number} now
 * @returns {{level: Level, label: string, text: string, unknown?: boolean}}
 */
function testsCheck(r, head, now) {
	const label = 'Testy';
	if (r.runsUnread || r.ci?.unread) return { level: 'warn', unknown: true, label, text: 'Nie udało się odczytać wyników testów z GitHuba, więc nie wiadomo, czy przeszły. Spróbuj za chwilę.' };
	const all = (r.workflows ?? []).filter((/** @type {any} */ w) => w.counted);
	if (!all.length) return { level: 'warn', unknown: true, label, text: 'Panel nie widzi testów na głównej gałęzi, więc nic nie potwierdza, że kod działa. Uruchom testy na stronie aplikacji. Jeśli to repozytorium ich nie ma, wydaj wersję na GitHubie.' };
	if (r.ci?.level === 'bad') return { level: 'bad', label, text: 'Testy na głównej gałęzi nie przechodzą. Najpierw trzeba je naprawić.' };
	if (r.ci?.level === 'run') return { level: 'run', label, text: 'Testy najnowszej zmiany jeszcze trwają albo nie ruszyły. Poczekaj na wynik.' };
	if (r.ci?.noMachine) return { level: 'run', label, text: 'Część testów nie ruszyła, bo GitHub nie miał wolnej maszyny. Nic się nie zepsuło. Uruchom je ponownie i poczekaj na wynik.' };
	if (r.ci?.level === 'warn') return { level: 'bad', label, text: 'Ostatnie testy zostały anulowane, więc nie wiadomo, czy wszystko działa. Uruchom je ponownie.' };
	if (!head) return { level: 'warn', unknown: true, label, text: 'Panel nie zna najnowszej zmiany w kodzie, więc nie wie, czy testy jej dotyczą.' };
	const passed = (/** @type {any} */ w) => { const x = w.result === undefined ? w.latest : w.result; return !!x && x.sha === head.sha && (x.conclusion === undefined || state(x) === 'ok'); };
	const done = all.filter(passed);
	// When nothing ran for this change, only a file that says "not for such changes" explains it.
	const missing = all.filter((/** @type {any} */ w) => !passed(w) && (w.starts !== 'some' && (w.starts !== 'never' || !done.length)));
	const young = !head.date || (now - new Date(head.date).getTime()) / 60000 <= START_MINUTES;
	if (!missing.length && done.length) return { level: 'ok', label, text: 'Testy najnowszej zmiany przeszły.' };
	if (young) return { level: 'run', label, text: 'Testy najnowszej zmiany jeszcze trwają albo nie ruszyły. Poczekaj na wynik.' };
	if (!missing.length) return { level: 'ok', label, text: 'Ostatnie testy przeszły. Dla najnowszej zmiany GitHub ich nie uruchamia, bo tak jest zapisane w pliku testów (np. zmienił się tylko opis).' };
	return { level: 'bad', label, text: `Testy najnowszej zmiany: przeszły ${done.length} z ${done.length + missing.length}. Brakuje: ${missing.map((/** @type {any} */ w) => w.name).join(', ')}. Uruchom je ręcznie na stronie aplikacji i poczekaj na wynik.` };
}

/** Does GitHub build this app's releases by itself? Seen by a workflow with that name or a run on a version tag. @param {any} r */
export const buildsReleases = (r) =>
	(r.workflows ?? []).some((/** @type {any} */ w) => /release|wydan/i.test(w.name) && !/notes|notatk/i.test(w.name)) || (r.history ?? r.runs ?? []).some((/** @type {any} */ x) => (r.tags ?? []).includes(x.branch));

/**
 * Can this app get a new version now? A short checklist in plain words.
 * The tag to create is the version already written in the code (the release workflow
 * builds the files from it), on the newest commit of the main branch.
 * @param {any} r repo from the collector (versions, ci, ahead, commits, runs, workflows, tags, notes, lastTag, versionIssues)
 * @returns {{ready: boolean, level: Level, title: string, text: string, checks: {level: Level, label: string, text: string, unknown?: boolean}[], tag: string|null, sha: string|null, shaShort: string|null}}
 */
export function releaseReadiness(r, now = Date.now()) {
	/** @type {{level: Level, label: string, text: string, unknown?: boolean}[]} */
	const checks = [];
	const code = r.versions?.code ? String(r.versions.code).replace(/^v/, '') : null;
	const published = (r.versions?.release ?? r.versions?.tag ?? '').replace(/^v/, '') || null;
	const prefix = r.lastTag && !/^v/.test(r.lastTag) ? '' : 'v';
	const tag = code ? prefix + code : null;
	const head = r.commits?.[0] ?? null;

	if (r.ahead > 0 || !published) checks.push({ level: 'ok', label: 'Są nowe zmiany', text: published ? `${r.ahead} ${plural(r.ahead, 'zmiana czeka', 'zmiany czekają', 'zmian czeka')} na wydanie.` : 'To będzie pierwsze wydanie.' });
	else checks.push({ level: 'info', label: 'Brak nowych zmian', text: 'Od ostatniego wydania nic się nie zmieniło, więc nie ma czego wydawać.' });

	if (!code) checks.push({ level: 'warn', label: 'Numer wersji w kodzie', text: 'Panel nie znalazł numeru wersji w kodzie, więc nie wie, jaki numer nadać.' });
	else if (published && compareVersions(code, published) <= 0) checks.push({ level: 'bad', label: 'Numer wersji w kodzie', text: `W kodzie jest ${code}, tyle samo co w wydanej wersji. Najpierw trzeba podbić numer w kodzie (propozycja: ${r.next?.version ?? '?'}).` });
	else checks.push({ level: 'ok', label: 'Numer wersji w kodzie', text: `W kodzie jest ${code}${published ? `, wyżej niż wydana ${published}` : ''}.` });

	const bumped = !!code && (!published || compareVersions(code, published) > 0);
	if (bumped && tag && (r.tags ?? []).includes(tag)) checks.push({ level: 'bad', label: 'Tag', text: `Tag ${tag} już istnieje. Ta wersja była już wydana albo jest w trakcie.` });

	checks.push(testsCheck(r, head, now));

	const unread = (r.errors ?? []).filter((/** @type {string} */ e) => /^(wydania|tagi|wersja|commity|porównanie):/.test(e));
	if (unread.length) checks.push({ level: 'warn', unknown: true, label: 'Dane z GitHuba', text: `Nie wszystko udało się odczytać (${unread.map((/** @type {string} */ e) => e.split(':')[0]).join(', ')}), więc ta lista może się mylić. Spróbuj za chwilę.` });
	if (r.notes === null && bumped) checks.push({ level: 'warn', unknown: true, label: 'Notatki wydania', text: 'Nie udało się sprawdzić, czy jest opis zmian. Spróbuj za chwilę.' });
	if (Array.isArray(r.notes) && tag && bumped) {
		if (r.notes.includes(`${tag}.md`)) checks.push({ level: 'ok', label: 'Notatki wydania', text: `Jest plik docs/releases/${tag}.md z opisem zmian.` });
		else checks.push({ level: 'bad', label: 'Notatki wydania', text: `Brakuje pliku docs/releases/${tag}.md z opisem zmian. Wydanie bez niego się nie zbuduje. Poproś Claude'a: „napisz notatki wydania ${tag}”.` });
	}

	if (!buildsReleases(r)) checks.push({ level: 'warn', label: 'Budowanie wydania', text: 'Panel nie widzi automatycznego budowania wydań. Po utworzeniu tagu pliki mogą się nie pojawić same.' });

	for (const i of r.versionIssues ?? []) if (i.level === 'warn' && /README/.test(i.text)) checks.push({ level: 'warn', label: 'README', text: i.text });

	// "unknown": something could not be checked, so it is neither a yes nor a no.
	const stops = checks.filter((c) => c.level === 'bad' || c.level === 'run' || c.unknown);
	const ready = !stops.length && !checks.some((c) => c.label === 'Brak nowych zmian') && !!code && !!head;
	const level = ready ? 'ok' : (/** @type {const} */ (['bad', 'run', 'warn'])).find((l) => stops.some((c) => c.level === l)) ?? 'info';
	const title = ready ? `Można wydawać ${tag}` : level === 'bad' ? 'Jeszcze nie, trzeba coś poprawić' : level === 'run' ? 'Jeszcze nie, czekamy na testy' : level === 'warn' ? 'Nie wiadomo, czy można wydawać' : 'Nie ma czego wydawać';
	const notes = checks.some((c) => c.label === 'Notatki wydania' && c.level === 'ok');
	const text = ready ? (notes ? 'Wszystko gotowe: testy zielone, numer podbity, opis zmian jest.' : 'Wszystko gotowe: testy zielone, numer podbity.') : stops.map((c) => c.text).join(' ') || checks[0].text;
	return { ready, level, title, text, checks, tag, sha: head?.full ?? null, shaShort: head?.sha ?? null };
}

// ---------- a release on its way ----------

/** File name without the version, so files of two releases can be compared. @param {string} name @param {string} tag */
const plainName = (name, tag) => name.split(tag.replace(/^v/, '')).join('{v}');

/**
 * Where a new version is now: tag, GitHub starting, build, release, files. A tag alone means none of the rest.
 * @param {any} r repo from the collector
 * @param {{ tag: string, at: number }|null} started the tag made in the panel, and when
 * @returns {{ tag: string, level: Level, title: string, text: string, url: string, done: boolean, steps: { label: string, level: Level|'wait' }[] }|null} null: nothing is on its way
 */
export function releaseProgress(r, started, now = Date.now()) {
	const newest = (r.tags ?? []).filter((/** @type {string} */ t) => parseVersion(t)).sort((/** @type {string} */ a, /** @type {string} */ b) => compareVersions(b, a))[0] ?? null;
	const mine = started && (!newest || compareVersions(started.tag, newest) >= 0) ? started : null;
	const tag = mine?.tag ?? newest;
	if (!tag) return null;
	const all = (r.releases ?? []).filter((/** @type {any} */ x) => parseVersion(x.tag));
	const rel = all.find((/** @type {any} */ x) => x.tag === tag && !x.draft), draft = all.find((/** @type {any} */ x) => x.tag === tag && x.draft);
	if (!mine && (rel || all.some((/** @type {any} */ x) => !x.draft && compareVersions(x.tag, tag) > 0))) return null;
	if (mine && rel && now - mine.at > 864e5) return null;
	const run = (r.runs ?? []).find((/** @type {any} */ x) => x.branch === tag || (mine && x.event === 'workflow_dispatch' && /release|wydan/i.test(x.name) && !/notes|notatk/i.test(x.name) && +new Date(x.created) >= mine.at));
	const st = run ? state(run) : null, builds = r.builds ?? buildsReleases(r);
	const home = r.info?.url ?? r.url, actions = `${home}/actions`;
	/** @type {{ label: string, level: Level|'wait' }[]} */
	const steps = [{ label: 'Tag utworzony', level: 'ok' }];
	/** @param {Level} level @param {string} title @param {string} text @param {string} url @param {boolean} [done] */
	const end = (level, title, text, url, done = false) => {
		const names = ['Tag utworzony', 'GitHub zaczął pracę', 'Pliki zbudowane', 'Wydanie opublikowane', 'Pliki sprawdzone'];
		for (let i = steps.length; i < names.length; i++) steps.push({ label: names[i], level: 'wait' });
		return { tag, level, title: `${tag}: ${title}`, text, url, done, steps };
	};
	if (!rel) {
		if (!run) {
			const waiting = builds && mine && now - mine.at < START_MINUTES * 60000;
			steps.push({ label: 'GitHub zaczął pracę', level: waiting ? 'run' : 'warn' });
			if (waiting) return end('run', 'czekam, aż GitHub zacznie', 'Tag jest już na GitHubie. Panel czeka, aż GitHub zacznie robić pliki wydania.', actions);
			if (!builds) return end('warn', 'opublikuj wydanie na GitHubie', 'Tag jest, ale to repozytorium samo nie buduje wydań. Wydanie trzeba dodać na GitHubie.', `${home}/releases`);
			return end('warn', 'GitHub nie zaczął budowania', 'Tag jest, ale panel nie widzi budowania tej wersji. Zajrzyj do Actions na GitHubie. Drugi raz tagu nie trzeba tworzyć.', actions);
		}
		steps.push({ label: 'GitHub zaczął pracę', level: 'ok' });
		if (st === 'run' || st === 'queued') {
			steps.push({ label: 'Pliki zbudowane', level: 'run' });
			return st === 'queued' ? end('run', 'czeka na maszynę GitHuba', 'GitHub przyjął zadanie i czeka na wolną maszynę.', run.url) : end('run', 'GitHub buduje pliki', 'Zwykle trwa to od 15 do 40 minut.', run.url);
		}
		if (st !== 'ok') {
			steps.push({ label: 'Pliki zbudowane', level: st === 'bad' ? 'bad' : 'warn' });
			return end(st === 'bad' ? 'bad' : 'warn', st === 'bad' ? 'budowanie się nie udało' : 'budowanie przerwano', 'Wydanie nie wyszło. Otwórz przebieg i uruchom ponownie nieudane zadania. Tag zostaje ten sam.', run.url);
		}
		steps.push({ label: 'Pliki zbudowane', level: 'ok' });
		const fresh = !draft && now - +new Date(run.updated ?? run.created) < 5 * 60000;
		steps.push({ label: 'Wydanie opublikowane', level: fresh ? 'run' : 'warn' });
		if (fresh) return end('run', 'czekam na wydanie', 'Budowanie skończone. Panel czeka, aż wydanie pojawi się na GitHubie.', `${home}/releases`);
		return draft ? end('warn', 'wydanie jest szkicem', 'Pliki są gotowe, ale wydania nikt jeszcze nie opublikował. Zrób to na GitHubie.', draft.url ?? `${home}/releases`) : end('warn', 'nie widać wydania', 'Budowanie skończone, ale na GitHubie nie ma wydania dla tego tagu.', `${home}/releases`);
	}
	const going = st === 'run' || st === 'queued';
	steps.push({ label: 'GitHub zaczął pracę', level: 'ok' }, { label: 'Pliki zbudowane', level: going ? 'run' : st === 'bad' ? 'bad' : 'ok' }, { label: 'Wydanie opublikowane', level: 'ok' });
	const files = rel.assets ?? [], before = all.find((/** @type {any} */ x) => x.tag !== tag && !x.draft);
	const have = new Set(files.map((/** @type {any} */ a) => plainName(a.name, tag)));
	const lost = (before?.assets ?? []).map((/** @type {any} */ a) => plainName(a.name, before.tag)).filter((/** @type {string} */ n) => !have.has(n)).map((/** @type {string} */ n) => n.replace('{v}', tag.replace(/^v/, '')));
	const empty = files.filter((/** @type {any} */ a) => !a.size || (a.state && a.state !== 'uploaded')).map((/** @type {any} */ a) => a.name);
	if (going) {
		steps.push({ label: 'Pliki sprawdzone', level: 'run' });
		return end('run', 'wydanie jest, dochodzą pliki', 'GitHub jeszcze pracuje. Panel sprawdzi pliki, gdy skończy.', run.url);
	}
	const wrong = [!files.length && (before?.assets?.length || builds) && 'Wydanie nie ma żadnych plików.', files.length && lost.length && `W porównaniu z ${before.tag} brakuje: ${lost.join(', ')}.`, empty.length && `Puste albo niedokończone: ${empty.join(', ')}.`].filter(Boolean).join(' ');
	steps.push({ label: 'Pliki sprawdzone', level: wrong ? 'warn' : 'ok' });
	if (wrong || st === 'bad') return end('warn', 'wydanie jest, ale sprawdź pliki', wrong || 'Część budowania się nie udała.', rel.url, true);
	return end('ok', 'wydanie gotowe', files.length ? `Opublikowane, plików: ${files.length}.${before ? ` Są te same rodzaje plików co w ${before.tag}.` : ''}` : 'Opublikowane, bez plików do pobrania.', rel.url, true);
}
