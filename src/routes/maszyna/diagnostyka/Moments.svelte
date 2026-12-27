<!-- Everything that happened in the last 7 days on one line of time: failures, added files, actions, lost messages. -->
<script>
	import { dateLocale, useTr } from '#lib/i18n.js';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	/** @type {{ list: import('#lib/server/report.js').Moment[] }} */
	let { list } = $props();
	const tr = useTr();
	const KINDS = /** @type {Record<string, [string, string]>} */ ({ awaria: ['Awarie', 'alert'], pliki: ['Dodane pliki', 'film'], akcja: ['Akcje w panelu', 'user'], wiadomosc: ['Powiadomienia', 'bell'] });
	let kind = $state('all'), shown = $state(12);
	const some = $derived(Object.keys(KINDS).filter((k) => list.some((m) => m.kind === k)));
	const picked = $derived(kind === 'all' ? list : list.filter((m) => m.kind === kind));
	const day = (/** @type {number} */ t) => new Date(t).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
	const hour = (/** @type {number} */ t) => new Date(t).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
</script>

<section class="section" id="os-czasu">
	<header><h2>{tr('Co się działo')}</h2><Help text="Awarie, dodane pliki, akcje w panelu i niedostarczone powiadomienia z ostatnich 7 dni na jednej osi czasu. Pomaga zobaczyć, co było tuż przed problemem." /></header>
	{#if !list.length}<p class="mute">{tr('W ostatnich 7 dniach nic się nie wydarzyło.')}</p>
	{:else}
		{#if some.length > 1}<div class="chips" role="group" aria-label={tr('Co pokazać')}>
			<button class:on={kind === 'all'} aria-pressed={kind === 'all'} onclick={() => { kind = 'all'; shown = 12; }}>{tr('Wszystko')}</button>
			{#each some as k (k)}<button class:on={kind === k} aria-pressed={kind === k} onclick={() => { kind = k; shown = 12; }}><Icon name={KINDS[k][1]} size={16} />{tr(KINDS[k][0])}</button>{/each}
		</div>{/if}
		<ol>
			{#each picked.slice(0, shown) as m, i (`${m.t}${m.kind}${m.title}${i}`)}
				{#if !i || day(m.t) !== day(picked[i - 1].t)}<li class="day">{day(m.t)}</li>{/if}
				<li><time class="num small mute">{hour(m.t)}</time><span class="ic lvl-{m.level}" title={tr(KINDS[m.kind][0])}><Icon name={KINDS[m.kind][1]} size={15} /></span><span class="what"><b>{tr(m.title)}</b>{#if m.text}<span class="small mute">{tr(m.text)}</span>{/if}</span>{#if m.who}<span class="small mute">{m.who}</span>{/if}</li>
			{/each}
		</ol>
		{#if picked.length > shown}<button onclick={() => (shown += 40)}>{tr(`Pokaż więcej (zostało ${picked.length - shown})`)}</button>{/if}
	{/if}
</section>

<style>
	.chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; }
	.chips .on { border-color: var(--gold); background: var(--gold-soft); color: var(--gold-ink); }
	ol { list-style: none; margin: 8px 0 12px; padding: 0; }
	li { display: flex; gap: 10px; align-items: flex-start; padding: 7px 0; }
	.day { font-weight: 600; padding-top: 14px; border-bottom: 1px solid var(--line); }
	time { flex: none; width: 44px; padding-top: 3px; }
	.ic { flex: none; width: 26px; height: 26px; border-radius: 7px; display: grid; place-items: center; background: var(--cs, var(--surface-2)); color: var(--ci, var(--ink-2)); }
	.what { display: grid; flex: 1; min-width: 0; overflow-wrap: anywhere; }
	.what b { font-weight: 550; }
</style>
