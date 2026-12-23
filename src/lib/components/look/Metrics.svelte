<!-- Row of numbers. A number with history is a button that shows its chart below; one with only a link opens its page. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from '../Icon.svelte';
	/** @typedef {{ id: string, icon: string, level?: string, label: string, value: string, note?: string, delta?: { text: string, good: boolean } | null, href?: string, pick?: boolean }} Metric */
	/** `even`: two rows of two on a narrower screen, not three and one. @type {{ items: Metric[], selected?: string, even?: boolean }} */
	let { items, selected = $bindable(''), even = false } = $props();
	const tr = useTr();
</script>

{#snippet inside(/** @type {Metric} */ m)}
	<span class="l"><Icon name={m.icon} size={16} />{tr(m.label)}</span>
	<strong class="num">{tr(m.value)}</strong>
	<span class="n">{#if m.delta}<b class:good={m.delta.good} class:bad={!m.delta.good}>{tr(m.delta.text)}</b>{tr(' ')}{/if}{tr(m.note ?? '')}</span>
{/snippet}

<div class="ms" class:even={even && items.length === 4} style="--n:{items.length}">
	{#each items as m (m.id)}
		{#if m.pick}
			<button class="m lvl-{m.level ?? 'gold'}" class:on={selected === m.id} aria-pressed={selected === m.id} onclick={() => (selected = m.id)}>{@render inside(m)}</button>
		{:else if m.href}
			<a class="m lvl-{m.level ?? 'gold'}" href={m.href}>{@render inside(m)}</a>
		{:else}
			<div class="m lvl-{m.level ?? 'gold'}">{@render inside(m)}</div>
		{/if}
	{/each}
</div>

<style>
	.ms { display: grid; gap: 12px; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); }
	.m { display: flex; flex-direction: column; align-items: flex-start; justify-content: flex-start; gap: 4px; min-height: 0; padding: 14px 16px; border: 1px solid var(--line); border-radius: var(--radius-lg); background: var(--surface); color: var(--ink); text-align: left; text-decoration: none; white-space: normal; font-weight: 400; }
	button.m:hover, a.m:hover { border-color: var(--gold-dim); }
	.m.on { border-color: var(--gold); }
	.l { display: flex; align-items: center; gap: 7px; font-size: var(--t-sm); color: var(--ink-2); }
	.l :global(svg) { color: var(--ci, var(--gold-ink)); }
	strong { font-size: var(--t-xl); font-weight: 680; letter-spacing: -0.02em; line-height: 1.3; }
	.n { font-size: var(--t-xs); color: var(--ink-3); }
	.good { color: var(--ok-ink); } .bad { color: var(--bad-ink); }
	@media (max-width: 1100px) { .ms { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
	@media (max-width: 1100px) { .ms.even { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
	@media (max-width: 700px) { .ms { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; } .ms > :global(:last-child:nth-child(odd):not(:only-child)) { grid-column: span 2; } }
</style>
