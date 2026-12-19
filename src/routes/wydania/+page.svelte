<script>
	import Help from '#lib/components/Help.svelte';
	import Release from '#lib/components/Release.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import { invalidateAll } from '$app/navigation';
	import { ago, plural } from '#lib/format.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const ICON = /** @type {Record<string,string>} */ ({ ok: '✅', warn: '⚠️', bad: '❌', run: '⏳', info: 'ℹ️' });
	const adv = $derived(data.mode === 'advanced');
	let repo = $state('');
	$effect(() => { repo = data.initialRepo || data.repos.find((/** @type {any} */ r) => r.kind !== 'plugin')?.full_name || ''; });
	const r = $derived(data.repos.find((/** @type {any} */ x) => x.full_name === repo));
	const rd = $derived(r?.readiness);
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

		{#if rd}
		<div class="card ready lvl-{rd.level}">
			<h3>Gotowe do wydania? <Help text="Lista rzeczy, które warto sprawdzić przed wydaniem nowej wersji. Gdy wszystko jest zielone, można wydawać bez obaw." /></h3>
			<p class="verdict">{ICON[rd.level]} <b>{rd.title}</b></p>
			<ul class="checks">
				{#each rd.checks as c}
					<li><span>{ICON[c.level]}</span><div><b>{c.label}</b><div class="small">{c.text}</div></div></li>
				{/each}
			</ul>
			{#if form?.relOk}<p class="ok" role="status">{form.relOk}</p>{/if}
			{#if form?.relError}<p class="err" role="alert">{form.relError}</p>{/if}
			{#if rd.ready}
				{#if data.actionsEnabled}
					<Confirm action="?/release" label="Wydaj {rd.tag}" text="Panel utworzy tag {rd.tag} na najnowszej zmianie ({rd.shaShort}). GitHub sam zbuduje pliki dla wszystkich systemów i opublikuje wydanie, zwykle w 15–40 minut. Ludzie dostaną powiadomienie o aktualizacji. Tego nie da się łatwo cofnąć." fields={{ repo: r.full_name, tag: rd.tag, sha: rd.sha }} onDone={() => setTimeout(invalidateAll, 5000)} />
				{:else}
					<p class="small mute">Wydanie robi się, wysyłając tag {rd.tag} (z komputera albo na GitHubie: Releases → Draft a new release). Panel może to zrobić sam, gdy włączysz akcje (instrukcja docs/USER-GUIDE.md, część „Actions”).</p>
				{/if}
			{:else if r.ahead > 0}
				<p class="small mute">Proponowany numer następnej wersji: <b>v{r.next.version}</b> <Help text="Numer wersji ma 3 części: GŁÓWNA.ŚREDNIA.POPRAWKA. Poprawki podnoszą ostatnią cyfrę (0.4.4 → 0.4.5), nowe funkcje środkową (0.4.4 → 0.5.0), a zmiany psujące zgodność pierwszą (przed 1.0 środkową)." />. {r.next.why}</p>
			{/if}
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
	.link { border: 0; background: none; padding: 0; min-height: 0; color: var(--gold-ink); font-weight: 600; }
	.gap { margin-top: 10px; }
	.advice { margin-top: 12px; border-color: var(--gold); }
	.compare { margin-top: 14px; display: flex; flex-direction: column; gap: 10px; }
	.inl { display: flex; gap: 8px; align-items: center; margin: 0; font-weight: 400; }
	.inl select { width: auto; }
	.relh { margin: 24px 0 6px; }
	.list { list-style: none; padding: 0; margin: 0; max-height: 400px; overflow: auto; }
	.list li { display: flex; gap: 10px; align-items: baseline; padding: 6px 0; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
	.list a { color: var(--ink); flex: 1 1 240px; text-decoration: none; }
	.ready { margin: 12px 0; border-left: 4px solid var(--c, var(--line)); }
	.ready .verdict { font-size: 17px; margin: 6px 0 10px; }
	.checks { list-style: none; padding: 0; margin: 0 0 12px; display: grid; gap: 8px; }
	.checks li { display: flex; gap: 10px; align-items: flex-start; }
</style>
