<script>
	import { page } from '$app/state';
	/** @type {{ children: import('svelte').Snippet }} */
	let { children } = $props();
	const TABS = [
		['/maszyna', 'Przegląd'],
		['/maszyna/uslugi', 'Usługi'],
		['/maszyna/dysk', 'Dysk i sprzątanie']
	];
</script>

<nav class="sub" aria-label="Maszyna">
	{#each TABS as [href, label]}
		<a {href} class:on={page.url.pathname === href} aria-current={page.url.pathname === href ? 'page' : undefined}>{label}</a>
	{/each}
</nav>
{@render children()}

<style>
	.sub { display: flex; gap: 4px; flex-wrap: wrap; margin: 14px 0 4px; border-bottom: 1px solid var(--line); }
	.sub a { padding: 8px 14px; color: var(--mute); text-decoration: none; border-bottom: 2px solid transparent; margin-bottom: -1px; }
	.sub a:hover { color: var(--ink); }
	.sub a.on { color: var(--gold2); border-bottom-color: var(--gold); font-weight: 600; }
</style>
