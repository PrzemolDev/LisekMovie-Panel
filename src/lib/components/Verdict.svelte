<!-- The one-sentence verdict at the top of a page or card: icon, what happened, what to do next. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from './Icon.svelte';
	/** @type {{ v: {level: string, title: string, text?: string, next?: string}, compact?: boolean, hero?: boolean, children?: import('svelte').Snippet }} */
	let { v, compact = false, hero = false, children } = $props();
	const tr = useTr();
</script>

<section class="verdict lvl-{v.level}" class:compact class:hero aria-label={tr("Werdykt")}>
	<span class="tile" aria-hidden="true"><Icon name={v.level === 'info' ? 'info' : v.level} size={hero ? 24 : 20} /></span>
	<div class="body">
		<strong>{tr(v.title)}</strong>
		{#if v.text}<p>{tr(v.text)}</p>{/if}
		{#if v.next}<p class="next">{tr(v.next)}</p>{/if}
	</div>
	{#if children}<div class="side">{@render children()}</div>{/if}
</section>

<style>
	.verdict {
		display: flex; flex-wrap: wrap; align-items: center; gap: 14px 16px; padding: 14px 16px; border-radius: var(--radius-lg);
		border: 1px solid color-mix(in srgb, var(--c) 35%, var(--line)); background: var(--surface); box-shadow: var(--shadow);
	}
	.tile { flex: none; width: 40px; height: 40px; border-radius: var(--radius-sm); display: grid; place-items: center; background: var(--cs); color: var(--ci); }
	.body { flex: 1 1 320px; }
	strong { display: block; font-size: var(--t-md); font-weight: 700; }
	p { margin: 3px 0 0; color: var(--ink-2); }
	.next { color: var(--ink); font-weight: 600; }
	.side { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
	.hero { padding: 20px 24px; gap: 16px 18px; }
	.hero .tile { width: 48px; height: 48px; border-radius: var(--radius); }
	.hero strong { font-size: var(--t-xl); letter-spacing: -0.01em; }
	.compact { padding: 10px 12px; box-shadow: none; }
	.compact .tile { width: 32px; height: 32px; border-radius: 8px; }
	.compact strong { font-size: var(--t-sm); }
	.compact p { font-size: var(--t-sm); }
</style>
