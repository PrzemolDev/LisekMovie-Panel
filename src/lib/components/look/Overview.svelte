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
	import Facts from './Facts.svelte';
	import Head from './Head.svelte';
	import Metrics from './Metrics.svelte';
	import Trend from './Trend.svelte';
	/** @type {{ data: any, action: (a: any) => any }} */
	let { data, action } = $props();
	const main = $derived(data.repos.filter((/** @type {any} */ r) => r.kind !== 'plugin'));
	const plugins = $derived(data.repos.filter((/** @type {any} */ r) => r.kind === 'plugin'));
	const okApps = $derived(data.repos.filter((/** @type {any} */ r) => !r.error && r.ci?.level !== 'bad' && r.ci?.level !== 'warn').length);
	const ahead = $derived(main.reduce((/** @type {number} */ n, /** @type {any} */ r) => n + (r.ahead ?? 0), 0));
	const server = $derived(data.cards.find((/** @type {any} */ c) => c.id === 'server'));
	const charts = $derived(data.cards.filter((/** @type {any} */ c) => c.chart));
	const rank = /** @type {Record<string, number>} */ ({ bad: 0, warn: 1 });
	const todo = $derived([...data.attention].sort((a, b) => (rank[a.level] ?? 2) - (rank[b.level] ?? 2)));
	const urgent = $derived(todo.filter((a) => a.level in rank));
	let picked = $state('rate');
	const shown = $derived(charts.find((/** @type {any} */ c) => c.id === picked) ?? charts[0]);
	const UNIT = /** @type {Record<string, (v: number) => string>} */ ({ pct: (v) => `${Math.round(v)}%`, min: (v) => (v >= 1 ? `${Math.floor(v)} min ${Math.round((v % 1) * 60)} s` : `${Math.round(v * 60)} s`), bytes });
	const FEW = 3;
	let all = $state(false);
	const tr = useTr();
</script>

