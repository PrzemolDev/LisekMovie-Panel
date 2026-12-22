<script>
	import { useTr } from '#lib/i18n.js';
	import Help from '#lib/components/Help.svelte';
	import Status from '#lib/components/Status.svelte';
	import CiChart from '#lib/components/CiChart.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import StatCard from '#lib/components/StatCard.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Bars from '#lib/components/look/Bars.svelte';
	import CheckNow from '#lib/components/look/CheckNow.svelte';
	import Facts from '#lib/components/look/Facts.svelte';
	import Head from '#lib/components/look/Head.svelte';
	import Metrics from '#lib/components/look/Metrics.svelte';
	import Trend from '#lib/components/look/Trend.svelte';
	import { ago, dur, plural, when } from '#lib/format.js';
	import { WORKFLOW_HELP } from '#lib/glossary.js';

	/** @type {{ data: any }} */
	let { data } = $props();
	const adv = $derived(data.mode === 'advanced');
	let repo = $state('');
	let st = $state('');
	let br = $state('');
	let q = $state('');
	const PER = 50;
	let pageNo = $state(0);
	/** @type {'created'|'label'|'state'|'dur'} */
	let sortBy = $state('created');
	let desc = $state(true);
	$effect(() => { repo = data.initialRepo; });
	$effect(() => {
		repo; st; br; q;
		pageNo = 0;
	});
	const ms = (/** @type {any} */ r) => (r.started ? (r.state === 'run' || r.state === 'queued' ? Date.now() : +new Date(r.updated)) - +new Date(r.started) : 0);
	const ORDER = { bad: 0, cancelled: 1, run: 2, queued: 3, ok: 4, skipped: 5 };
	/** @param {'created'|'label'|'state'|'dur'} k */
	function sort(k) {
		if (sortBy === k) desc = !desc;
		else { sortBy = k; desc = k === 'created' || k === 'dur'; }
	}
	const ariaSort = (/** @type {string} */ k) => (sortBy === k ? (desc ? 'descending' : 'ascending') : 'none');

	const rows = $derived(data.runs.filter((/** @type {any} */ r) => {
		if (repo && r.repo !== repo) return false;
		if (st === 'cancelled-github' ? !(r.state === 'cancelled' && r.cause?.cause !== 'manual') : st && r.state !== st) return false;
		if (br === 'main' && !r.isMain) return false;
		if (br === 'tag' && !r.isTag) return false;
		if (q && !`${r.name} ${r.title} ${r.sha} ${r.actor} ${r.branch} ${r.label}`.toLowerCase().includes(q.toLowerCase())) return false;
		return true;
	}));
	const sorted = $derived.by(() => {
		const f = { created: (/** @type {any} */ r) => +new Date(r.created), label: (/** @type {any} */ r) => r.label, state: (/** @type {any} */ r) => ORDER[/** @type {keyof typeof ORDER} */ (r.state)] ?? 9, dur: ms }[sortBy];
		return [...rows].sort((a, b) => { const x = f(a), y = f(b); return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1); });
	});
	const pages = $derived(Math.max(1, Math.ceil(sorted.length / PER)));
	const failing = $derived(data.repoCi.filter((/** @type {any} */ r) => r.level === 'bad'));
	const unfinished = $derived(data.repoCi.filter((/** @type {any} */ r) => r.level === 'warn'));
	const verdict = $derived(
		failing.length
			? { level: 'bad', title: `Testy nie przechodzą w ${failing.length} z ${data.repoCi.length} aplikacji`, text: failing.map((/** @type {any} */ r) => `${r.label}: ${r.title.toLowerCase()}`).join(' · ') }
			: unfinished.length
				? { level: 'warn', title: `Testy niedokończone w ${unfinished.length} z ${data.repoCi.length} aplikacji`, text: `${unfinished.map((/** @type {any} */ r) => r.label).join(', ')}: nic się nie zepsuło, wystarczy uruchomić testy ponownie.` }
			: data.stats.running
				? { level: 'run', title: 'Testy przechodzą, część właśnie trwa', text: `${data.stats.running} ${plural(data.stats.running, 'uruchomienie trwa', 'uruchomienia trwają', 'uruchomień trwa')} teraz. Panel sam pokaże wynik.` }
				: { level: 'ok', title: 'Testy przechodzą we wszystkich aplikacjach', text: 'Ostatnie automatyczne testy na głównych gałęziach przeszły. Nic nie musisz robić.' }
	);
	const chartRuns = $derived(data.runs.filter((/** @type {any} */ r) => (!repo || r.repo === repo) && (br !== 'main' || r.isMain) && (br !== 'tag' || r.isTag)));
	const pct = (/** @type {number} */ n) => (data.stats.total ? Math.round((n / data.stats.total) * 100) : 0);
	const wfStats = $derived(data.ciStats.workflows.filter((/** @type {any} */ w) => !repo || w.repo === repo));
	const machine = $derived(data.ciStats.machine.filter((/** @type {any} */ m) => !repo || m.repo === repo));
	const machineMax = $derived(Math.max(1, ...data.ciStats.machine.map((/** @type {any} */ m) => m.minutes)));
	const mins = (/** @type {number|null} */ m) => (m == null ? '–' : m < 1 ? '< 1 min' : m < 60 ? Math.round(m) + ' min' : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`);
	const rateLvl = (/** @type {number|null} */ r) => (r == null ? 'mute' : r >= 90 ? 'ok' : r >= 60 ? 'warn' : 'bad');
	// Modern look: the last 14 days in numbers, and which of them the chart shows.
	let metric = $state('all');
	const CHART = /** @type {Record<string, string>} */ ({ bad: 'Prawdziwe błędy dzień po dniu', cancelled: 'Anulowane dzień po dniu', avg: 'Średni czas testów dzień po dniu', wait: 'Czekanie na maszynę dzień po dniu' });
	const days14 = $derived(data.daily.slice(-14));
	const week = $derived.by(() => {
		const sum = (/** @type {string} */ k) => days14.reduce((/** @type {number} */ n, /** @type {any} */ d) => n + d[k], 0);
		const ok = sum('ok'), bad = sum('bad'), cancelled = sum('cancelled'), all = ok + bad + cancelled;
		return { ok, bad, cancelled, rate: ok + bad ? Math.round((ok / (ok + bad)) * 100) : null, avg: ok ? sum('minutes') / ok : null, wait: all ? sum('waited') / all : null };
	});
	const mmss = (/** @type {number} */ m) => (m >= 1 ? `${Math.floor(m)} min ${Math.round((m % 1) * 60)} s` : `${Math.round(m * 60)} s`);
	const EVENT = /** @type {Record<string,string>} */ ({ push: 'nowa zmiana', pull_request: 'pull request', workflow_dispatch: 'ręcznie', schedule: 'harmonogram', release: 'wydanie' });
	const tr = useTr();
</script>

<svelte:head><title>{tr("Testy (CI) · LisekMovie Panel")}</title></svelte:head>

{#snippet filters()}
	<div class="filters">
		<select bind:value={repo} aria-label={tr("Aplikacja")}><option value="">{tr("Wszystkie aplikacje")}</option>{#each data.repos as r}<option value={r.full_name}>{tr(r.label)}</option>{/each}</select>
		<select bind:value={st} aria-label={tr("Wynik")}>
			<option value="">{tr("Każdy wynik")}</option><option value="ok">{tr("Sukces")}</option><option value="bad">{tr("Błąd")}</option><option value="cancelled">{tr("Anulowane")}</option><option value="cancelled-github">{tr("Anulowane przez GitHuba")}</option><option value="run">{tr("W trakcie")}</option><option value="queued">{tr("W kolejce")}</option><option value="skipped">{tr("Pominięte")}</option>
		</select>
		<select bind:value={br} aria-label={tr("Gałąź")}><option value="">{tr("Każda gałąź i tag")}</option><option value="main">{tr("Tylko główna gałąź")}</option><option value="tag">{tr("Tylko wydania (tagi)")}</option></select>
		<input type="search" bind:value={q} placeholder={tr("Szukaj: test, zmiana, autor…")} aria-label={tr("Szukaj")} />
	</div>
{/snippet}

{#snippet causes()}
	{#if data.ciStats.causes.length}
			<ol class="causes">
				{#each data.ciStats.causes as c}
					<li>
						<div><b>{tr(c.what)}</b> <span class="small mute">· {tr(c.count)}× · {tr(c.apps.join(', '))}</span></div>
						<div class="small">{tr(c.text)}</div>
						<div class="small"><span class="tag {c.fix === 'retry' ? 'lvl-warn' : 'lvl-bad'}">{tr(c.fix === 'retry' ? 'zwykle wystarczy ponowić' : 'trzeba poprawić kod')}</span> · <a href="/run/{c.last.repo}/{c.last.id}">{tr("ostatni raz")} {tr(ago(c.last.created))}</a></div>
					</li>
				{/each}
			</ol>
		{:else}
			<p class="mute"><Icon name="ok" size={16} /> {tr("Brak prawdziwych błędów w tym czasie")}{tr(data.ciStats.failedWithoutDetail ? ' (szczegóły części błędów jeszcze się wczytują)' : '')}.</p>
		{/if}
{/snippet}

{#snippet wfTable()}
	<div class="scroll">
			<table class="stack">
				<thead><tr><th>{tr("Test (workflow)")}</th><th>{tr("Aplikacja")}</th><th>{tr("Skuteczność")}</th><th>{tr("Średni czas")}</th><th>{tr("Uruchomień")}</th><th>{tr("Ostatni błąd")}</th></tr></thead>
				<tbody>
					{#each wfStats as w (w.repo + w.name)}
						<tr>
							<td>{tr(w.name)}</td>
							<td>{tr(w.label)}</td>
							<td><span class="rate lvl-{rateLvl(w.rate)}"><i style="width:{w.rate ?? 0}%"></i></span> {tr(w.rate == null ? '–' : w.rate + '%')}</td>
							<td>{tr(mins(w.avgMinutes))}</td>
							<td>{tr(w.total)}{#if w.cancelled}<span class="small mute">&nbsp;({tr(w.cancelled)} {tr("anul.)")}</span>{/if}</td>
							<td>{#if w.lastBad}<a href="/run/{w.repo}/{w.lastBad.id}">{tr(ago(w.lastBad.created))}</a>{:else}<span class="mute">{tr("brak")}</span>{/if}</td>
						</tr>
					{:else}
						<tr><td colspan="6" class="mute">{tr("Brak zakończonych uruchomień w tym czasie.")}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
{/snippet}

{#snippet machineRows()}
	<div class="machine">
			{#each machine as m (m.repo)}
				<div class="mrow"><span>{tr(m.label)}</span><span class="bar"><i style="width:{(m.minutes / machineMax) * 100}%"></i></span><span class="small">{tr(mins(m.minutes))} · {tr(m.runs)} {tr("uruch.")}</span></div>
			{/each}
		</div>
{/snippet}

{#snippet runsCard()}
	<div class="card runs">
		<header class="rh"><h2>{tr("Uruchomienia")}</h2><span class="mute small">{tr(sorted.length)} {tr(sorted.length === 1 ? 'wynik' : 'wyników')}</span></header>
		<div class="scroll tbl">
			<table class="stack">
				<thead><tr>
					<th aria-sort={ariaSort('state')}><button class="sort" onclick={() => sort('state')}>{tr("Wynik")}<Icon name={sortBy === 'state' ? (desc ? 'down' : 'up') : 'sort'} size={13} /></button></th>
					<th aria-sort={ariaSort('label')}><button class="sort" onclick={() => sort('label')}>{tr("Aplikacja i zmiana")}<Icon name={sortBy === 'label' ? (desc ? 'down' : 'up') : 'sort'} size={13} /></button></th>
					<th>{tr("Test")}</th>
					{#if adv}<th>{tr("Gałąź / tag")}</th><th>{tr("Kto / co")}</th>{/if}
					<th aria-sort={ariaSort('created')} class="r"><button class="sort" onclick={() => sort('created')}>{tr("Kiedy")}<Icon name={sortBy === 'created' ? (desc ? 'down' : 'up') : 'sort'} size={13} /></button></th>
					<th aria-sort={ariaSort('dur')} class="r"><button class="sort" onclick={() => sort('dur')}>{tr("Czas")}<Icon name={sortBy === 'dur' ? (desc ? 'down' : 'up') : 'sort'} size={13} /></button></th>
					{#if adv}<th class="r">{tr("W kolejce")}</th>{/if}
				</tr></thead>
				<tbody>
					{#each sorted.slice(pageNo * PER, pageNo * PER + PER) as r (r.id)}
						<tr>
							<td><Status s={r.state} />{#if r.cause}<div class="cause small">{tr(r.cause.cause === 'superseded' ? 'zastąpione nowszym' : r.cause.cause === 'github' ? 'brak maszyny GitHuba' : 'zatrzymane')} <Help text={r.cause.text} /></div>{/if}</td>
							<td><b class="app">{tr(r.label)}</b><div class="small chg">{#if adv}<code>{tr(r.sha)}</code> {/if}{tr(r.title)}</div></td>
							<td><a href="/run/{r.repo}/{r.id}">{tr(r.name)}</a><Help text={WORKFLOW_HELP(r.name)} />{#if r.attempt > 1}<span class="small mute"> {tr("(próba")} {tr(r.attempt)})</span>{/if}</td>
							{#if adv}<td>{tr(r.isMain ? 'główna' : r.branch)}{#if r.isTag} <span class="small mute">{tr("wydanie")}</span>{/if}</td><td class="small">{tr(EVENT[r.event] ?? r.event)}{tr(r.actor ? ` · ${r.actor}` : '')}</td>{/if}
							<td class="r mute" title={tr(when(r.created))}>{tr(ago(r.created))}</td>
							<td class="r">{tr(dur(r.started, r.state === 'run' || r.state === 'queued' ? null : r.updated))}</td>
							{#if adv}<td class="r">{tr(r.queued >= 1 ? Math.round(r.queued) + ' min' : '< 1 min')}</td>{/if}
						</tr>
					{:else}
						<tr><td colspan="8"><div class="empty"><Icon name="filter" size={20} />{tr("Brak uruchomień dla tych filtrów.")} <button class="ghost" onclick={() => { repo = ''; st = ''; br = ''; q = ''; }}>{tr("Wyczyść filtry")}</button></div></td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if sorted.length > PER}
			<footer class="pg">
				<span class="mute small">{tr("Pokazano")} {tr(pageNo * PER + 1)}–{tr(Math.min(sorted.length, pageNo * PER + PER))} {tr("z")} {tr(sorted.length)}</span>
				<button onclick={() => (pageNo = Math.max(0, pageNo - 1))} disabled={pageNo === 0}>{tr("Poprzednie")}</button>
				<button onclick={() => (pageNo = Math.min(pages - 1, pageNo + 1))} disabled={pageNo >= pages - 1}>{tr("Następne")}</button>
			</footer>
		{/if}
	</div>
{/snippet}

{#if data.look === 'classic'}
	<p class="lede">{tr("CI to automatyczne testy i budowanie programu po każdej zmianie kodu.")} <b>{tr("Anulowane")}</b> {tr("nie znaczy „zepsute”: zwykle GitHub nie miał wolnej maszyny albo przyszła nowsza zmiana.")}</p>
	<Verdict hero v={verdict}>{#if failing.length || unfinished.length}<a class="btn primary" href="/app/{(failing[0] ?? unfinished[0]).full_name}">{tr("Zobacz przyczynę")}</a>{/if}</Verdict>

	<section class="section">
		<div class="grid-4">
			<StatCard c={{ label: 'Udane (ostatnie)', value: `${pct(data.stats.ok)}%`, tone: 'ok', spark: data.daily.slice(-14).map((/** @type {any} */ d) => d.rate), note: `${data.stats.ok} z ${data.stats.total} zakończonych`, help: 'Procent ostatnich zakończonych uruchomień (wszystkie aplikacje), które przeszły.' }} />
			<StatCard c={{ label: 'Prawdziwe błędy', value: String(data.stats.bad), tone: 'bad', level: data.stats.bad ? 'bad' : 'ok', spark: data.daily.slice(-14).map((/** @type {any} */ d) => d.bad), note: 'testy albo budowanie się nie udały', help: 'To trzeba naprawić w kodzie (albo ponowić, jeśli to problem sieci).' }} />
			<StatCard c={{ label: 'Anulowane przez GitHuba', value: String(data.stats.cancelledGithub), tone: 'warn', spark: data.daily.slice(-14).map((/** @type {any} */ d) => d.cancelled), note: 'to nie są błędy w programie', help: 'GitHub nie dał maszyny (najczęściej macOS ARM) albo przerwał stare testy, bo przyszła nowsza zmiana.' }} />
			<StatCard c={{ label: 'Trwa teraz', value: String(data.stats.running), tone: 'run', level: data.stats.running ? 'run' : undefined, note: data.stats.running ? 'panel sam pokaże wynik' : 'nic nie czeka' }} />
		</div>
	</section>

	<section class="section">
		{@render filters()}

		<CiChart runs={chartRuns} />

		<details class="card statsbox" open={adv}>
			<summary><b>{tr("Statystyki z ostatnich")} {tr(data.ciStats.days)} {tr("dni")}</b> <Help text="Podsumowanie testów: które często się psują, ile trwają i co najczęściej je psuje. Liczone z ostatnich uruchomień, które panel widzi (do 50 na aplikację)." /></summary>

			<h3>{tr("Najczęstsze przyczyny błędów")} <Help text="Kroki, na których testy padały najczęściej. „Ponów” znaczy, że to zwykle chwilowy problem GitHuba lub sieci. „Kod” znaczy, że trzeba poprawić program." /></h3>
			{@render causes()}

			<h3>{tr("Skuteczność i czas każdego testu")} <Help text="Skuteczność: ile zakończonych uruchomień przeszło (anulowanych nie liczymy, bo to nie błędy). Średni czas: ile zwykle trwa udane uruchomienie." /></h3>
			{@render wfTable()}

			<h3>{tr("Czas pracy maszyn GitHuba")} <Help text="Łączny czas trwania testów w każdej aplikacji (od startu do końca). GitHub liczy minuty osobno dla każdej maszyny, więc jego licznik będzie wyższy. Publiczne repozytoria mają minuty za darmo, więc to tylko informacja, nie koszt." /></h3>
			{@render machineRows()}
		</details>

		{@render runsCard()}

	</section>
{:else}
	<div class="lk">
		<Head title="Testy (CI)" text="Automatyczne sprawdzanie każdej zmiany w kodzie." help="CI to automatyczne testy i budowanie programu po każdej zmianie kodu. „Anulowane” nie znaczy „zepsute”: zwykle GitHub nie miał wolnej maszyny albo przyszła nowsza zmiana."><CheckNow /></Head>
		<Facts items={[
			['ok', 'Udane (ostatnie)', `${data.stats.ok} z ${data.stats.total}`, 'ok'],
			['bad', 'Prawdziwe błędy', data.stats.bad, data.stats.bad ? 'bad' : 'ok'],
			['spinner', 'Trwa teraz', data.stats.running, 'run']
		]} />
		<Verdict hero v={verdict}>{#if failing.length || unfinished.length}<a class="btn primary" href="/app/{(failing[0] ?? unfinished[0]).full_name}">{tr("Zobacz przyczynę")}</a>{/if}</Verdict>

		<div class="lk-h"><h2>{tr("Ostatnie 14 dni")}</h2></div>
		<Metrics bind:selected={metric} items={[
			{ id: 'all', pick: true, icon: 'ok', level: 'ok', label: 'Udane', value: week.rate == null ? '—' : `${week.rate}%`, note: `${week.ok} z ${week.ok + week.bad} bez anulowanych` },
			{ id: 'bad', pick: true, icon: 'bad', level: 'bad', label: 'Prawdziwe błędy', value: String(week.bad), note: 'testy albo budowanie' },
			{ id: 'cancelled', pick: true, icon: 'ban', level: 'warn', label: 'Anulowane', value: String(week.cancelled), note: 'to nie są błędy w programie' },
			{ id: 'avg', pick: true, icon: 'clock', label: 'Średni czas', value: week.avg == null ? '—' : mmss(week.avg), note: 'udanego uruchomienia' },
			{ id: 'wait', pick: true, icon: 'queued', level: 'run', label: 'Czekanie w kolejce', value: week.wait == null ? '—' : mmss(week.wait), note: 'na wolną maszynę' }
		]} />
		<div class="lk-split">
			{#if metric === 'all'}
				<CiChart runs={data.runs} />
			{:else}
				<Trend title={CHART[metric]} points={days14.map((/** @type {any} */ d) => ({ t: d.t, v: d[metric] }))} fmt={metric === 'avg' || metric === 'wait' ? mmss : String} level={{ bad: 'bad', cancelled: 'warn', wait: 'run' }[metric]} from0={metric !== 'avg'} />
			{/if}
			<section class="card lk-card">
				<div class="lk-t"><Icon name="wrench" /><h3>{tr("Dlaczego się nie udaje")}</h3><Help text="Kroki, na których testy padały najczęściej. „Ponów” znaczy, że to zwykle chwilowy problem GitHuba lub sieci. „Kod” znaczy, że trzeba poprawić program." /></div>
				{#if data.ciStats.causes.length}
					<Bars rows={data.ciStats.causes.slice(0, 5).map((/** @type {any} */ c) => ({ label: c.what, value: String(c.count), n: c.count, level: c.fix === 'retry' ? 'warn' : 'bad', href: `/run/${c.last.repo}/${c.last.id}`, note: c.fix === 'retry' ? 'zwykle wystarczy ponowić' : 'trzeba poprawić kod' }))} />
					<details><summary class="small">{tr("Co to znaczy i co zrobić")}</summary>{@render causes()}</details>
				{:else}{@render causes()}{/if}
			</section>
		</div>

		<details class="card statsbox" open={adv}>
			<summary>{tr("Skuteczność i czas każdego testu")}</summary>
			{@render wfTable()}
			<h3>{tr("Czas pracy maszyn GitHuba")} <Help text="Łączny czas trwania testów w każdej aplikacji (od startu do końca). GitHub liczy minuty osobno dla każdej maszyny, więc jego licznik będzie wyższy. Publiczne repozytoria mają minuty za darmo, więc to tylko informacja, nie koszt." /></h3>
			{@render machineRows()}
		</details>
		<div class="bare">{@render filters()}</div>
		{@render runsCard()}
	</div>
{/if}

<style>
	.filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; margin-bottom: var(--gap); }
	.cause { color: var(--warn-ink); margin-top: 4px; }
	td a { color: var(--ink); font-weight: 500; }
	.app { font-weight: 600; }
	.chg { color: var(--ink-2); }
	.r { text-align: right; white-space: nowrap; }
	th.r .sort { justify-content: flex-end; }
	.runs { padding: 0; overflow: hidden; }
	.rh { display: flex; align-items: center; gap: 10px; padding: var(--pad) var(--pad) 10px; }
	.rh h2 { font-size: var(--t-md); font-weight: 600; flex: 1; }
	.tbl { max-height: 70vh; overflow: auto; }
	.pg { display: flex; align-items: center; gap: 8px; padding: 12px var(--pad); border-top: 1px solid var(--line); }
	.pg span { flex: 1; }
	.empty { display: flex; align-items: center; gap: 10px; padding: 18px 0; color: var(--ink-2); }
	.statsbox { margin: var(--gap) 0; }
	.statsbox summary { cursor: pointer; }
	.statsbox h3 { font-size: var(--t-md); margin: 18px 0 8px; }
	.causes { margin: 0; padding-left: 22px; display: grid; gap: 10px; }
	.tag { color: var(--ci); font-weight: 600; }
	.rate { display: inline-block; width: 60px; height: 8px; border-radius: 4px; background: var(--surface-3); vertical-align: middle; overflow: hidden; }
	.rate i { display: block; height: 100%; background: var(--c, var(--ink-3)); border-radius: 4px; }
	.machine { display: grid; gap: 6px; }
	.mrow { display: grid; grid-template-columns: minmax(90px, 160px) 1fr auto; gap: 10px; align-items: center; }
	.bar { height: 10px; background: var(--surface-3); border-radius: 5px; overflow: hidden; }
	.bar i { display: block; height: 100%; background: var(--gold); border-radius: 5px; }
	.lk .statsbox, .bare > :global(.filters), .lk :global(.chart) { margin: 0; }
	.lk .statsbox .scroll { margin-top: 10px; }
	.lk .causes { margin-top: 10px; }
	@media (max-width: 640px) { .r { text-align: left; } }
</style>
