<!-- The way back from a section to the front page of Settings. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from '../Icon.svelte';
	const tr = useTr();
</script>

<a href="/ustawienia"><Icon name="chevron" size={16} />{tr('Wszystkie ustawienia')}</a>

<style>
	a { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; width: fit-content; color: var(--gold-ink); }
	a :global(svg) { transform: rotate(180deg); }
</style>
