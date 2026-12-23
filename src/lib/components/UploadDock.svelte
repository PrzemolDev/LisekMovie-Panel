<!-- Uploads seen from any other page of the panel: how far they are, pause, and the way back to Pliki. Also asks
     before the tab is closed while something is being sent. -->
<script>
	import { page } from '$app/state';
	import { useTr } from '#lib/i18n.js';
	import { bytes, timeLeft } from '#lib/format.js';
	import { pause, resume, totals, up } from '#lib/uploads.svelte.js';
	import Icon from './Icon.svelte';
	const tr = useTr();
	const t = $derived(totals());
	/** Where the files go: the page to come back to. */
	const base = $derived(up.items.find((i) => i.state !== 'ok')?.base ?? '/maszyna/pliki');
	const show = $derived((t.open > 0 || t.bad > 0) && page.url.pathname !== base);
	const stopped = $derived(!t.open && t.bad > 0);
</script>

<svelte:window onbeforeunload={(e) => { if (t.open) e.preventDefault(); }} />

{#if show}
	<aside class="dock rise" aria-label={tr('Wgrywanie plików')}>
		<a href={base}><b><Icon name={stopped ? 'warn' : up.paused ? 'pause' : 'upload'} size={16} />{tr(stopped ? 'Wgrywanie wymaga uwagi' : up.paused ? 'Wgrywanie wstrzymane' : 'Wgrywam pliki')}</b>
			<span>{tr(stopped ? `Nie udało się: ${t.bad}. Kliknij, żeby zobaczyć.` : `${t.done} z ${t.all} · ${bytes(t.sent)} z ${bytes(t.size)}${t.seconds != null && !up.paused ? ` · ${timeLeft(t.seconds)}` : ''}`)}</span></a>
		{#if t.open}
			<button class="ghost icon" aria-label={tr(up.paused ? 'Wznów wgrywanie' : 'Wstrzymaj wgrywanie')} title={tr(up.paused ? 'Wznów' : 'Wstrzymaj')} onclick={() => (up.paused ? resume() : pause())}><Icon name={up.paused ? 'play' : 'pause'} size={18} /></button>
			<span class="bar" role="progressbar" aria-label={tr('Postęp wgrywania')} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(t.part * 100)}><span style:width="{t.part * 100}%"></span></span>
		{/if}
	</aside>
{/if}

<style>
	.dock { position: fixed; left: calc(var(--sidebar) + 20px); bottom: 20px; z-index: 35; width: min(360px, calc(100vw - 32px)); display: grid; grid-template-columns: 1fr auto; gap: 8px; align-items: center; padding: 12px 14px; border: 1px solid var(--line-strong); border-radius: var(--radius); background: var(--surface-2); box-shadow: var(--shadow-pop); }
	a { display: grid; gap: 2px; color: var(--ink); text-decoration: none; font-size: var(--t-sm); }
	b { display: flex; gap: 8px; align-items: center; }
	a span { color: var(--ink-2); font-size: var(--t-xs); font-variant-numeric: tabular-nums; }
	.bar { grid-column: 1 / -1; }
	@media (max-width: 1023px) { .dock { left: 16px; right: 16px; width: auto; bottom: calc(84px + env(safe-area-inset-bottom)); } }
</style>
