<!-- Overview (Przegląd) in the modern look. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { bytes } from '#lib/format.js';
	import Verdict from '../Verdict.svelte';
	import Help from '../Help.svelte';
	import Icon from '../Icon.svelte';
	import Timeline from '../Timeline.svelte';
	import AppTile from './AppTile.svelte';
	import CheckNow from './CheckNow.svelte';
	import Head from './Head.svelte';
	import Metrics from './Metrics.svelte';
	import Trend from './Trend.svelte';
	/** @type {{ data: any, action: (a: any) => any }} */
	let { data, action } = $props();
	const main = $derived(data.repos.filter((/** @type {any} */ r) => r.kind !== 'plugin'));
	const plugins = $derived(data.repos.filter((/** @type {any} */ r) => r.kind === 'plugin'));
	const okApps = $derived(data.repos.filter((/** @type {any} */ r) => !r.error && r.ci?.level !== 'bad' && r.ci?.level !== 'warn').length);
	const charts = $derived(data.cards.filter((/** @type {any} */ c) => c.chart));
	const rank = /** @type {Record<string, number>} */ ({ bad: 0, warn: 1 });
	const todo = $derived([...data.attention].sort((a, b) => (rank[a.level] ?? 2) - (rank[b.level] ?? 2)));
	const urgent = $derived(todo.filter((a) => a.level in rank));
	let picked = $state('rate');
	const shown = $derived(charts.find((/** @type {any} */ c) => c.id === picked) ?? charts[0]);
	const UNIT = /** @type {Record<string, (v: number) => string>} */ ({ pct: (v) => `${Math.round(v)}%`, min: (v) => (v >= 1 ? `${Math.floor(v)} min ${Math.round((v % 1) * 60)} s` : `${Math.round(v * 60)} s`), bytes });
	const fyi = $derived(todo.filter((a) => !(a.level in rank)));
	const FEW = 4;
	let all = $state(false), allFyi = $state(false);
	const tr = useTr();
</script>

