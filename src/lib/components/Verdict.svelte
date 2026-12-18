<!-- The plain-language verdict box: what happened and what to do next. -->
<script>
	import { LEVEL_ICON } from '#lib/format.js';
	/** @type {{ v: {level: string, title: string, text: string, next?: string}, compact?: boolean }} */
	let { v, compact = false } = $props();
</script>

<div class="verdict lvl-{v.level}" class:compact>
	<span class="ico" aria-hidden="true">{LEVEL_ICON[v.level] ?? 'ℹ️'}</span>
	<div>
		<strong>{v.title}</strong>
		{#if v.text}<p>{v.text}</p>{/if}
		{#if v.next}<p class="next">{v.next}</p>{/if}
	</div>
</div>

<style>
	.verdict { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 10px; padding: 12px 14px; border-radius: 12px;
		border: 1px solid color-mix(in srgb, var(--c) 55%, transparent); background: color-mix(in srgb, var(--c) 8%, var(--card)); font-size: 15px; }
	.ico { font-size: 20px; line-height: 1.2; }
	strong { color: var(--c); }
	p { margin: 4px 0 0; }
	.next { font-weight: 600; }
	.compact { font-size: 14px; padding: 10px 12px; }
</style>
