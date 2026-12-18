<script>
	import Help from '#lib/components/Help.svelte';
	import Status from '#lib/components/Status.svelte';
	import CiChart from '#lib/components/CiChart.svelte';
	import { ago, dur, when } from '#lib/format.js';
	import { WORKFLOW_HELP } from '#lib/glossary.js';

	/** @type {{ data: any }} */
	let { data } = $props();
	const adv = $derived(data.mode === 'advanced');
	let repo = $state('');
	let st = $state('');
	let br = $state('');
	let q = $state('');
	let shown = $state(60);
	$effect(() => { repo = data.initialRepo; });

	const rows = $derived(data.runs.filter((/** @type {any} */ r) => {
		if (repo && r.repo !== repo) return false;
		if (st === 'cancelled-github' ? !(r.state === 'cancelled' && r.cause?.cause !== 'manual') : st && r.state !== st) return false;
		if (br === 'main' && !r.isMain) return false;
		if (br === 'tag' && !r.isTag) return false;
		if (q && !`${r.name} ${r.title} ${r.sha} ${r.actor} ${r.branch} ${r.label}`.toLowerCase().includes(q.toLowerCase())) return false;
		return true;
	}));
	const chartRuns = $derived(data.runs.filter((/** @type {any} */ r) => (!repo || r.repo === repo) && (br !== 'main' || r.isMain) && (br !== 'tag' || r.isTag)));
	const pct = (/** @type {number} */ n) => (data.stats.total ? Math.round((n / data.stats.total) * 100) : 0);
	const EVENT = /** @type {Record<string,string>} */ ({ push: 'nowa zmiana', pull_request: 'pull request', workflow_dispatch: 'ręcznie', schedule: 'harmonogram', release: 'wydanie' });
</script>

<svelte:head><title>Testy (CI) · LisekMovie Panel</title></svelte:head>

<section class="section">
	<header><h1>Testy (CI)</h1></header>
	<p class="lede">CI to automatyczne testy i budowanie programu po każdej zmianie kodu. Zielone znaczy, że wszystko przeszło. Każdy wiersz to jedno uruchomienie. <b>Anulowane</b> nie znaczy „zepsute”: zwykle GitHub nie miał wolnej maszyny albo przyszła nowsza zmiana.</p>

	<div class="stats">
		<div class="card lvl-ok"><b>{pct(data.stats.ok)}%</b><span>udanych <Help text="Procent ostatnich zakończonych uruchomień (wszystkie repo), które przeszły." /></span></div>
		<div class="card lvl-bad"><b>{data.stats.bad}</b><span>prawdziwych błędów <Help text="Testy albo budowanie naprawdę się nie udały. To trzeba naprawić w kodzie (albo ponowić, jeśli to problem sieci)." /></span></div>
		<div class="card lvl-warn"><b>{data.stats.cancelledGithub}</b><span>anulowanych przez GitHuba lub nowszą zmianę <Help text="To nie są błędy w programie. GitHub nie dał maszyny (najczęściej macOS ARM) albo przerwał stare testy, bo przyszła nowsza zmiana." /></span></div>
		<div class="card lvl-run"><b>{data.stats.running}</b><span>trwa teraz</span></div>
	</div>

	<div class="filters">
		<select bind:value={repo} aria-label="Aplikacja"><option value="">Wszystkie aplikacje</option>{#each data.repos as r}<option value={r.full_name}>{r.label}</option>{/each}</select>
		<select bind:value={st} aria-label="Wynik">
			<option value="">Każdy wynik</option><option value="ok">Sukces</option><option value="bad">Błąd</option><option value="cancelled">Anulowane</option><option value="cancelled-github">Anulowane przez GitHuba</option><option value="run">W trakcie</option><option value="queued">W kolejce</option><option value="skipped">Pominięte</option>
		</select>
		<select bind:value={br} aria-label="Gałąź"><option value="">Każda gałąź i tag</option><option value="main">Tylko główna gałąź</option><option value="tag">Tylko wydania (tagi)</option></select>
		<input bind:value={q} placeholder="Szukaj: workflow, zmiana, autor…" aria-label="Szukaj" />
	</div>

	<CiChart runs={chartRuns} />

	<div class="scroll">
		<table class="stack">
			<thead><tr><th>Wynik</th><th>Aplikacja</th><th>Workflow</th><th>Zmiana</th><th>Gałąź / tag</th><th>Kto / co</th><th>Start</th><th>Czas</th>{#if adv}<th>W kolejce</th>{/if}</tr></thead>
			<tbody>
				{#each rows.slice(0, shown) as r (r.id)}
					<tr>
						<td><Status s={r.state} />{#if r.cause}<div class="cause small">{r.cause.cause === 'superseded' ? 'zastąpione nowszym' : r.cause.cause === 'github' ? 'brak maszyny GitHuba' : 'zatrzymane'} <Help text={r.cause.text} /></div>{/if}</td>
						<td>{r.label}</td>
						<td><a href="/run/{r.repo}/{r.id}">{r.name}</a><Help text={WORKFLOW_HELP(r.name)} />{#if r.attempt > 1}<span class="small mute"> (próba {r.attempt})</span>{/if}</td>
						<td>{#if adv}<code>{r.sha}</code> {/if}{r.title}</td>
						<td>{r.isMain ? 'główna' : r.branch}{#if r.isTag} <span class="small mute">wydanie</span>{/if}</td>
						<td class="small">{EVENT[r.event] ?? r.event}{r.actor ? ` · ${r.actor}` : ''}</td>
						<td title={when(r.created)}>{ago(r.created)}</td>
						<td>{dur(r.started, r.state === 'run' || r.state === 'queued' ? null : r.updated)}</td>
						{#if adv}<td>{r.queued >= 1 ? Math.round(r.queued) + ' min' : '< 1 min'}</td>{/if}
					</tr>
				{:else}
					<tr><td colspan="9" class="mute">Brak uruchomień dla tych filtrów.</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
	{#if rows.length > shown}<button onclick={() => (shown += 100)}>Pokaż więcej ({rows.length - shown})</button>{/if}
</section>

<style>
	.stats { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); margin: 16px 0; }
	.stats .card { border-top: 3px solid var(--c); display: flex; flex-direction: column; }
	.stats b { font-size: 32px; color: var(--c); }
	.filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; margin-bottom: 12px; }
	.cause { color: var(--warn); margin-top: 4px; }
	td a { color: var(--ink); }
</style>
