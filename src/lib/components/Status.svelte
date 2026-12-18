<!-- A coloured status pill with a plain-language explanation on hover. -->
<script>
	import { STATE_HELP, STATE_TEXT } from '#lib/format.js';
	/** @type {{ s: string, text?: string, title?: string }} */
	let { s, text, title } = $props();
</script>

<span class="pill lvl-{s}" title={title ?? STATE_HELP[s] ?? ''}><i></i>{text ?? STATE_TEXT[s] ?? s}</span>

<style>
	.pill {
		display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px; border-radius: 99px; font-size: 13px; font-weight: 600;
		color: var(--c); border: 1px solid color-mix(in srgb, var(--c) 60%, transparent); white-space: nowrap; background: color-mix(in srgb, var(--c) 10%, transparent);
	}
	i { width: 8px; height: 8px; border-radius: 50%; background: var(--c); }
	.lvl-run i, .lvl-queued i { animation: pulse 1s infinite alternate; }
	@keyframes pulse { to { opacity: 0.25; } }
</style>
