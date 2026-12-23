<script>
	import { useTr } from '#lib/i18n.js';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	/** @type {{ data: any, children: import('svelte').Snippet }} */
	let { data, children } = $props();
	const tr = useTr();
	const root = $derived(`/komputer/${data.pc.id}`);
	const TABS = $derived([[root, 'Informacje', 'gauge'], ...(data.pc.here ? [[root + '/terminal', 'Terminal', 'terminal'], [root + '/pliki', 'Pliki', 'folder']] : []), [root + '/narzedzia', 'Narzędzia', 'wrench'], [root + '/bezpieczenstwo', 'Bezpieczeństwo', 'shield']]);
</script>

<nav class="sub" aria-label={data.pc.name}>
	<a href="/komputer"><Icon name="undo" size={16} />{tr("Wszystkie maszyny")}</a>
	{#each TABS as [href, label, icon]}
		<a {href} class:on={page.url.pathname === href} aria-current={page.url.pathname === href ? 'page' : undefined}><Icon name={icon} size={16} />{tr(label)}</a>
	{/each}
</nav>
{@render children()}

<style>
	.sub { display: flex; flex-wrap: wrap; gap: 4px; margin: 14px 0 4px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
	.sub a { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 12px; color: var(--ink-3); text-decoration: none; border-radius: var(--radius); }
	.sub a:hover { color: var(--ink); }
	.sub a.on { color: var(--gold-ink); background: var(--gold-soft); font-weight: 600; }
</style>
