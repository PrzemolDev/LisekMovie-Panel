<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from './Icon.svelte';
	import { toasts, dismiss } from '#lib/toast.svelte.js';
	const tr = useTr();
</script>

<div class="toasts" role="status" aria-live="polite">
	{#each toasts as t (t.id)}
		<div class="toast lvl-{t.level} rise">
			<span class="i"><Icon name={t.level} size={18} /></span>
			<div class="b"><b>{tr(t.text)}</b>{#if t.hint}<span>{tr(t.hint)}</span>{/if}</div>
			<button class="ghost icon" aria-label={tr("Zamknij")} onclick={() => dismiss(t.id)}><Icon name="x" size={16} /></button>
		</div>
	{/each}
</div>

<style>
	.toasts { position: fixed; right: 20px; bottom: 20px; z-index: 60; display: flex; flex-direction: column; gap: 10px; width: min(380px, calc(100vw - 32px)); }
	.toast { display: flex; gap: 12px; align-items: flex-start; padding: 12px 8px 12px 14px; border-radius: var(--radius); background: var(--surface-2); border: 1px solid var(--line-strong); box-shadow: var(--shadow-pop); }
	.i { color: var(--ci); padding-top: 2px; }
	.b { flex: 1; display: flex; flex-direction: column; font-size: var(--t-sm); }
	.b span { color: var(--ink-2); }
	@media (max-width: 900px) { .toasts { right: 16px; left: 16px; width: auto; bottom: 92px; } }
</style>
