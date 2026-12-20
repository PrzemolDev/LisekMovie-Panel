<script>
	import { useTr } from '#lib/i18n.js';
	import { page } from '$app/state';
	/** @type {{ children: import('svelte').Snippet }} */
	let { children } = $props();
	import Icon from '#lib/components/Icon.svelte';
	const ALL = [
		['/maszyna', 'Przegląd', 'gauge'],
		['/maszyna/serwer', 'Serwer', 'server'],
		['/maszyna/system', 'System', 'shield'],
		['/maszyna/uslugi', 'Usługi', 'layers'],
		['/maszyna/dysk', 'Dysk', 'disk'],
		['/maszyna/siec', 'Sieć', 'network'],
		['/maszyna/harmonogram', 'Harmonogram', 'calendar'],
		['/maszyna/pliki', 'Pliki', 'folder'],
		['/maszyna/diagnostyka', 'Diagnostyka', 'health'],
		['/maszyna/terminal', 'Terminal', 'terminal']
	];
	// The terminal (Etap 4) is for administrators in advanced mode only.
	const TABS = $derived(ALL.filter(([h]) => h !== '/maszyna/terminal' || (page.data.mode === 'advanced' && page.data.user?.role === 'admin')));
	// Same alert list as the sidebar: each alert counts on the sub-page that fixes it.
	const count = $derived.by(() => {
		/** @type {Record<string, {n: number, bad: boolean}>} */
		const c = {};
		for (const a of page.data.alerts?.list ?? []) {
			const path = (a.href ?? '').split(/[?#]/)[0];
			const tab = TABS.some(([h]) => h === path) ? path : a.where === '/maszyna' ? '/maszyna' : null;
			if (!tab) continue;
			c[tab] ??= { n: 0, bad: false };
			c[tab].n++;
			c[tab].bad ||= a.level === 'bad';
		}
		return c;
	});
	const tr = useTr();
</script>

<nav class="sub" aria-label={tr("Maszyna")}>
	{#each TABS as [href, label, icon]}
		{@const c = count[href]}
		<a {href} class:on={page.url.pathname === href} aria-current={page.url.pathname === href ? 'page' : undefined}><Icon name={icon} size={16} />{tr(label)}{#if c}<span class="badge" class:warn={!c.bad} aria-label={tr(`${c.n} do sprawdzenia`)}>{tr(c.n)}</span>{/if}</a>
	{/each}
</nav>
{@render children()}

<style>
	.sub { display: flex; gap: 4px; overflow-x: auto; scrollbar-width: none; margin: 14px 0 4px; border-bottom: 1px solid var(--line); }
	.sub a { flex: none; display: inline-flex; align-items: center; gap: 8px; min-height: 44px; padding: 0 14px; color: var(--ink-3); text-decoration: none; border-bottom: 2px solid transparent; margin-bottom: -1px; }
	.sub a:hover { color: var(--ink); }
	.sub a.on { color: var(--gold-ink); border-bottom-color: var(--gold); font-weight: 600; }
</style>
