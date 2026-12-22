<!-- Top of a page in the modern look: title, one sentence, "?" and the page's main actions. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Help from '../Help.svelte';
	/** @type {{ title: string, text: string, help?: string, children?: import('svelte').Snippet }} */
	let { title, text, help, children } = $props();
	const tr = useTr();
</script>

<header>
	<div class="t">
		<div class="h"><h1>{tr(title)}</h1>{#if help}<Help text={help} />{/if}</div>
		<p>{tr(text)}</p>
	</div>
	{#if children}<div class="a">{@render children()}</div>{/if}
</header>

<style>
	header { display: flex; flex-wrap: wrap; align-items: center; gap: 14px 24px; padding: 18px 20px; border-radius: var(--radius-lg); border: 1px solid var(--line); background: linear-gradient(115deg, var(--gold-soft), transparent 65%), var(--surface); }
	.t { flex: 1 1 320px; }
	.h { display: flex; align-items: center; gap: 10px; }
	p { margin: 6px 0 0; color: var(--ink-2); }
	.a { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
	@media (max-width: 700px) { header { padding: 16px; } }
</style>
