<!-- History of failures on the machine: what broke, when, for how long and what helped. -->
<script>
	import { dateLocale, useTr } from '#lib/i18n.js';
	import { plural } from '#lib/format.js';
	import Help from './Help.svelte';
	import Icon from './Icon.svelte';
	import Status from './Status.svelte';
	import Verdict from './Verdict.svelte';
	/** @type {{ d: { list: any[], often: { key: string, title: string, n: number }[], month: number, total: number } }} */
	let { d } = $props();
	const ICON = /** @type {Record<string, string>} */ ({ service: 'server', disk: 'disk', smart: 'disk', temp: 'temp', unit: 'layers', update: 'download', down: 'network' });
	const when = (/** @type {number} */ t) => new Date(t).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
	/** @param {any} i */
	function lasted(i) {
		const m = Math.round(((i.end ?? Date.now()) - i.start) / 60e3);
		if (m < 1) return 'mniej niż minutę';
		const h = Math.floor(m / 60), days = Math.floor(h / 24);
		return days ? `${days} d ${h % 24} h` : h ? `${h} h ${m % 60} min` : `${m} min`;
	}
	const open = $derived(d.list.filter((i) => !i.end).length);
	const tr = useTr();
</script>

<section class="section" id="historia">
	<header><h2>{tr('Historia awarii')}</h2><Help text="Panel zagląda do maszyny co minutę i zapisuje, kiedy coś się zepsuło, ile to trwało i co pomogło. Gdy panel jest wyłączony, nic nie zapisuje, więc krótkiej awarii z tego czasu tu nie będzie. Wpisy są trzymane ponad rok." />
		{#if d.total}<span class="small mute">{tr('Ostatnie 30 dni:')} {d.month}</span>{/if}
	</header>
	{#each d.often as o (o.key)}
		<div class="often"><Verdict compact v={{ level: 'warn', title: `To się powtarza: ${o.n} razy w 30 dni`, text: o.title, next: 'Sama naprawa nie usuwa przyczyny. Pobierz raport diagnostyczny i pokaż go Claude’owi albo koledze.' }} /></div>
	{/each}
	{#if !d.list.length}
		<div class="card none"><Icon name="ok" size={22} /><div><strong>{tr('Nie ma żadnych zapisanych awarii')}</strong><p class="small">{tr('Panel zaczyna zapisywać od tej wersji. Gdy coś się zepsuje, pojawi się tutaj.')}</p></div></div>
	{:else}
		<div class="card flat tbl">
			<table class="stack">
				<thead><tr><th>{tr('Co się stało')}</th><th>{tr('Kiedy')}</th><th>{tr('Jak długo')}</th><th>{tr('Co pomogło')}</th></tr></thead>
				<tbody>
					{#each d.list as i (i.id)}
						<tr>
							<td data-l="Co się stało"><span class="t"><span class="ic lvl-{i.end ? 'ok' : i.level}" aria-hidden="true"><Icon name={ICON[i.kind] ?? 'alert'} size={16} /></span><b>{tr(i.title)}</b></span></td>
							<td data-l="Kiedy" class="num">{when(i.start)}</td>
							<td data-l="Jak długo" class="num">{#if i.end}{i.gap ? '~ ' : ''}{tr(lasted(i))}{#if i.gap}<small>{tr('w przybliżeniu, panel był wtedy wyłączony')}</small>{/if}{:else}<Status s={i.level} text="trwa nadal" /><small>{tr(lasted(i))}</small>{/if}</td>
							<td data-l="Co pomogło" class:none-yet={!i.end}>{#if !i.end}—{:else if i.helped}{tr(i.helped)}{#if i.by}<small>{i.by}</small>{/if}{:else}<span class="mute">{tr('Minęło samo albo naprawiono poza panelem')}</span>{/if}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if open}<p class="small mute">{tr('Trwa teraz:')} {open}</p>{/if}
		{#if d.total > d.list.length}<p><a class="btn ghost" href="/maszyna/diagnostyka?historia=cala#historia" data-sveltekit-noscroll><Icon name="down" size={16} />{tr('Pokaż całą historię')} ({d.total} {tr(plural(d.total, 'wpis', 'wpisy', 'wpisów'))})</a></p>{/if}
	{/if}
</section>

<style>
	.often { margin-bottom: 10px; }
	.none { display: flex; gap: 14px; align-items: center; }
	.none > :global(.ico) { color: var(--ok-ink); flex: none; }
	.none p { margin: 2px 0 0; color: var(--ink-2); }
	.t { display: inline-flex; gap: 10px; align-items: center; }
	.ic { flex: none; width: 30px; height: 30px; border-radius: 8px; display: grid; place-items: center; background: var(--cs); color: var(--ci); }
	.num { font-variant-numeric: tabular-nums; }
	@media (max-width: 700px) { .none-yet { display: none; } }
	small { display: block; color: var(--ink-3); }
</style>