<div class="lk">
	<Head title="Przegląd" text="Wszystkie aplikacje LisekMovie w jednym miejscu." help="Na górze jest odpowiedź na pytanie, czy wszystko działa. Niżej liczby, rzeczy do zrobienia i każda aplikacja osobno."><CheckNow /></Head>
	{#if !data.ready}
		<Verdict hero v={{ level: 'info', title: 'Pobieram dane z GitHuba…', text: 'Pierwsze sprawdzenie wszystkich repozytoriów trwa kilkanaście sekund. Strona odświeży się sama.' }} />
		<div class="lk-4">{#each Array(4) as _}<div class="card"><span class="skeleton" style="width: 60%; height: 90px"></span></div>{/each}</div>
	{:else}
		<Facts items={[
			['ok', 'Aplikacje bez problemów', `${okApps} z ${data.repos.length}`, okApps === data.repos.length ? 'ok' : 'warn'],
			['server', 'Serwer LisekMovie', server?.value ?? 'nie ustawiono adresu', server?.level],
			['tag', 'Zmiany czekające na wydanie', ahead]
		]} />
		<Verdict hero v={{ level: data.summary.level, title: data.summary.title.replace(/^Stan projektu: /, ''), text: data.summary.text }}>
			{#if urgent[0] && action(urgent[0])}<a class="btn primary" href={action(urgent[0])[0]}>{tr(action(urgent[0])[1])}</a>{/if}
		</Verdict>

		<div class="lk-split even">
			<!-- The numbers and a low chart together are as tall as the list; next to a longer list the numbers take two rows. -->
			<div class="nums" class:two={todo.length > 2} style="--cols:{Math.ceil(data.cards.length / 2)}">
				{#if data.cards.length}<Metrics bind:selected={() => shown?.id ?? '', (v) => (picked = v)} items={data.cards.map((/** @type {any} */ c) => ({ ...c, level: c.level ?? (c.tone === 'gold' ? undefined : c.tone), pick: !!c.chart }))} />{/if}
				{#if shown}<Trend title={shown.label.replace(' (7 dni)', '')} points={shown.chart.points} fmt={UNIT[shown.chart.unit]} level={shown.tone} />{/if}
			</div>
			<section class="card lk-card todo" class:all={all || todo.length <= FEW} class:open={all}>
				<div class="lk-t"><Icon name="list" /><h3>{tr('Do zrobienia')}</h3>{#if todo.length}<span class="mute small num">{todo.length}</span>{/if}</div>
				<ul class="lk-list">
					{#each all ? todo : todo.slice(0, FEW) as a}
						{@const go = action(a)}
						<li class="lvl-{a.level}">
							<span class="lk-tile"><Icon name={a.level} size={18} /></span>
							<div class="b">
								{#if go}<a href={go[0]}><b>{tr(a.title)}</b></a>{:else}<b>{tr(a.title)}</b>{/if}
								<span class="d">{#if a.label}{tr(a.label)}:{' '}{/if}{tr(a.text)}</span>
								{#if a.next}<span class="d nx">{tr(a.next)}</span>{/if}
							</div>
						</li>
					{:else}
						<li><p class="lk-empty"><Icon name="ok" size={18} />{tr('Nic nie wymaga uwagi.')}</p></li>
					{/each}
				</ul>
				{#if todo.length > FEW}<button class="ghost" aria-expanded={all} onclick={() => (all = !all)}><Icon name={all ? 'up' : 'chevronDown'} size={16} />{tr(all ? 'Pokaż mniej' : `Pokaż wszystkie (${todo.length})`)}</button>{/if}
			</section>
		</div>

		<div class="lk-h"><h2>{tr('Aplikacje')}</h2><Help text="Każda karta to jeden program: aktualna wersja, ile zmian czeka na wydanie i wynik ostatnich testów." /></div>
		<div class={main.length === 4 || main.length > 6 ? 'lk-4' : 'lk-3'}>{#each main as r (r.full_name)}<AppTile {r} mode={data.mode} />{/each}</div>

		<div class="lk-split even">
			<section class="card lk-card">
				<div class="lk-t"><Icon name="activity" /><h3>{tr('Ostatnie zdarzenia')}</h3><a class="small" href="/aktywnosc">{tr('Wszystkie')}</a></div>
				<Timeline events={data.events} repos={data.repos} limit={6} filters={false} />
			</section>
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
	.nums { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
	.nums > :global(.ms) { gap: 14px; }
	.nums > :global(.trend) { flex: 1; }
	.nums :global(.plot) { min-height: 110px; }
	@media (min-width: 1101px) {
		/* The whole list scrolls inside its card, so the chart stays low. */
		.todo.open .lk-list { flex: none; max-height: 330px; overflow-y: auto; }
		.nums.two > :global(.ms) { grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); }
		.nums.two > :global(.ms > :last-child:nth-child(2n+3)) { grid-column: span 2; }
	}
	@media (max-width: 700px) { .nums > :global(.ms > :last-child:nth-child(2n+3)) { grid-column: span 2; } }
	.todo .lk-list { flex: 1; }
	.todo > button { margin-top: auto; }
	/* Shortened, so that long texts do not make this card taller than the chart; the whole text after "show all". */
	.todo:not(.all) .d { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	.todo:not(.all) .d:not(.nx) { -webkit-line-clamp: 1; line-clamp: 1; }
	.b a { color: var(--ink); text-decoration: none; }
	.b a:hover { color: var(--gold-ink); }
	.b b { font-weight: 600; }
	.nx { color: var(--ink-2); }
	.lk-list > li { align-items: flex-start; }
	.pl { list-style: none; margin: 0; padding: 0; flex: 1; grid-auto-rows: 1fr; display: grid; gap: 8px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
	.pl a { display: flex; align-items: center; gap: 10px; min-height: 52px; height: 100%; padding: 6px 10px; border: 1px solid var(--line); border-radius: var(--radius); color: var(--ink); text-decoration: none; }
	.pl a:hover { border-color: var(--gold-dim); }
	.pl a > :global(svg) { color: var(--ci); }
	.pl a > span { display: grid; line-height: 1.3; }
	.pl b { font-weight: 600; font-size: var(--t-sm); }
</style>
