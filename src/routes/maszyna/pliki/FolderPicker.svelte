<!-- Choosing a folder by clicking through it, instead of typing a path. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from '#lib/components/Icon.svelte';
	import { readFolder } from './ls.js';
	/** `hide`: folders that cannot be the target (the ones being moved). @type {{ roots: any[], value: string, hide?: string[] }} */
	let { roots, value = $bindable(''), hide = [] } = $props();
	const tr = useTr();
	const root = $derived(roots.filter((r) => value === r.path || value.startsWith(r.path + '/')).sort((a, b) => b.path.length - a.path.length)[0] ?? null);
	const parts = $derived.by(() => {
		if (!root) return [];
		let p = root.path;
		return [{ label: root.label, path: p }, ...value.slice(p.length).split('/').filter(Boolean).map((x) => ({ label: x, path: (p += '/' + x) }))];
	});
	/** @type {string[]|null} */
	let folders = $state(null);
	let error = $state('');
	$effect(() => {
		const at = value;
		folders = null;
		error = '';
		if (!at) return;
		let live = true;
		readFolder(at).then((r) => {
			if (!live) return;
			error = r.error ?? '';
			folders = r.entries.filter((e) => e.dir && !hide.includes(`${at}/${e.name}`)).map((e) => e.name).sort((a, b) => a.localeCompare(b, 'pl'));
		});
		return () => { live = false; };
	});
</script>

<div class="picker">
	<div class="rootsel">
		{#each roots as r}<button type="button" class:on={root?.path === r.path} aria-pressed={root?.path === r.path} onclick={() => (value = r.path)}><Icon name={r.kind === 'upload' ? 'upload' : r.type === 'tv_shows' ? 'tv' : r.type === 'music' ? 'music' : r.kind === 'media' ? 'film' : 'folder'} size={16} />{tr(r.label)}</button>{/each}
	</div>
	{#if root}
		<nav aria-label={tr('Wybrany folder')}>{#each parts as c, i}{#if i}<Icon name="chevron" size={14} />{/if}<button type="button" class="ghost" aria-current={i === parts.length - 1 ? 'location' : undefined} onclick={() => (value = c.path)}>{i ? c.label : tr(c.label)}</button>{/each}</nav>
		<ul>
			{#if error}<li class="note"><Icon name="warn" size={16} />{tr(error)}</li>
			{:else if !folders}<li class="note"><Icon name="spinner" size={16} class="spin" />{tr('Czytam folder…')}</li>
			{:else}
				{#each folders as f}<li><button type="button" class="ghost" onclick={() => (value = `${value}/${f}`)}><Icon name="folder" size={16} /><span>{f}</span><Icon name="chevron" size={16} /></button></li>
				{:else}<li class="note">{tr('Nie ma tu innych folderów. Pliki trafią właśnie tutaj.')}</li>{/each}
			{/if}
		</ul>
	{/if}
</div>

<style>
	.picker { display: grid; gap: 10px; }
	.rootsel { display: flex; flex-wrap: wrap; gap: 8px; }
	.rootsel button { min-height: 44px; }
	.rootsel .on { border-color: var(--gold); background: var(--gold-soft); color: var(--gold-ink); }
	nav { display: flex; flex-wrap: wrap; align-items: center; }
	nav button { padding: 0 8px; white-space: normal; text-align: left; }
	nav [aria-current] { color: var(--ink); }
	ul { list-style: none; margin: 0; padding: 4px; height: 200px; overflow-y: auto; border: 1px solid var(--line); border-radius: var(--radius); background: var(--bg-bar); }
	li button { width: 100%; min-height: 44px; justify-content: flex-start; font-weight: 500; }
	li span { flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; }
	.note { display: flex; gap: 8px; align-items: center; padding: 12px; color: var(--ink-3); font-size: var(--t-sm); }
</style>
