<script>
	import Help from '#lib/components/Help.svelte';
	import Release from '#lib/components/Release.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import { ago, plural } from '#lib/format.js';

	/** @type {{ data: any }} */
	let { data } = $props();
	const adv = $derived(data.mode === 'advanced');
	let repo = $state('');
	$effect(() => { repo = data.initialRepo || data.repos.find((/** @type {any} */ r) => r.kind !== 'plugin')?.full_name || ''; });
	const r = $derived(data.repos.find((/** @type {any} */ x) => x.full_name === repo));
	const versions = $derived(r ? [...new Set([...r.releases.filter((/** @type {any} */ x) => !x.draft && !x.helper).map((/** @type {any} */ x) => x.tag), ...r.tags])].filter((t) => /^v?\d/.test(t)) : []);

	let base = $state(''), head = $state('');
	/** @type {any} */
	let cmp = $state(null);
	let cmpErr = $state('');
	$effect(() => { if (r) { head = r.branch; base = versions[0] ?? ''; cmp = null; cmpErr = ''; } });
	async function compare() {
		cmp = null; cmpErr = '';
		const res = await fetch(`/api/compare?repo=${encodeURIComponent(repo)}&base=${encodeURIComponent(base)}&head=${encodeURIComponent(head)}`);
		if (res.ok) cmp = await res.json(); else cmpErr = (await res.json().catch(() => ({}))).message ?? 'Nie udało się porównać.';
	}
	const ready = $derived(r && r.ahead > 0 && r.ci.level === 'ok');
</script>

<svelte:head><title>Wersje i wydania · LisekMovie Panel</title></svelte:head>

