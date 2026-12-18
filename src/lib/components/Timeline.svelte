<!-- Recent happenings across all repos, with filters. -->
<script>
	import { ago, when, LEVEL_ICON } from '#lib/format.js';
	/** @type {{ events: any[], repos: {full_name: string, label: string}[], limit?: number }} */
	let { events, repos, limit = 30 } = $props();

	let repo = $state('');
	let type = $state('');
	let range = $state('7');
	let who = $state('');
	let q = $state('');
	let shown = $state(30);
	$effect(() => { shown = limit; });

	const TYPES = { release: 'Nowe wersje', commit: 'Zmiany w kodzie', ci: 'Wyniki testów' };
	const filtered = $derived(events.filter((e) => {
		if (repo && e.repo !== repo) return false;
		if (type && e.type !== type) return false;
		if (range && Date.now() - new Date(e.at).getTime() > Number(range) * 864e5) return false;
		if (who === 'claude' && !(e.type === 'commit' && e.byClaude)) return false;
		if (who === 'human' && !(e.type === 'commit' && !e.byClaude)) return false;
		if (q && !(e.title + ' ' + e.text + ' ' + e.label).toLowerCase().includes(q.toLowerCase())) return false;
		return true;
	}));
	const ICON = { release: '🎉', commit: '✏️' };
</script>

<div class="filters">
	<select bind:value={repo} aria-label="Aplikacja"><option value="">Wszystkie aplikacje</option>{#each repos as r}<option value={r.full_name}>{r.label}</option>{/each}</select>
	<select bind:value={type} aria-label="Rodzaj"><option value="">Wszystko</option>{#each Object.entries(TYPES) as [k, v]}<option value={k}>{v}</option>{/each}</select>
	<select bind:value={range} aria-label="Okres"><option value="1">Ostatnia doba</option><option value="7">Ostatni tydzień</option><option value="30">Ostatni miesiąc</option><option value="">Cały czas</option></select>
	<select bind:value={who} aria-label="Autor"><option value="">Każdy autor</option><option value="human">Ludzie</option><option value="claude">Claude</option></select>
	<input bind:value={q} placeholder="Szukaj…" aria-label="Szukaj" />
</div>

{#if !filtered.length}
	<p class="mute">Nic nie pasuje do filtrów.</p>
{:else}
	<ol class="tl">
		{#each filtered.slice(0, shown) as e}
			<li class="lvl-{e.level}">
				<span class="ic" aria-hidden="true">{e.type === 'ci' ? LEVEL_ICON[e.level] : ICON[/** @type {'release'|'commit'} */ (e.type)]}</span>
				<div>
					<a href={e.url} target="_blank" rel="noopener">{e.title}</a>
					<div class="small mute"><b>{e.label}</b> · {e.text} · <span title={when(e.at)}>{ago(e.at)}</span></div>
				</div>
			</li>
		{/each}
	</ol>
	{#if filtered.length > shown}<button onclick={() => (shown += 50)}>Pokaż więcej ({filtered.length - shown})</button>{/if}
{/if}

<style>
	.filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin-bottom: 14px; }
	.tl { list-style: none; padding: 0; margin: 0 0 12px; display: flex; flex-direction: column; }
	.tl li { display: grid; grid-template-columns: 30px minmax(0, 1fr); gap: 8px; padding: 9px 0; border-bottom: 1px solid var(--line); }
	.tl a { color: var(--ink); text-decoration: none; font-weight: 500; }
	.tl a:hover { color: var(--gold2); text-decoration: underline; }
	.ic { font-size: 17px; text-align: center; }
</style>
