<!-- One row of a settings card: icon, bold name, a sentence under it and what can be done on the right. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from '../Icon.svelte';
	/** @type {{ icon: string, title: string, text?: string, level?: string, children?: import('svelte').Snippet }} */
	let { icon, title, text, level, children } = $props();
	const tr = useTr();
</script>

<div class="line {level ? 'lvl-' + level : ''}">
	<Icon name={icon} size={19} />
	<div class="t"><b>{tr(title)}</b>{#if text}<span>{tr(text)}</span>{/if}</div>
	{#if children}<div class="do">{@render children()}</div>{/if}
</div>

<style>
	.line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 13px 0; border-top: 1px solid var(--line); }
	:global(section) > .line:first-child { border-top: 0; padding-top: 0; }
	.line > :global(svg) { flex: none; color: var(--ci, var(--gold-ink)); }
	.t { flex: 1 1 170px; min-width: 0; display: grid; gap: 2px; }
	b { font-weight: 600; overflow-wrap: anywhere; }
	span { color: var(--ink-3); font-size: var(--t-sm); overflow-wrap: anywhere; }
	.do { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: flex-end; }
	.do :global(button), .do :global(a.btn) { margin: 0; }
</style>
