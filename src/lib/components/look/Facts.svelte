<!-- The three things to know first, right under the page title. Items: [icon, label, value, level?]. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from '../Icon.svelte';
	/** @type {{ items: [string, string, string | number, string?][] }} */
	let { items } = $props();
	const tr = useTr();
</script>

<dl>
	{#each items as [icon, label, value, level]}
		<div class={level ? 'lvl-' + level : ''}><dt><Icon name={icon} size={17} />{tr(label)}</dt><dd>{tr(value)}</dd></div>
	{/each}
</dl>

<style>
	dl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin: 0; }
	div { padding: 16px 18px; border: 1px solid var(--line); background: var(--surface); border-radius: var(--radius-lg); }
	dt { display: flex; align-items: center; gap: 8px; color: var(--ink-2); font-size: var(--t-sm); }
	dt :global(svg) { color: var(--ci, var(--gold-ink)); }
	dd { margin: 6px 0 0; font-weight: 650; font-size: var(--t-lg); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
	@media (max-width: 700px) {
		dl { grid-template-columns: 1fr; gap: 6px; }
		div { padding: 10px 14px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
		dd { margin: 0; font-size: var(--t-md); text-align: right; }
	}
</style>
