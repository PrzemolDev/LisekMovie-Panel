<!-- Button that copies a ready text to the clipboard, with a fallback box when the browser refuses. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from './Icon.svelte';
	/** @type {{ text: string, label?: string, help?: string }} */
	let { text, label = 'Kopiuj', help = '' } = $props();
	let done = $state(false);
	let show = $state(false);
	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			done = true;
			setTimeout(() => (done = false), 2500);
		} catch {
			show = true;
		}
	}
	const tr = useTr();
</script>

<div class="copy">
	<button type="button" onclick={copy}><Icon name={done ? "check" : "copy"} size={16} />{tr(done ? "Skopiowane" : label)}</button>
	<button type="button" class="link small" onclick={() => (show = !show)}>{tr(show ? 'ukryj tekst' : 'pokaż tekst')}</button>
	{#if help}<span class="small mute">{tr(help)}</span>{/if}
	{#if show}<textarea readonly rows="10" onfocus={(e) => e.currentTarget.select()}>{tr(text)}</textarea>{/if}
</div>

<style>
	.copy { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 10px 0; }
	.link { background: none; border: none; color: var(--gold-ink); text-decoration: underline; min-height: 0; padding: 0; }
	@media (pointer: coarse), (max-width: 640px) { .link { min-height: 44px; } }
	textarea { width: 100%; font-family: ui-monospace, monospace; font-size: 13px; }
</style>
