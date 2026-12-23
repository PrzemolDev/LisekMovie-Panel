<!-- Is anyone watching now? Asked when it appears (inside a confirmation or on the Maszyna page), so the answer is fresh. -->
<script>
	import { onMount } from 'svelte';
	import { useTr } from '#lib/i18n.js';
	import Icon from './Icon.svelte';
	/** @type {{ count?: number }} how many people watch, for the page around it */
	let { count = $bindable(0) } = $props();
	/** @type {any} */
	let w = $state(null);
	let failed = $state(false);
	onMount(async () => {
		try {
			const r = await fetch('/api/watching');
			if (!r.ok) throw new Error();
			w = await r.json();
			count = w.people.length;
		} catch {
			failed = true;
		}
	});
	const mmss = (/** @type {number} */ s) => {
		const m = Math.floor(s / 60);
		return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}` : `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
	};
	const tr = useTr();
</script>

<div class="w lvl-{w?.level ?? 'info'}" role="status">
	<span class="ic" aria-hidden="true"><Icon name={w || failed ? (w?.level === 'ok' ? 'ok' : w?.level === 'warn' ? 'eye' : 'info') : 'spinner'} size={18} class={w || failed ? '' : 'spin'} /></span>
	<div>
		{#if w}
			<strong>{tr(w.title)}</strong>
			<p>{tr(w.text)}</p>
			{#if w.people.length}
				<ul>
					{#each w.people as p}
						<li><b>{p.name}</b> <span>{tr(p.what)}</span>
							<small>{#if p.position != null}{mmss(p.position)}{#if p.duration} / {mmss(p.duration)}{/if}{/if}{#if p.paused} · {tr('wstrzymane')}{/if}{#if p.device} · {p.device}{/if}</small></li>
					{/each}
				</ul>
			{/if}
		{:else if failed}
			<strong>{tr('Nie wiadomo, czy ktoś ogląda')}</strong>
			<p>{tr('Nie udało się zapytać serwera.')}</p>
		{:else}
			<strong>{tr('Sprawdzam, czy ktoś teraz ogląda…')}</strong>
			<p>{tr('To potrwa kilka sekund.')}</p>
		{/if}
	</div>
</div>

<style>
	.w { display: flex; gap: 12px; align-items: flex-start; min-height: 64px; margin: 10px 0; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--c) 35%, var(--line)); border-radius: var(--radius-sm); background: var(--surface); }
	.ic { flex: none; width: 32px; height: 32px; border-radius: 8px; display: grid; place-items: center; background: var(--cs); color: var(--ci); }
	.w > div { min-width: 0; }
	strong { display: block; font-size: var(--t-sm); }
	p { margin: 2px 0 0; font-size: var(--t-sm); color: var(--ink-2); }
	ul { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 6px; }
	li { font-size: var(--t-sm); overflow-wrap: anywhere; }
	small { display: block; color: var(--ink-3); font-variant-numeric: tabular-nums; }
</style>
