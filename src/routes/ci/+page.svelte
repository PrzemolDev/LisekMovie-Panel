<script>
	import Help from '#lib/components/Help.svelte';
	import Status from '#lib/components/Status.svelte';
	import CiChart from '#lib/components/CiChart.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import StatCard from '#lib/components/StatCard.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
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
	const verdict = $derived(
		failing.length
			? { level: 'bad', title: `Testy nie przechodzą w ${failing.length} z ${data.repoCi.length} aplikacji`, text: failing.map((/** @type {any} */ r) => `${r.label}: ${r.title.toLowerCase()}`).join(' · ') }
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
	const EVENT = /** @type {Record<string,string>} */ ({ push: 'nowa zmiana', pull_request: 'pull request', workflow_dispatch: 'ręcznie', schedule: 'harmonogram', release: 'wydanie' });
</script>

<svelte:head><title>Testy (CI) · LisekMovie Panel</title></svelte:head>

<p class="lede">CI to automatyczne testy i budowanie programu po każdej zmianie kodu. <b>Anulowane</b> nie znaczy „zepsute”: zwykle GitHub nie miał wolnej maszyny albo przyszła nowsza zmiana.</p>
<Verdict hero v={verdict}>{#if failing.length}<a class="btn primary" href="/app/{failing[0].full_name}">Zobacz przyczynę</a>{/if}</Verdict>

<section class="section">
	<div class="grid-4">
		<StatCard c={{ label: 'Udane (ostatnie)', value: `${pct(data.stats.ok)}%`, tone: 'ok', spark: data.daily.slice(-14).map((/** @type {any} */ d) => d.rate), note: `${data.stats.ok} z ${data.stats.total} zakończonych`, help: 'Procent ostatnich zakończonych uruchomień (wszystkie aplikacje), które przeszły.' }} />
		<StatCard c={{ label: 'Prawdziwe błędy', value: String(data.stats.bad), tone: 'bad', level: data.stats.bad ? 'bad' : 'ok', spark: data.daily.slice(-14).map((/** @type {any} */ d) => d.bad), note: 'testy albo budowanie się nie udały', help: 'To trzeba naprawić w kodzie (albo ponowić, jeśli to problem sieci).' }} />
		<StatCard c={{ label: 'Anulowane przez GitHuba', value: String(data.stats.cancelledGithub), tone: 'warn', spark: data.daily.slice(-14).map((/** @type {any} */ d) => d.cancelled), note: 'to nie są błędy w programie', help: 'GitHub nie dał maszyny (najczęściej macOS ARM) albo przerwał stare testy, bo przyszła nowsza zmiana.' }} />
		<StatCard c={{ label: 'Trwa teraz', value: String(data.stats.running), tone: 'run', level: data.stats.running ? 'run' : undefined, note: data.stats.running ? 'panel sam pokaże wynik' : 'nic nie czeka' }} />
	</div>
</section>

<section class="section">
	<div class="filters">
		<select bind:value={repo} aria-label="Aplikacja"><option value="">Wszystkie aplikacje</option>{#each data.repos as r}<option value={r.full_name}>{r.label}</option>{/each}</select>
		<select bind:value={st} aria-label="Wynik">
			<option value="">Każdy wynik</option><option value="ok">Sukces</option><option value="bad">Błąd</option><option value="cancelled">Anulowane</option><option value="cancelled-github">Anulowane przez GitHuba</option><option value="run">W trakcie</option><option value="queued">W kolejce</option><option value="skipped">Pominięte</option>
		</select>
		<select bind:value={br} aria-label="Gałąź"><option value="">Każda gałąź i tag</option><option value="main">Tylko główna gałąź</option><option value="tag">Tylko wydania (tagi)</option></select>
		<input type="search" bind:value={q} placeholder="Szukaj: test, zmiana, autor…" aria-label="Szukaj" />
	</div>

	<CiChart runs={chartRuns} />

	<details class="card statsbox" open={adv}>
		<summary><b>Statystyki z ostatnich {data.ciStats.days} dni</b> <Help text="Podsumowanie testów: które często się psują, ile trwają i co najczęściej je psuje. Liczone z ostatnich uruchomień, które panel widzi (do 50 na aplikację)." /></summary>

		<h3>Najczęstsze przyczyny błędów <Help text="Kroki, na których testy padały najczęściej. „Ponów” znaczy, że to zwykle chwilowy problem GitHuba lub sieci. „Kod” znaczy, że trzeba poprawić program." /></h3>
		{#if data.ciStats.causes.length}
			<ol class="causes">
				{#each data.ciStats.causes as c}
					<li>
						<div><b>{c.what}</b> <span class="small mute">· {c.count}× · {c.apps.join(', ')}</span></div>
						<div class="small">{c.text}</div>
						<div class="small"><span class="tag {c.fix === 'retry' ? 'lvl-warn' : 'lvl-bad'}">{c.fix === 'retry' ? 'zwykle wystarczy ponowić' : 'trzeba poprawić kod'}</span> · <a href="/run/{c.last.repo}/{c.last.id}">ostatni raz {ago(c.last.created)}</a></div>
					</li>
				{/each}
			</ol>
		{:else}
			<p class="mute"><Icon name="ok" size={16} /> Brak prawdziwych błędów w tym czasie{data.ciStats.failedWithoutDetail ? ' (szczegóły części błędów jeszcze się wczytują)' : ''}.</p>
		{/if}

		<h3>Skuteczność i czas każdego testu <Help text="Skuteczność: ile zakończonych uruchomień przeszło (anulowanych nie liczymy, bo to nie błędy). Średni czas: ile zwykle trwa udane uruchomienie." /></h3>
		<div class="scroll">
			<table class="stack">
				<thead><tr><th>Test (workflow)</th><th>Aplikacja</th><th>Skuteczność</th><th>Średni czas</th><th>Uruchomień</th><th>Ostatni błąd</th></tr></thead>
				<tbody>
					{#each wfStats as w (w.repo + w.name)}
						<tr>
							<td>{w.name}</td>
							<td>{w.label}</td>
							<td><span class="rate lvl-{rateLvl(w.rate)}"><i style="width:{w.rate ?? 0}%"></i></span> {w.rate == null ? '–' : w.rate + '%'}</td>
							<td>{mins(w.avgMinutes)}</td>
							<td>{w.total}{#if w.cancelled}<span class="small mute">&nbsp;({w.cancelled} anul.)</span>{/if}</td>
							<td>{#if w.lastBad}<a href="/run/{w.repo}/{w.lastBad.id}">{ago(w.lastBad.created)}</a>{:else}<span class="mute">brak</span>{/if}</td>
						</tr>
					{:else}
						<tr><td colspan="6" class="mute">Brak zakończonych uruchomień w tym czasie.</td></tr>
					{/each}
				</tbody>
			</table>
		</div>

		<h3>Czas pracy maszyn GitHuba <Help text="Łączny czas trwania testów w każdej aplikacji (od startu do końca). GitHub liczy minuty osobno dla każdej maszyny, więc jego licznik będzie wyższy. Publiczne repozytoria mają minuty za darmo, więc to tylko informacja, nie koszt." /></h3>
		<div class="machine">
			{#each machine as m (m.repo)}
				<div class="mrow"><span>{m.label}</span><span class="bar"><i style="width:{(m.minutes / machineMax) * 100}%"></i></span><span class="small">{mins(m.minutes)} · {m.runs} uruch.</span></div>
			{/each}
		</div>
	</details>

	<div class="card runs">
		<header class="rh"><h2>Uruchomienia</h2><span class="mute small">{sorted.length} {sorted.length === 1 ? 'wynik' : 'wyników'}</span></header>
		<div class="scroll tbl">
			<table class="stack">
				<thead><tr>
					<th aria-sort={ariaSort('state')}><button class="sort" onclick={() => sort('state')}>Wynik<Icon name={sortBy === 'state' ? (desc ? 'down' : 'up') : 'sort'} size={13} /></button></th>
					<th aria-sort={ariaSort('label')}><button class="sort" onclick={() => sort('label')}>Aplikacja i zmiana<Icon name={sortBy === 'label' ? (desc ? 'down' : 'up') : 'sort'} size={13} /></button></th>
					<th>Test</th>
					{#if adv}<th>Gałąź / tag</th><th>Kto / co</th>{/if}
					<th aria-sort={ariaSort('created')} class="r"><button class="sort" onclick={() => sort('created')}>Kiedy<Icon name={sortBy === 'created' ? (desc ? 'down' : 'up') : 'sort'} size={13} /></button></th>
					<th aria-sort={ariaSort('dur')} class="r"><button class="sort" onclick={() => sort('dur')}>Czas<Icon name={sortBy === 'dur' ? (desc ? 'down' : 'up') : 'sort'} size={13} /></button></th>
					{#if adv}<th class="r">W kolejce</th>{/if}
				</tr></thead>
				<tbody>
					{#each sorted.slice(pageNo * PER, pageNo * PER + PER) as r (r.id)}
						<tr>
							<td><Status s={r.state} />{#if r.cause}<div class="cause small">{r.cause.cause === 'superseded' ? 'zastąpione nowszym' : r.cause.cause === 'github' ? 'brak maszyny GitHuba' : 'zatrzymane'} <Help text={r.cause.text} /></div>{/if}</td>
							<td><b class="app">{r.label}</b><div class="small chg">{#if adv}<code>{r.sha}</code> {/if}{r.title}</div></td>
							<td><a href="/run/{r.repo}/{r.id}">{r.name}</a><Help text={WORKFLOW_HELP(r.name)} />{#if r.attempt > 1}<span class="small mute"> (próba {r.attempt})</span>{/if}</td>
							{#if adv}<td>{r.isMain ? 'główna' : r.branch}{#if r.isTag} <span class="small mute">wydanie</span>{/if}</td><td class="small">{EVENT[r.event] ?? r.event}{r.actor ? ` · ${r.actor}` : ''}</td>{/if}
							<td class="r mute" title={when(r.created)}>{ago(r.created)}</td>
							<td class="r">{dur(r.started, r.state === 'run' || r.state === 'queued' ? null : r.updated)}</td>
							{#if adv}<td class="r">{r.queued >= 1 ? Math.round(r.queued) + ' min' : '< 1 min'}</td>{/if}
						</tr>
					{:else}
						<tr><td colspan="8"><div class="empty"><Icon name="filter" size={20} />Brak uruchomień dla tych filtrów. <button class="ghost" onclick={() => { repo = ''; st = ''; br = ''; q = ''; }}>Wyczyść filtry</button></div></td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if sorted.length > PER}
			<footer class="pg">
				<span class="mute small">Pokazano {pageNo * PER + 1}–{Math.min(sorted.length, pageNo * PER + PER)} z {sorted.length}</span>
				<button onclick={() => (pageNo = Math.max(0, pageNo - 1))} disabled={pageNo === 0}>Poprzednie</button>
				<button onclick={() => (pageNo = Math.min(pages - 1, pageNo + 1))} disabled={pageNo >= pages - 1}>Następne</button>
			</footer>
		{/if}
	</div>

</section>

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
	@media (max-width: 640px) { .r { text-align: left; } }
</style>
