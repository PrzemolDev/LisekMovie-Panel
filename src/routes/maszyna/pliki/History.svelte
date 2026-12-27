<!-- The history of added files, opened on demand: what, when, who, how fast and what was really checked. -->
<script>
	import { dateLocale, useTr } from '#lib/i18n.js';
	import { bytes, span } from '#lib/format.js';
	import { up } from '#lib/uploads.svelte.js';
	import Checks from '#lib/components/Checks.svelte';
	import Icon from '#lib/components/Icon.svelte';
	const tr = useTr();
	/** @type {any[]} */
	let rows = $state.raw([]);
	let open = $state(false), more = $state(false), busy = $state(false), q = $state(''), only = $state(''), error = $state(false), nr = 0;
	/** @param {boolean} [next] */
	async function load(next = false) {
		const mine = ++nr;
		busy = true;
		const r = await fetch(`/maszyna/pliki/historia?q=${encodeURIComponent(q.trim())}&state=${only}${next && rows.length ? `&before=${rows.at(-1).id}` : ''}`).then((x) => x.json()).catch(() => null);
		if (mine !== nr) return;
		busy = false;
		error = !r?.rows;
		if (!r?.rows) return;
		rows = next ? [...rows, ...r.rows] : r.rows;
		more = r.more;
	}
	$effect(() => {
		if (!open) return;
		up.finished; q; only;
		const t = setTimeout(() => load(), 250);
		return () => clearTimeout(t);
	});
	const KIND = /** @type {Record<string, string>} */ ({ upload: 'z komputera', inbox: 'z „Do dodania”', auto: 'dodany automatycznie' });
	const STATE = /** @type {Record<string, [string, string]>} */ ({ ok: ['ok', 'Dodany'], bad: ['bad', 'Nie udało się'], cancelled: ['info', 'Anulowany'] });
	const when = (/** @type {number} */ t) => new Date(t).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });
</script>

<details class="card" bind:open>
	<summary><Icon name="clock" size={18} /><b>{tr('Historia dodawania')}</b></summary>
	<div class="tools"><input type="search" aria-label={tr('Szukaj w historii')} placeholder={tr('Szukaj w historii')} bind:value={q} />
		<select aria-label={tr('Pokaż tylko')} bind:value={only}><option value="">{tr('Wszystkie')}</option><option value="ok">{tr('Dodane')}</option><option value="bad">{tr('Nieudane')}</option><option value="cancelled">{tr('Anulowane')}</option></select></div>
	{#if error}<p class="small mute">{tr('Nie udało się odczytać historii.')}</p>
	{:else if !rows.length}<p class="small mute">{tr(busy ? 'Czytam historię…' : q || only ? 'Nic nie pasuje do wyszukiwania.' : 'Tu pojawią się dodane pliki.')}</p>
	{:else}
		<ul>{#each rows as r (r.id)}
			<li><span class="nm"><b>{tr(r.title)}</b><span class="from">{r.path}</span>
				<span class="small mute">{when(r.at)} · {bytes(r.size)}{#if r.seconds > 1}{' · '}{tr(span(r.seconds * 1000))}{' · '}{bytes(r.size / r.seconds)}/s{/if} · {tr(KIND[r.kind] ?? r.kind)} · {r.user}</span>
				{#if r.message}<span class="small">{tr(r.message)}</span>{/if}
				{#if r.state === 'ok'}<Checks checks={r.checks} />{/if}</span>
				<span class="small st lvl-{STATE[r.state]?.[0] ?? 'info'}"><Icon name={STATE[r.state]?.[0] ?? 'info'} size={14} />{tr(STATE[r.state]?.[1] ?? r.state)}</span></li>
		{/each}</ul>
		{#if more}<button disabled={busy} onclick={() => load(true)}>{tr('Pokaż starsze')}</button>{/if}
	{/if}
</details>

<style>
	.card { margin-top: 14px; }
	summary { display: flex; gap: 8px; align-items: center; min-height: 32px; cursor: pointer; }
	.tools { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
	.tools input { flex: 1 1 200px; margin: 0; }
	.tools select { width: auto; margin: 0; }
	ul { list-style: none; margin: 0 0 10px; padding: 0; }
	li { display: flex; flex-wrap: wrap; gap: 4px 14px; justify-content: space-between; padding: 10px 0; border-top: 1px solid var(--line); }
	.nm { flex: 1 1 260px; display: grid; gap: 2px; min-width: 0; }
	.from { font: 12px/1.5 var(--mono); color: var(--ink-3); overflow-wrap: anywhere; }
	.st { display: inline-flex; gap: 5px; align-items: center; font-weight: 600; color: var(--ci); }
</style>
