<script>
	import Icon from './Icon.svelte';
	import { useTr } from '#lib/i18n.js';
	/** @type {{items: [string, string, unknown][]}} */
	let {items} = $props();
	const tr = useTr();
</script>
<dl>
	{#each items as [icon,label,value]}
		<div><dt><Icon name={icon} size={17}/>{tr(label)}</dt><dd>{value == null ? '—' : tr(String(value))}</dd></div>
	{/each}
</dl>
<style>
	dl {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:16px 0}
	div {padding:16px 18px;border:1px solid var(--line);background:var(--surface);border-radius:var(--radius-lg)}
	dt {display:flex;align-items:center;gap:8px;color:var(--ink-2);font-size:var(--t-sm)}
	dt :global(svg){color:var(--gold-ink)}
	dd {margin:6px 0 0;font-weight:650;font-size:var(--t-lg);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
	@media(max-width:680px){dl{grid-template-columns:1fr;gap:6px} div{padding:10px 12px;display:flex;align-items:center;justify-content:space-between;gap:8px} dd{font-size:var(--t-md);text-align:right;margin:0}}
</style>
