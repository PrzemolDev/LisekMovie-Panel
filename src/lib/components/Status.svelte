<!-- Status chip: icon + word + colour, with a plain-language explanation on hover. -->
<script>
	import Icon from './Icon.svelte';
	import { STATE_HELP, STATE_TEXT } from '#lib/format.js';
	/** @type {{ s: string, text?: string, title?: string }} */
	let { s, text, title } = $props();
</script>

<span class="chip lvl-{s}" title={title ?? STATE_HELP[s] ?? ''}><Icon name={s} size={14} stroke={2.4} class={s === 'run' ? 'spin' : ''} />{text ?? STATE_TEXT[s] ?? s}</span>
