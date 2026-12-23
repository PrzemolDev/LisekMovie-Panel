<script>
	import { useTr } from '#lib/i18n.js';
	import AppCard from '#lib/components/AppCard.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import StatCard from '#lib/components/StatCard.svelte';
	import Timeline from '#lib/components/Timeline.svelte';
	import Overview from '#lib/components/look/Overview.svelte';

	/** @type {{ data: any }} */
	let { data } = $props();
	const main = $derived(data.repos.filter((/** @type {any} */ r) => r.kind !== 'plugin'));
	const plugins = $derived(data.repos.filter((/** @type {any} */ r) => r.kind === 'plugin'));
	const urgent = $derived(data.attention.filter((/** @type {any} */ a) => a.level === 'bad' || a.level === 'warn'));
	const fyi = $derived(data.attention.filter((/** @type {any} */ a) => a.level === 'info'));
	const okApps = $derived(data.repos.filter((/** @type {any} */ r) => !r.error && r.ci?.level !== 'bad' && r.ci?.level !== 'warn').length);
	const pluginsOk = $derived(plugins.filter((/** @type {any} */ r) => !r.error && r.ci?.level !== 'bad').length);
	/** Where the button on an alert leads. @param {any} a */
	const action = (a) =>
		a.button ? [a.href, a.button] : a.href ? [a.href, 'Zobacz w Maszynie'] : a.kind === 'access' ? ['/ustawienia?zakladka=repozytoria#repozytoria', 'Otwórz ustawienia'] : a.kind === 'ci' ? [`/app/${a.repo}`, 'Zobacz przyczynę'] : a.kind === 'health' ? ['/zdrowie', 'Otwórz Zdrowie'] : a.kind === 'version' || a.kind === 'release' ? ['/wydania', 'Otwórz Wydania'] : a.repo ? [`/app/${a.repo}`, 'Szczegóły'] : null;
	const tr = useTr();
</script>

<svelte:head><title>{tr("Przegląd · LisekMovie Panel")}</title></svelte:head>

