<script>
	import Icon from './Icon.svelte';
	import Help from './Help.svelte';
	import Status from './Status.svelte';
	import { ago, state, when, STATE_TEXT } from '#lib/format.js';
	/** @type {{ r: any, mode: string, compact?: boolean }} */
	let { r, mode, compact = false } = $props();
	const href = $derived(`/app/${r.full_name}`);
	const ciLevel = $derived(r.ci?.level ?? 'info');
	const version = $derived(r.release?.tag ?? (r.versions?.code ? 'v' + r.versions.code : null));
</script>

<article class="card app lvl-{ciLevel}" class:compact>
	<header>
		<span class="ico"><Icon name={r.icon} size={compact ? 22 : 30} /></span>
		<div class="t">
			<h3><a {href}>{r.label}</a></h3>
			<div class="small mute">{r.kindName} <Help text={r.what} /></div>
		</div>
		<Status s={r.error ? 'warn' : ciLevel} text={r.error ? 'brak dostępu' : undefined} title={r.ci?.text} />
	</header>

	{#if r.error}
		<p class="small">{r.error}</p>
		<p class="small next">Co dalej: sprawdź nazwę w <a href="/ustawienia">Ustawieniach</a> albo czy token ma dostęp do tego repozytorium.</p>
	{:else}
		<div class="ver">
			<div>
				<span class="small mute">Aktualna wersja <Help text="Najnowsza wersja wydana dla ludzi (z plikami do pobrania). Jeśli repo nie ma jeszcze wydań, pokazujemy numer wpisany w kodzie." /></span>
				<b>{version ?? 'brak'}</b>
				<span class="small mute">{r.release ? `wydana ${ago(r.release.date)}` : r.versions?.code ? 'jeszcze niewydana' : 'brak wydań'}{r.release?.pre ? ' · testowa' : ''}</span>
			</div>
			{#if !compact}
				<div>
					<span class="small mute">Nowe zmiany <Help text="Ile zmian w kodzie (commitów) trafiło po ostatnim wydaniu. Ludzie dostaną je dopiero w następnej wersji." /></span>
					<b>{r.ahead}</b>
					<span class="small mute">czeka na wydanie</span>
				</div>
			{/if}
		</div>
		<p class="ci small"><b class="lvl-{ciLevel}">{r.ci?.title}.</b> {#if !compact || ciLevel !== 'ok'}{r.ci?.text}{/if}</p>
		{#if mode === 'advanced' && r.workflows?.length}
			{#each r.workflows as w}
				<div class="wf small">
					<span class="mute">{w.name}</span>
					<span class="strip">
						{#each [...w.history].reverse() as x}
							<a class="lvl-{state(x)}" href="/run/{r.full_name}/{x.id}" title="{when(x.created)} · {STATE_TEXT[state(x)]} · {x.sha} {x.title}"><span class="sr">{STATE_TEXT[state(x)]}</span></a>
						{/each}
					</span>
				</div>
			{/each}
			<p class="small mute mono">kod: {r.versions?.code ?? '—'}{r.versions?.build ? ` (build ${r.versions.build})` : ''} · tag: {r.versions?.tag ?? '—'} · gałąź: {r.branch}</p>
		{/if}
		<footer class="small">
			<span class="mute">Ostatnia zmiana {ago(r.pushed)}</span>
			<span class="links">
				<a {href}>Szczegóły</a>
				<a href={r.url} target="_blank" rel="noopener">GitHub</a>
				{#if r.release}<a href={r.release.url} target="_blank" rel="noopener">Pobierz</a>{/if}
			</span>
		</footer>
	{/if}
</article>

<style>
	.app { display: flex; flex-direction: column; gap: 14px; }
	header { display: flex; gap: 12px; align-items: flex-start; }
	.ico { color: var(--gold); padding-top: 2px; }
	.t { flex: 1; }
	h3 { font-size: var(--t-lg); } h3 a { color: var(--ink); text-decoration: none; } h3 a:hover { color: var(--gold-ink); }
	.ver { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; }
	.ver > div { background: var(--surface-2); border-radius: var(--radius); padding: 10px 12px; display: flex; flex-direction: column; }
	.ver > div > .small:first-child { white-space: nowrap; }
	.ver b { font-size: 24px; line-height: 1.2; font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
	.ci { margin: 0; color: var(--ink-2); }
	.ci b { color: var(--ci); }
	.next { color: var(--ink-2); }
	.wf { display: grid; grid-template-columns: minmax(0, 9em) 1fr; gap: 8px; align-items: center; }
	.strip { display: flex; gap: 3px; flex-wrap: wrap; }
	.strip a { width: 10px; height: 18px; border-radius: 3px; background: var(--c); display: block; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
	footer { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: auto; padding-top: 10px; border-top: 1px solid var(--line); }
	.links { display: flex; gap: 14px; }
	.links a { font-weight: 600; }
	.compact { gap: 10px; }
	.compact .ver b { font-size: 18px; }
</style>
