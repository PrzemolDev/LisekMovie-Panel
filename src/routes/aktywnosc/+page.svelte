<script>
	import { useTr } from '#lib/i18n.js';
	import Help from '#lib/components/Help.svelte';
	import Timeline from '#lib/components/Timeline.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Status from '#lib/components/Status.svelte';
	import Bars from '#lib/components/look/Bars.svelte';
	import CheckNow from '#lib/components/look/CheckNow.svelte';
	import DayBars from '#lib/components/look/DayBars.svelte';
	import Facts from '#lib/components/look/Facts.svelte';
	import Head from '#lib/components/look/Head.svelte';
	import { ago, plural } from '#lib/format.js';
	/** @type {{ data: any }} */
	let { data } = $props();
	const age = (/** @type {string} */ iso) => Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
	// Modern look: "today" counts from midnight, "7 days" is today and the six days before.
	const since = (/** @type {number} */ days) => {
		const d = new Date();
		d.setHours(0, 0, 0, 0);
		d.setDate(d.getDate() - days + 1);
		return data.events.filter((/** @type {any} */ e) => new Date(e.at) >= d);
	};
	const failed = $derived(since(1).filter((/** @type {any} */ e) => e.type === 'ci' && e.level === 'bad').length);
	const busy = $derived.by(() => {
		/** @type {Map<string, any>} */
		const by = new Map();
		for (const e of since(7)) {
			const r = by.get(e.repo) ?? { label: e.label, n: 0, href: `/app/${e.repo}` };
			r.n++;
			by.set(e.repo, r);
		}
		return [...by.values()].sort((a, b) => b.n - a.n).slice(0, 6).map((r) => ({ ...r, value: `${r.n} ${plural(r.n, 'zdarzenie', 'zdarzenia', 'zdarzeń')}` }));
	});
	const tr = useTr();
</script>

<svelte:head><title>{tr("Aktywność · LisekMovie Panel")}</title></svelte:head>

