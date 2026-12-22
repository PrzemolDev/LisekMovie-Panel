<!-- Sub-tabs of Settings. The event log is its own page but belongs here in the modern look. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from '../Icon.svelte';
	import { SETTINGS_TABS } from '#lib/prefs.js';
	/** @type {{ on: string }} */
	let { on } = $props();
	const tr = useTr();
</script>

<nav class="lk-tabs" aria-label={tr('Ustawienia')}>
	{#each SETTINGS_TABS as [id, label, icon]}
		<a href={id === 'dziennik' ? '/dziennik' : `/ustawienia?zakladka=${id}`} class:on={on === id} aria-current={on === id ? 'page' : undefined} data-sveltekit-noscroll><Icon name={icon} size={16} />{tr(label)}</a>
	{/each}
</nav>