<section class="section">
	<header><h1>Wersje i wydania</h1></header>
	<p class="lede">Wydanie (release) to gotowa wersja programu z plikami do pobrania dla ludzi. Tu widać, jaka wersja jest wydana, co czeka na wydanie i czy numery wersji się zgadzają.</p>

	<div class="overview scroll">
		<table class="stack">
			<thead><tr><th>Aplikacja</th><th>Wydana wersja</th><th>Kiedy</th><th>W kodzie</th><th>Czeka na wydanie</th><th>Proponowana</th></tr></thead>
			<tbody>
				{#each data.repos as x}
					<tr class:sel={x.full_name === repo} onclick={() => (repo = x.full_name)}>
						<td><button class="link" onclick={() => (repo = x.full_name)}>{x.label}</button></td>
						<td><b>{x.versions.release ?? x.versions.tag ?? '—'}</b>{#if x.releases[0]?.pre}<span class="small mute"> testowa</span>{/if}</td>
						<td>{x.releases.find((/** @type {any} */ y) => y.tag === x.versions.release) ? ago(x.releases.find((/** @type {any} */ y) => y.tag === x.versions.release).date) : '—'}</td>
						<td>{x.versions.code ?? '—'}{#if x.versionIssues.some((/** @type {any} */ i) => i.level === 'warn')} <span title="Numery się nie zgadzają">⚠️</span>{/if}</td>
						<td>{x.ahead} {plural(x.ahead, 'zmiana', 'zmiany', 'zmian')}</td>
						<td>{x.ahead > 0 ? 'v' + x.next.version : '—'}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

{#if r}
	<section class="section">
		<header><h2>{r.label}</h2><a class="small" href="/app/{r.full_name}">szczegóły aplikacji</a></header>
		{#each r.versionIssues as i}<div class="gap"><Verdict v={{ level: i.level, title: i.level === 'warn' ? 'Numery wersji się nie zgadzają' : 'Dobrze wiedzieć', text: i.text, next: i.level === 'warn' ? 'Pokaż to Claude’owi albo programiście, żeby poprawił numer.' : '' }} compact /></div>{/each}

		{#if r.ahead > 0}
			<div class="card advice">
				<h3>{ready ? 'Można wydać nową wersję' : 'Nowa wersja jeszcze nie jest gotowa'}</h3>
				<p>{r.ahead} {plural(r.ahead, 'zmiana czeka', 'zmiany czekają', 'zmian czeka')} na wydanie. Proponowany numer: <b>v{r.next.version}</b> <Help text="Numer wersji ma 3 części: GŁÓWNA.ŚREDNIA.POPRAWKA. Poprawki podnoszą ostatnią cyfrę (0.4.4 → 0.4.5), nowe funkcje środkową (0.4.4 → 0.5.0), a zmiany psujące zgodność pierwszą (przed 1.0 środkową)." />. {r.next.why}</p>
				<p>{r.ci.level === 'ok' ? '✅ Testy są zielone.' : r.ci.level === 'run' ? '⏳ Testy jeszcze trwają, poczekaj na wynik.' : '❌ Testy nie są zielone. Najpierw trzeba to naprawić.'}
					{r.versions.code && r.versions.code !== r.next.version ? ` W kodzie jest jeszcze ${r.versions.code}: przed wydaniem trzeba go zmienić na ${r.next.version}.` : ''}</p>
				<p class="small mute">Wydanie robi się, wysyłając tag v{r.next.version} (z komputera albo na GitHubie: Releases → Draft a new release). GitHub sam zbuduje pliki.</p>
			</div>
		{/if}

		<div class="card compare">
			<h3>Porównaj dwie wersje <Help text="Pokazuje listę zmian między dwiema wersjami, np. co nowego jest w 0.4.4 w porównaniu z 0.4.3." /></h3>
			<div class="row">
				<label class="inl">Od <select bind:value={base}>{#each versions as t}<option value={t}>{t}</option>{/each}</select></label>
				<label class="inl">do <select bind:value={head}><option value={r.branch}>obecny kod ({r.branch})</option>{#each versions as t}<option value={t}>{t}</option>{/each}</select></label>
				<button onclick={compare} disabled={!base || base === head}>Porównaj</button>
			</div>
			{#if cmpErr}<p class="err">{cmpErr}</p>{/if}
			{#if cmp}
				<p>{cmp.ahead} {plural(cmp.ahead, 'zmiana', 'zmiany', 'zmian')}{adv ? `, ${cmp.files} zmienionych plików` : ''}. <a href={cmp.url} target="_blank" rel="noopener">Zobacz na GitHubie</a></p>
				<ul class="list">{#each cmp.commits as c}<li><span title={c.byClaude ? 'Claude' : 'człowiek'}>{c.byClaude ? '🤖' : '👤'}</span><a href={c.url} target="_blank" rel="noopener">{c.message}</a><span class="small mute">{adv ? c.sha + ' · ' : ''}{c.byClaude ? 'Claude' : c.author} · {ago(c.date)}</span></li>{/each}</ul>
			{/if}
		</div>

		<h3 class="relh">Historia wydań</h3>
		{#each r.releases as rel, i}<div class="gap"><Release {rel} {adv} open={i === 0} /></div>{:else}<p class="mute">To repo nie ma jeszcze żadnego wydania.</p>{/each}
	</section>
{/if}

<style>
	tr { cursor: pointer; }
	tr.sel td { background: color-mix(in srgb, var(--gold) 10%, transparent); }
	.link { border: 0; background: none; padding: 0; min-height: 0; color: var(--gold2); font-weight: 600; }
	.gap { margin-top: 10px; }
	.advice { margin-top: 12px; border-color: var(--gold); }
	.compare { margin-top: 14px; display: flex; flex-direction: column; gap: 10px; }
	.inl { display: flex; gap: 8px; align-items: center; margin: 0; font-weight: 400; }
	.inl select { width: auto; }
	.relh { margin: 24px 0 6px; }
	.list { list-style: none; padding: 0; margin: 0; max-height: 400px; overflow: auto; }
	.list li { display: flex; gap: 10px; align-items: baseline; padding: 6px 0; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
	.list a { color: var(--ink); flex: 1 1 240px; text-decoration: none; }
</style>