{#snippet pulls()}
	{#if !data.pulls.length}<p class="empty"><Icon name="ok" size={18} />{tr("Brak. Nic nie czeka na sprawdzenie.")}</p>{/if}
		<ul class="list">{#each data.pulls as p}<li><a href={p.url} target="_blank" rel="noopener">#{tr(p.number)} {tr(p.title)}</a><span class="small mute">{tr(p.label)} · {tr(p.author)} {tr("· otwarty")} {tr(ago(p.created))}{tr(p.labels.length ? ' · ' + p.labels.join(', ') : '')}</span>{#if age(p.created) > 14}<Status s="warn" text="czeka długo" />{/if}</li>{/each}</ul>
{/snippet}

{#snippet issues()}
	{#if !data.issues.length}<p class="empty"><Icon name="ok" size={18} />{tr("Brak otwartych zgłoszeń.")}</p>{/if}
		<ul class="list">{#each data.issues as i}<li><a href={i.url} target="_blank" rel="noopener">#{tr(i.number)} {tr(i.title)}</a><span class="small mute">{tr(i.label)} · {tr(i.author)} · {tr(ago(i.created))}{tr(i.comments ? ` · ${i.comments} komentarzy` : '')}{tr(i.labels.length ? ' · ' + i.labels.join(', ') : '')}</span></li>{/each}</ul>
{/snippet}

{#snippet dormant()}
	{#if !data.dormant.length}<p class="empty"><Icon name="ok" size={18} />{tr("Brak: wszędzie coś się działo w ostatnich")} {tr(data.dormantDays)} {tr("dniach.")}</p>{/if}
	<ul class="list card flat">{#each data.dormant as d}<li><a href="/app/{d.full_name}">{tr(d.label)}</a><Status s="info" text="cisza od {d.days} dni" /></li>{/each}</ul>
{/snippet}

{#if data.look === 'classic'}
	<section class="section">
		<h1>{tr("Aktywność")}</h1>
		<p class="lede">{tr("Co się działo we wszystkich repozytoriach: nowe wersje, zmiany w kodzie (")}<Icon name="bot" size={14} /> {tr("Claude albo")} <Icon name="user" size={14} /> {tr("człowiek) i wyniki testów, od najnowszych, pogrupowane po dniach. Możesz filtrować po aplikacji, rodzaju, czasie i autorze.")}</p>
		<Timeline events={data.events} repos={data.repos} limit={60} />
	</section>

	<section class="section two">
		<div class="card">
			<header><h2>{tr("Otwarte pull requesty (")}{tr(data.pulls.length)})</h2><Help text="Pull request to propozycja zmian, która czeka na sprawdzenie. Jeśli wisi długo, ktoś powinien go przejrzeć albo zamknąć. Sam w sobie niczego nie blokuje." /></header>
			{@render pulls()}
		</div>
		<div class="card">
			<header><h2>{tr("Otwarte zgłoszenia (")}{tr(data.issues.length)})</h2><Help text="Zgłoszenie (issue) to zapisany problem albo pomysł. Nie blokuje programu, to lista rzeczy do zrobienia." /></header>
			{@render issues()}
		</div>
	</section>

	<section class="section">
		<header><h2>{tr("Uśpione repozytoria")}</h2><Help text="Repozytoria, w których nikt nic nie zmieniał od dłuższego czasu (próg ustawisz w Ustawieniach). To tylko przypomnienie: pluginy często po prostu działają i nie potrzebują zmian." /></header>
		{@render dormant()}
	</section>
{:else}
	<div class="lk">
		<Head title="Aktywność" text="Nowe wersje, zmiany w kodzie i wyniki testów, od najnowszych." help="Zmiany w kodzie robi Claude albo człowiek, przy każdej jest napisane kto. Listę możesz filtrować po aplikacji, rodzaju, czasie i autorze."><CheckNow /></Head>
		<Facts items={[
			['activity', 'Zdarzenia dzisiaj', since(1).length],
			['tag', 'Nowe wersje w 7 dni', since(7).filter((/** @type {any} */ e) => e.type === 'release').length, 'ok'],
			['bad', 'Nieudane testy dzisiaj', failed, failed ? 'bad' : 'ok']
		]} />
		<div class="lk-split">
			{#if data.daily.length > 2}
				<DayBars title="Zdarzenia dzień po dniu" days={data.daily} series={[['commit', 'zmiany w kodzie', 'var(--run)'], ['ci', 'testy', 'var(--ok)'], ['release', 'wydania', 'var(--gold)']]} note={data.daily.length < 14 ? 'Starszych dni tu nie ma, bo GitHub podaje panelowi tylko najnowsze zdarzenia.' : undefined} />
			{:else}
				<section class="card lk-card"><div class="lk-t"><Icon name="activity" /><h3>{tr("Zdarzenia dzień po dniu")}</h3></div><p class="mute small">{tr("Dzieje się tak dużo, że GitHub podaje panelowi tylko ostatnie godziny. Wykres wróci, gdy będzie spokojniej.")}</p></section>
			{/if}
			<section class="card lk-card">
				<div class="lk-t"><Icon name="layers" /><h3>{tr("Gdzie najwięcej się dzieje")}</h3><span class="xs mute">{tr("7 dni")}</span></div>
				{#if busy.length}<Bars rows={busy} />{:else}<p class="mute small">{tr("Przez ostatnie 7 dni nic się nie zmieniło.")}</p>{/if}
			</section>
		</div>
		<section class="card"><Timeline events={data.events} repos={data.repos} limit={40} /></section>
		<div class="lk-3">
			<section class="card lk-card"><div class="lk-t"><Icon name="branch" /><h3>{tr("Otwarte pull requesty (")}{tr(data.pulls.length)})</h3><Help text="Pull request to propozycja zmian, która czeka na sprawdzenie. Jeśli wisi długo, ktoś powinien go przejrzeć albo zamknąć. Sam w sobie niczego nie blokuje." /></div>{@render pulls()}</section>
			<section class="card lk-card"><div class="lk-t"><Icon name="list" /><h3>{tr("Otwarte zgłoszenia (")}{tr(data.issues.length)})</h3><Help text="Zgłoszenie (issue) to zapisany problem albo pomysł. Nie blokuje programu, to lista rzeczy do zrobienia." /></div>{@render issues()}</section>
			<section class="card lk-card quiet"><div class="lk-t"><Icon name="moon" /><h3>{tr("Uśpione repozytoria")}</h3><Help text="Repozytoria, w których nikt nic nie zmieniał od dłuższego czasu (próg ustawisz w Ustawieniach). To tylko przypomnienie: pluginy często po prostu działają i nie potrzebują zmian." /></div>{@render dormant()}</section>
		</div>
	</div>
{/if}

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
	.quiet .list.card { border: 0; padding: 0; }
</style>
