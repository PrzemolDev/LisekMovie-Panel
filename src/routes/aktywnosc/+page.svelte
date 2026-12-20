<script>
	import { useTr } from '#lib/i18n.js';
	import Help from '#lib/components/Help.svelte';
	import Timeline from '#lib/components/Timeline.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Status from '#lib/components/Status.svelte';
	import { ago } from '#lib/format.js';
	/** @type {{ data: any }} */
	let { data } = $props();
	const age = (/** @type {string} */ iso) => Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
	const tr = useTr();
</script>

<svelte:head><title>{tr("Aktywność · LisekMovie Panel")}</title></svelte:head>

<section class="section">
	<h1>{tr("Aktywność")}</h1>
	<p class="lede">{tr("Co się działo we wszystkich repozytoriach: nowe wersje, zmiany w kodzie (")}<Icon name="bot" size={14} /> {tr("Claude albo")} <Icon name="user" size={14} /> {tr("człowiek) i wyniki testów, od najnowszych, pogrupowane po dniach. Możesz filtrować po aplikacji, rodzaju, czasie i autorze.")}</p>
	<Timeline events={data.events} repos={data.repos} limit={60} />
</section>

<section class="section two">
	<div class="card">
		<header><h2>{tr("Otwarte pull requesty (")}{tr(data.pulls.length)})</h2><Help text="Pull request to propozycja zmian, która czeka na sprawdzenie. Jeśli wisi długo, ktoś powinien go przejrzeć albo zamknąć. Sam w sobie niczego nie blokuje." /></header>
		{#if !data.pulls.length}<p class="empty"><Icon name="ok" size={18} />{tr("Brak. Nic nie czeka na sprawdzenie.")}</p>{/if}
		<ul class="list">{#each data.pulls as p}<li><a href={p.url} target="_blank" rel="noopener">#{tr(p.number)} {tr(p.title)}</a><span class="small mute">{tr(p.label)} · {tr(p.author)} {tr("· otwarty")} {tr(ago(p.created))}{tr(p.labels.length ? ' · ' + p.labels.join(', ') : '')}</span>{#if age(p.created) > 14}<Status s="warn" text="czeka długo" />{/if}</li>{/each}</ul>
	</div>
	<div class="card">
		<header><h2>{tr("Otwarte zgłoszenia (")}{tr(data.issues.length)})</h2><Help text="Zgłoszenie (issue) to zapisany problem albo pomysł. Nie blokuje programu, to lista rzeczy do zrobienia." /></header>
		{#if !data.issues.length}<p class="empty"><Icon name="ok" size={18} />{tr("Brak otwartych zgłoszeń.")}</p>{/if}
		<ul class="list">{#each data.issues as i}<li><a href={i.url} target="_blank" rel="noopener">#{tr(i.number)} {tr(i.title)}</a><span class="small mute">{tr(i.label)} · {tr(i.author)} · {tr(ago(i.created))}{tr(i.comments ? ` · ${i.comments} komentarzy` : '')}{tr(i.labels.length ? ' · ' + i.labels.join(', ') : '')}</span></li>{/each}</ul>
	</div>
</section>

<section class="section">
	<header><h2>{tr("Uśpione repozytoria")}</h2><Help text="Repozytoria, w których nikt nic nie zmieniał od dłuższego czasu (próg ustawisz w Ustawieniach). To tylko przypomnienie: pluginy często po prostu działają i nie potrzebują zmian." /></header>
	{#if !data.dormant.length}<p class="empty"><Icon name="ok" size={18} />{tr("Brak: wszędzie coś się działo w ostatnich")} {tr(data.dormantDays)} {tr("dniach.")}</p>{/if}
	<ul class="list card flat">{#each data.dormant as d}<li><a href="/app/{d.full_name}">{tr(d.label)}</a><Status s="info" text="cisza od {d.days} dni" /></li>{/each}</ul>
</section>

<style>
	.two { display: grid; gap: 24px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); }
	.two header { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
	.two h2 { font-size: var(--t-lg); }
	.empty { display: flex; gap: 8px; align-items: center; color: var(--ok-ink); }
	.list.card:empty { display: none; }
	.list { list-style: none; padding: 0; margin: 0; }
	.list li { display: flex; gap: 6px 10px; align-items: center; padding: 7px 0; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
	.list a { color: var(--ink); flex: 1 1 260px; text-decoration: none; }
	.list a:hover { color: var(--gold-ink); }
</style>