{#if data.look !== 'classic'}
	<Overview {data} {action} />
{:else if !data.ready}
	<Verdict hero v={{ level: 'info', title: 'Pobieram dane z GitHuba…', text: 'Pierwsze sprawdzenie wszystkich repozytoriów trwa kilkanaście sekund. Strona odświeży się sama.' }} />
	<div class="grid-4 gap">{#each Array(4) as _}<div class="card sk"><span class="skeleton" style="width: 50%; height: 14px"></span><span class="skeleton" style="width: 40%; height: 30px"></span><span class="skeleton" style="width: 100%; height: 28px"></span></div>{/each}</div>
{:else}
	<Verdict hero v={{ level: data.summary.level, title: data.summary.title.replace(/^Stan projektu: /, ''), text: data.summary.text }}>
		<span class="chip lvl-{okApps === data.repos.length ? 'ok' : 'info'}"><Icon name="check" size={14} stroke={2.4} />{tr(okApps)} {tr("z")} {tr(data.repos.length)} {tr("aplikacji bez problemów")}</span>
	</Verdict>

	{#if urgent.length}
		<section class="alerts" aria-label={tr("Wymaga uwagi")}>
			{#each urgent as a}
				<article class="card alert lvl-{a.level}">
					<span class="ai"><Icon name={a.level} size={20} /></span>
					<div class="ab">
						<p class="at"><span class="chip lvl-{a.level}">{tr(a.level === 'bad' ? 'Błąd' : 'Uwaga')}</span>{tr(a.title)}</p>
						<p class="ad">{#if a.repo}<a href="/app/{a.repo}">{tr(a.label)}</a>:{tr(' ')}{:else if a.label}{tr(a.label)}:{tr(' ')}{/if}{tr(a.text)}</p>
						{#if a.next}<p class="an">{tr(a.next)}</p>{/if}
						{#if action(a)}<a class="btn {a.level === 'bad' ? 'primary' : ''}" href={action(a)?.[0]}>{tr(action(a)?.[1])}</a>{/if}
					</div>
				</article>
			{/each}
		</section>
	{/if}

	{#if data.cards.length}
		<section class="grid-4 gap" aria-label={tr("Najważniejsze liczby")}>{#each data.cards as c}<StatCard {c} />{/each}</section>
	{/if}

	<section class="section">
		<header><h2>{tr("Aplikacje")}</h2><Help text="Każda karta to jeden program: aktualna wersja, ile zmian czeka na wydanie i wynik ostatnich testów." /></header>
		<div class="grid">{#each main as r (r.full_name)}<AppCard {r} mode={data.mode} />{/each}</div>
	</section>

	<div class="two">
		<section class="card">
			<header class="ch"><h2>{tr("Ostatnie zdarzenia")}</h2><Help text="Wszystko, co się działo we wszystkich repozytoriach: nowe wersje, zmiany w kodzie i wyniki testów, od najnowszych." /><a class="more" href="/aktywnosc">{tr("Wszystkie")}</a></header>
			<Timeline events={data.events} repos={data.repos} limit={8} filters={false} />
		</section>
		{#if plugins.length}
			<section class="card">
				<header class="ch">
					<h2>{tr("Pluginy metadanych")}</h2>
					<Help text="Pluginy to dodatki do serwera. Każdy pobiera opisy, plakaty i oceny z jednego serwisu (np. TMDB, AniList). Rzadko się zmieniają, więc „uśpione” to tu normalna rzecz." />
					<span class="mute small more">{tr(pluginsOk)} {tr("z")} {tr(plugins.length)} {tr("bez problemów")}</span>
				</header>
				<ul class="plist">
					{#each plugins as r (r.full_name)}
						<li><a href="/app/{r.full_name}">{tr(r.label)}</a><span class="mute small num">{tr(r.release?.tag ?? (r.versions?.code ? 'v' + r.versions.code : ''))}</span>{#if r.error}<span class="chip lvl-warn"><Icon name="warn" size={13} />{tr("brak dostępu")}</span>{:else}<span class="chip lvl-{r.ci?.level ?? 'info'}"><Icon name={r.ci?.level ?? 'info'} size={13} />{tr(r.ci?.level === 'ok' ? 'OK' : r.ci?.level === 'bad' ? 'błąd' : r.ci?.level === 'run' ? 'w trakcie' : 'bez testów')}</span>{/if}</li>
					{/each}
				</ul>
			</section>
		{/if}
	</div>

	{#if fyi.length}
		<section class="section">
			<details class="card">
				<summary><Icon name="chevron" size={16} class="chev" /><h2 class="inline">{tr("Warto wiedzieć (")}{tr(fyi.length)})</h2> <span class="mute small">{tr("przypomnienia, nic pilnego")}</span></summary>
				<div class="grid fyi">{#each fyi as a}<div><p class="small mute">{#if a.repo}<a href="/app/{a.repo}">{tr(a.label)}</a>{:else}{tr(a.label)}{/if}</p><Verdict v={a} compact /></div>{/each}</div>
			</details>
		</section>
	{/if}
{/if}

<style>
	.gap { margin-top: var(--gap); }
	.sk { display: flex; flex-direction: column; gap: 10px; min-height: 150px; }
	.alerts { display: grid; gap: var(--gap); grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr)); margin-top: var(--gap); }
	.alert { display: flex; gap: 14px; align-items: flex-start; border-color: color-mix(in srgb, var(--c) 30%, var(--line)); }
	.ai { color: var(--ci); padding-top: 3px; }
	.ab { flex: 1; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
	.at { margin: 0; font-weight: 600; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
	.ad { margin: 0; color: var(--ink-2); }
	.an { margin: 0; font-weight: 600; font-size: var(--t-sm); }
	.ab .btn { margin-top: 4px; }
	.two { display: grid; gap: var(--gap); grid-template-columns: minmax(0, 1.5fr) minmax(min(100%, 300px), 1fr); align-items: start; margin-top: var(--s8); }
	@media (max-width: 1100px) { .two { grid-template-columns: 1fr; } }
	.ch { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
	.ch h2 { font-size: var(--t-md); font-weight: 600; }
	.more { margin-left: auto; font-size: var(--t-sm); }
	.plist { list-style: none; margin: 0; padding: 0; }
	.plist li { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--line); }
	.plist li:last-child { border-bottom: 0; }
	.plist a { flex: 1; font-weight: 600; color: var(--ink); text-decoration: none; }
	.plist a:hover { color: var(--gold-ink); }
	details summary { cursor: pointer; list-style: none; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
	details summary::-webkit-details-marker { display: none; }
	details :global(.chev) { color: var(--gold); transition: transform 0.2s var(--ease); }
	details[open] :global(.chev) { transform: rotate(90deg); }
	.inline { display: inline; font-size: var(--t-md); font-weight: 600; }
	.fyi { margin-top: 14px; }
	.fyi p { margin: 0 0 4px; }
</style>
