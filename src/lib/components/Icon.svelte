<!-- An icon from the panel's one icon set (Lucide), by meaning. Decorative unless a label is given. -->
<script>
	import { ICONS } from '#lib/icons.js';
	/** @type {{ name: string, size?: number, label?: string, stroke?: number, class?: string }} */
	let { name, size = 18, label, stroke = 2, class: cls = '' } = $props();
	const C = $derived(ICONS[name] ?? ICONS.box);
</script>

<C {size} strokeWidth={stroke} class="ico {cls}" aria-hidden={label ? undefined : 'true'} aria-label={label} role={label ? 'img' : undefined} />

<style>
	:global(.ico) { flex: none; vertical-align: middle; }
	:global(.ico.spin) { animation: spin 0.9s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }
</style>
