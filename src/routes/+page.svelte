<script>
	import AppCard from '#lib/components/AppCard.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Help from '#lib/components/Help.svelte';
	import Timeline from '#lib/components/Timeline.svelte';
	import { LEVEL_ICON } from '#lib/format.js';

	/** @type {{ data: any }} */
	let { data } = $props();
	const main = $derived(data.repos.filter((/** @type {any} */ r) => r.kind !== 'plugin'));
	const plugins = $derived(data.repos.filter((/** @type {any} */ r) => r.kind === 'plugin'));
	const urgent = $derived(data.attention.filter((/** @type {any} */ a) => a.level === 'bad' || a.level === 'warn'));
	const fyi = $derived(data.attention.filter((/** @type {any} */ a) => a.level === 'info'));
	const pluginsOk = $derived(plugins.filter((/** @type {any} */ r) => !r.error && r.ci?.level !== 'bad').length);
</script>

{#if !data.ready}
	<section class="hero lvl-info"><h1>Pobieram dane z GitHuba…</h1><p>Pierwsze sprawdzenie wszystkich repozytoriów trwa kilkanaście sekund. Strona odświeży się sama.</p></section>
{:else}
	<section class="hero lvl-{data.summary.level}">
		<div class="head">
			<span class="big" aria-hidden="true">{LEVEL_ICON[data.summary.level]}</span>
			<div>
				<h1>{data.summary.title}</h1>
				<p>{data.summary.text}</p>
			</div>
		</div>
		{#if urgent.length}
			<h2 class="sub">Wymaga uwagi <Help text="Tylko rzeczy, którymi warto się zająć. Przy każdej jest opis, co się stało, i co możesz zrobić. ❌ = coś się zepsuło, ⚠️ = uwaga, ale program działa." /></h2>
			<div class="att">
				{#each urgent as a}
					<div>
						<p class="small mute">{#if a.repo}<a href="/app/{a.repo}">{a.label}</a>{:else}{a.label}{/if}</p>
						<Verdict v={a} compact />
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<section class="section">
		<header><h2>Aplikacje</h2><Help text="Każda karta to jeden program. Kolor paska u góry: zielony = testy OK, pomarańczowy = uwaga, czerwony = coś się zepsuło, niebieski = testy trwają." /></header>
		<div class="grid">{#each main as r (r.full_name)}<AppCard {r} mode={data.mode} />{/each}</div>
	</section>

	{#if plugins.length}
		<section class="section">
			<header>
				<h2>Pluginy metadanych</h2>
				<Help text="Pluginy to dodatki do serwera. Każdy pobiera opisy, plakaty i oceny z jednego serwisu (np. TMDB, AniList). Rzadko się zmieniają, więc „uśpione” to tu normalna rzecz." />
				<span class="mute small">{pluginsOk} z {plugins.length} bez problemów</span>
			</header>
			<div class="grid plugins">{#each plugins as r (r.full_name)}<AppCard {r} mode={data.mode} compact />{/each}</div>
		</section>
	{/if}

	{#if fyi.length}
		<section class="section">
			<details>
				<summary><h2 class="inline">Warto wiedzieć ({fyi.length})</h2> <span class="mute small">przypomnienia, nic pilnego</span></summary>
				<div class="grid fyi">{#each fyi as a}<div><p class="small mute">{#if a.repo}<a href="/app/{a.repo}">{a.label}</a>{:else}{a.label}{/if}</p><Verdict v={a} compact /></div>{/each}</div>
			</details>
		</section>
	{/if}

	<section class="section">
		<header><h2>Ostatnie wydarzenia</h2><Help text="Wszystko, co się działo we wszystkich repozytoriach: nowe wersje, zmiany w kodzie i wyniki testów, od najnowszych." /></header>
		<Timeline events={data.events} repos={data.repos} limit={15} />
	</section>
{/if}

<style>
	.hero { margin-top: 22px; padding: 26px; border-radius: 18px; background: radial-gradient(ellipse at top left, color-mix(in srgb, var(--c) 22%, transparent), transparent 60%), var(--card); border: 1px solid color-mix(in srgb, var(--c) 45%, var(--line)); }
	.head { display: flex; gap: 18px; align-items: center; }
	.big { font-size: 54px; }
	.hero h1 { color: var(--c); }
	.hero p { font-size: 17px; }
	.sub { margin: 22px 0 10px; font-size: 18px; }
	.att { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr)); }
	.att p, .fyi p { margin: 0 0 4px; }
	.plugins { grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); }
	details summary { cursor: pointer; list-style: none; display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
	details summary::before { content: '▸'; color: var(--gold); }
	details[open] summary::before { content: '▾'; }
	.inline { display: inline; }
	.fyi { margin-top: 12px; }
	@media (max-width: 600px) { .big { font-size: 38px; } .hero { padding: 18px; } }
</style>
