<script>
	import Help from '#lib/components/Help.svelte';
	import Timeline from '#lib/components/Timeline.svelte';
	import { ago } from '#lib/format.js';
	/** @type {{ data: any }} */
	let { data } = $props();
	const age = (/** @type {string} */ iso) => Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
</script>

<svelte:head><title>Aktywność · LisekMovie Panel</title></svelte:head>

<section class="section">
	<header><h1>Aktywność</h1></header>
	<p class="lede">Co się działo we wszystkich repozytoriach: nowe wersje, zmiany w kodzie (🤖 Claude albo 👤 człowiek) i wyniki testów. Możesz filtrować po aplikacji, rodzaju, czasie i autorze.</p>
	<Timeline events={data.events} repos={data.repos} limit={60} />
</section>

<section class="section two">
	<div>
		<header><h2>Otwarte pull requesty ({data.pulls.length})</h2><Help text="Pull request to propozycja zmian, która czeka na sprawdzenie. Jeśli wisi długo, ktoś powinien go przejrzeć albo zamknąć. Sam w sobie niczego nie blokuje." /></header>
		{#if !data.pulls.length}<p class="mute">Brak. Nic nie czeka na sprawdzenie.</p>{/if}
		<ul class="list">{#each data.pulls as p}<li><a href={p.url} target="_blank" rel="noopener">#{p.number} {p.title}</a><span class="small mute">{p.label} · {p.author} · otwarty {ago(p.created)}{age(p.created) > 14 ? ' · ⚠️ czeka długo' : ''}{p.labels.length ? ' · ' + p.labels.join(', ') : ''}</span></li>{/each}</ul>
	</div>
	<div>
		<header><h2>Otwarte zgłoszenia ({data.issues.length})</h2><Help text="Zgłoszenie (issue) to zapisany problem albo pomysł. Nie blokuje programu, to lista rzeczy do zrobienia." /></header>
		{#if !data.issues.length}<p class="mute">Brak otwartych zgłoszeń.</p>{/if}
		<ul class="list">{#each data.issues as i}<li><a href={i.url} target="_blank" rel="noopener">#{i.number} {i.title}</a><span class="small mute">{i.label} · {i.author} · {ago(i.created)}{i.comments ? ` · ${i.comments} komentarzy` : ''}{i.labels.length ? ' · ' + i.labels.join(', ') : ''}</span></li>{/each}</ul>
	</div>
</section>

<section class="section">
	<header><h2>Uśpione repozytoria</h2><Help text="Repozytoria, w których nikt nic nie zmieniał od dłuższego czasu (próg ustawisz w Ustawieniach). To tylko przypomnienie: pluginy często po prostu działają i nie potrzebują zmian." /></header>
	{#if !data.dormant.length}<p class="mute">Brak: wszędzie coś się działo w ostatnich {data.dormantDays} dniach.</p>{/if}
	<ul class="list">{#each data.dormant as d}<li><a href="/app/{d.full_name}">{d.label}</a><span class="small mute">ostatnia zmiana {d.days} dni temu</span></li>{/each}</ul>
</section>

<style>
	.two { display: grid; gap: 24px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); }
	.two header { display: flex; align-items: baseline; gap: 6px; margin-bottom: 8px; }
	.list { list-style: none; padding: 0; margin: 0; }
	.list li { display: flex; gap: 10px; align-items: baseline; padding: 7px 0; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
	.list a { color: var(--ink); flex: 1 1 260px; text-decoration: none; }
	.list a:hover { color: var(--gold-ink); }
</style>
