<!-- Ranking: each row has a name, a value and a bar measured against the biggest one. -->
<script>
	import { useTr } from '#lib/i18n.js';
	/** @type {{ rows: { label: string, value: string, n: number, level?: string, href?: string, note?: string }[] }} */
	let { rows } = $props();
	const max = $derived(Math.max(1e-9, ...rows.map((r) => r.n)));
	const tr = useTr();
</script>

<ul>
	{#each rows as r}
		<li class={r.level ? 'lvl-' + r.level : ''}>
			<div class="lk-pair">{#if r.href}<a href={r.href}>{tr(r.label)}</a>{:else}<span>{tr(r.label)}</span>{/if}<span class="num">{tr(r.value)}</span></div>
			<span class="bar" aria-hidden="true"><span style="width:{(r.n / max) * 100}%"></span></span>
			{#if r.note}<span class="xs mute">{tr(r.note)}</span>{/if}
		</li>
	{/each}
</ul>

<style>
	ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
	li { display: grid; gap: 6px; --c: var(--accent-c, var(--gold)); }
	li.lvl-ok { --c: var(--ok); } li.lvl-warn { --c: var(--warn); } li.lvl-bad { --c: var(--bad); } li.lvl-run { --c: var(--run); } li.lvl-info { --c: var(--info); }
	.bar { height: 5px; }
	a { color: var(--ink-2); }
</style>