<div class="lk">
	<Head title="Przegląd" text="Wszystkie aplikacje LisekMovie w jednym miejscu." help="Na górze jest odpowiedź na pytanie, czy wszystko działa. Niżej liczby, rzeczy do zrobienia i każda aplikacja osobno."><CheckNow /></Head>
	{#if !data.ready}
		<Verdict hero v={{ level: 'info', title: 'Pobieram dane z GitHuba…', text: 'Pierwsze sprawdzenie wszystkich repozytoriów trwa kilkanaście sekund. Strona odświeży się sama.' }} />
		<div class="lk-4">{#each Array(4) as _}<div class="card"><span class="skeleton" style="width: 60%; height: 90px"></span></div>{/each}</div>
	{:else}
		<Verdict hero v={{ level: data.summary.level, title: data.summary.title.replace(/^Stan projektu: /, ''), text: urgent.length === 1 ? `${urgent[0].title}. ${urgent[0].text}` : data.summary.text }}>
			{#if urgent.length === 1 && action(urgent[0])}<a class="btn primary" href={action(urgent[0])[0]}>{tr(action(urgent[0])[1])}</a>{/if}
		</Verdict>

		<!-- One problem fits in the verdict; more of them get a card each, all of the same size. -->
		{#if urgent.length > 1}
			<section class="cards" class:two={urgent.length === 2 || urgent.length === 4} aria-label={tr('Do zrobienia')}>
				{#each all ? urgent : urgent.slice(0, FEW) as a}
					{@const go = action(a)}
					<article class="card lk-card lvl-{a.level}">
						<div class="lk-t"><span class="lk-tile"><Icon name={a.level} size={18} /></span><h3>{tr(a.title)}</h3></div>
						<p class="small">{#if a.label}{tr(a.label)}:{' '}{/if}{tr(a.text)}</p>
						{#if a.next}<p class="small mute">{tr(a.next)}</p>{/if}
						{#if go}<a class="btn" href={go[0]}>{tr(go[1])}</a>{/if}
					</article>
				{/each}
			</section>
			{#if urgent.length > FEW}<button class="ghost more" aria-expanded={all} onclick={() => (all = !all)}><Icon name={all ? 'up' : 'chevronDown'} size={16} />{tr(all ? 'Pokaż mniej' : `Pokaż wszystkie (${urgent.length})`)}</button>{/if}
		{/if}

		{#if data.cards.length}<Metrics even bind:selected={() => shown?.id ?? '', (v) => (picked = v)} items={data.cards.map((/** @type {any} */ c) => ({ ...c, level: c.level ?? (c.tone === 'gold' ? undefined : c.tone), pick: !!c.chart }))} />{/if}

		<div class="lk-split even">
			{#if shown}<Trend title={shown.label.replace(' (7 dni)', '')} points={shown.chart.points} fmt={UNIT[shown.chart.unit]} level={shown.tone} />{/if}
			<section class="card lk-card">
				<div class="lk-t"><Icon name="activity" /><h3>{tr('Ostatnie zdarzenia')}</h3><a class="small" href="/aktywnosc">{tr('Wszystkie')}</a></div>
				<Timeline events={data.events} repos={data.repos} limit={3} filters={false} />
			</section>
		</div>

		<div class="lk-h"><h2>{tr('Aplikacje')}</h2><Help text="Każda karta to jeden program: aktualna wersja, ile zmian czeka na wydanie i wynik ostatnich testów." /><span class="small mute">{tr(`${okApps} z ${data.repos.length} bez problemów`)}</span></div>
		<div class={main.length === 4 || main.length > 6 ? 'lk-4' : 'lk-3'}>{#each main as r (r.full_name)}<AppTile {r} mode={data.mode} />{/each}</div>

		<div class:lk-split={fyi.length && plugins.length} class="even">
			{#if fyi.length}
				<section class="card lk-card todo" class:open={allFyi}>
					<div class="lk-t"><Icon name="list" /><h3>{tr('Warto wiedzieć')}</h3><span class="mute small num">{fyi.length}</span></div>
					<ul class="lk-list">
						{#each allFyi ? fyi : fyi.slice(0, 4) as a}
							{@const go = action(a)}
							<li class="lvl-{a.level}">
								<span class="lk-tile"><Icon name={a.level} size={18} /></span>
								<div class="b">
									{#if go}<a href={go[0]}><b>{tr(a.title)}</b></a>{:else}<b>{tr(a.title)}</b>{/if}
									<span class="d">{#if a.label}{tr(a.label)}:{' '}{/if}{tr(a.text)}</span>
								</div>
							</li>
						{/each}
					</ul>
					{#if fyi.length > 4}<button class="ghost" aria-expanded={allFyi} onclick={() => (allFyi = !allFyi)}><Icon name={allFyi ? 'up' : 'chevronDown'} size={16} />{tr(allFyi ? 'Pokaż mniej' : `Pokaż wszystkie (${fyi.length})`)}</button>{/if}
				</section>
			{/if}
			{#if plugins.length}
				<section class="card lk-card">
					<div class="lk-t"><Icon name="puzzle" /><h3>{tr('Pluginy metadanych')}</h3><Help text="Pluginy to dodatki do serwera. Każdy pobiera opisy, plakaty i oceny z jednego serwisu (np. TMDB, AniList). Rzadko się zmieniają, więc „uśpione” to tu normalna rzecz." /></div>
					<ul class="pl">
						{#each plugins as r (r.full_name)}
							{@const l = r.error ? 'warn' : (r.ci?.level ?? 'info')}
							<li class="lvl-{l}"><a href="/app/{r.full_name}"><Icon name={l} size={16} /><span><b>{tr(r.label.replace(/^Plugin /, ''))}</b><span class="xs mute">{tr(r.error ? 'brak dostępu' : l === 'ok' ? 'testy przeszły' : l === 'bad' ? 'błąd testów' : l === 'run' ? 'testy trwają' : l === 'warn' ? 'uwaga' : 'bez testów')}{r.release?.tag ? ' · ' + r.release.tag : ''}</span></span></a></li>
						{/each}
					</ul>
				</section>
			{/if}
		</div>
	{/if}
</div>

<style>
	/* Pairs of cards of the same width and height, filled to the bottom. */
	@media (min-width: 1101px) { .even { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
	.even :global(.plot) { min-height: 150px; }
	/* The whole list scrolls inside its card, so its neighbour does not stretch. */
	@media (min-width: 1101px) { .todo.open .lk-list { flex: none; max-height: 330px; overflow-y: auto; } }
	.cards { display: grid; gap: 14px; grid-template-columns: repeat(3, minmax(0, 1fr)); }
	.cards.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.cards p { margin: 0; }
	.cards .btn { margin-top: auto; align-self: flex-start; }
	@media (max-width: 900px) { .cards, .cards.two { grid-template-columns: minmax(0, 1fr); } }
	.more { align-self: flex-start; }
	.todo .lk-list { flex: 1; }
	.todo > button { margin-top: auto; }
	.b a { color: var(--ink); text-decoration: none; }
	.b a:hover { color: var(--gold-ink); }
	.b b { font-weight: 600; }
	.lk-list > li { align-items: flex-start; }
	.pl { list-style: none; margin: 0; padding: 0; flex: 1; grid-auto-rows: 1fr; display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(min(45%, 170px), 1fr)); }
	.pl a { display: flex; align-items: center; gap: 10px; min-height: 52px; height: 100%; padding: 6px 10px; border: 1px solid var(--line); border-radius: var(--radius); color: var(--ink); text-decoration: none; }
	.pl a:hover { border-color: var(--gold-dim); }
	.pl a > :global(svg) { color: var(--ci); }
	.pl a > span { display: grid; line-height: 1.3; }
	.pl b { font-weight: 600; font-size: var(--t-sm); }
</style>
