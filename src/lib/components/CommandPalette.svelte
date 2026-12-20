<!-- Ctrl+K: jump to any page, app, settings section or help topic by typing. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { goto } from '$app/navigation';
	import Icon from './Icon.svelte';
	/** @type {{ open: boolean, items: {label: string, hint?: string, href: string, icon: string, group: string}[], onclose: () => void }} */
	let { open = $bindable(), items, onclose } = $props();
	let q = $state('');
	let sel = $state(0);
	/** @type {HTMLInputElement|undefined} */
	let input = $state();
	const norm = (/** @type {string} */ s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l');
	const found = $derived.by(() => {
		const t = norm(q.trim());
		const r = t ? items.filter((i) => norm(`${i.label} ${i.hint ?? ''} ${i.group}`).includes(t)) : items;
		return r.slice(0, 40);
	});
	$effect(() => {
		if (open) {
			q = '';
			sel = 0;
			queueMicrotask(() => input?.focus());
		}
	});
	$effect(() => {
		q;
		sel = 0;
	});
	function go(/** @type {any} */ i) {
		if (!i) return;
		onclose();
		goto(i.href);
	}
	function key(/** @type {KeyboardEvent} */ e) {
		if (e.key === 'ArrowDown') { sel = Math.min(found.length - 1, sel + 1); e.preventDefault(); }
		else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); e.preventDefault(); }
		else if (e.key === 'Enter') { go(found[sel]); e.preventDefault(); }
		else if (e.key === 'Escape') { onclose(); e.preventDefault(); }
	}
	const tr = useTr();
</script>

{#if open}
	<div class="scrim" role="presentation" onclick={onclose}></div>
	<div class="pal rise" role="dialog" aria-modal="true" aria-label={tr("Szukaj w panelu")}>
		<div class="in"><Icon name="search" size={18} /><input bind:this={input} bind:value={q} onkeydown={key} placeholder={tr("Szukaj aplikacji, usług, ustawień…")} aria-label={tr("Szukaj")} role="combobox" aria-expanded="true" aria-controls="pal-list" aria-activedescendant={found[sel] ? `pal-${sel}` : undefined} /><kbd>{tr("Esc")}</kbd></div>
		<ul id="pal-list" role="listbox">
			{#each found as i, n}
				{#if n === 0 || found[n - 1].group !== i.group}<li class="g" role="presentation">{tr(i.group)}</li>{/if}
				<li id="pal-{n}" role="option" aria-selected={n === sel} class:on={n === sel}>
					<button type="button" onclick={() => go(i)} onmousemove={() => (sel = n)}><Icon name={i.icon} size={16} /><span class="l">{tr(i.label)}</span>{#if i.hint}<span class="h">{tr(i.hint)}</span>{/if}</button>
				</li>
			{:else}
				<li class="none">{tr("Nic nie znaleziono. Spróbuj innego słowa.")}</li>
			{/each}
		</ul>
	</div>
{/if}

<style>
	.scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); z-index: 70; }
	.pal { position: fixed; z-index: 71; left: 50%; top: 12vh; transform: translateX(-50%); width: min(640px, calc(100vw - 24px)); background: var(--surface); border: 1px solid var(--line-strong); border-radius: var(--radius-lg); box-shadow: var(--shadow-pop); overflow: hidden; }
	.in { display: flex; align-items: center; gap: 10px; padding: 0 14px; border-bottom: 1px solid var(--line); color: var(--ink-3); }
	.in input { border: 0; background: transparent; min-height: 54px; padding: 0; font-size: 17px; box-shadow: none; }
	kbd { font: 600 11px var(--font); border: 1px solid var(--line-strong); border-radius: 5px; padding: 2px 6px; color: var(--ink-3); }
	ul { list-style: none; margin: 0; padding: 6px; max-height: 60vh; overflow: auto; }
	.g { font-size: var(--t-xs); color: var(--ink-3); font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; padding: 10px 10px 4px; }
	li button { all: unset; box-sizing: border-box; width: 100%; display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: var(--radius-sm); cursor: pointer; color: var(--ink-2); }
	li.on button { background: var(--gold-soft); color: var(--ink); }
	.l { font-weight: 600; color: var(--ink); }
	.h { margin-left: auto; font-size: var(--t-xs); color: var(--ink-3); }
	.none { padding: 18px; color: var(--ink-3); }
</style>
