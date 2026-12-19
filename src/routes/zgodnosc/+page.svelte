<script>
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Status from '#lib/components/Status.svelte';
	import { ago } from '#lib/format.js';

	/** @type {{ data: any }} */
	let { data } = $props();
	const m = $derived(data.m);
	const adv = $derived(data.mode === 'advanced');
	const USE = /** @type {Record<string, string>} */ ({ required: 'wymaga', uses: 'używa' });
</script>

<svelte:head><title>Serwer · LisekMovie Panel</title></svelte:head>

<section class="section">
	<header><h1>Serwer i zgodność aplikacji</h1><Help text="Aplikacje (Desktop, Android, iOS) łączą się z serwerem LisekMovie. Ta strona pokazuje, czy wersja serwera jest dla nich wystarczająca i które dodatki serwer ma włączone. Wymagania aplikacji panel czyta z pliku compat.json w każdym repo, a dane serwera pyta na żywo." /></header>
	<Verdict hero v={m.verdict} />
</section>

<section class="section">
	<header><h2>Serwer</h2></header>
	<div class="card srv">
		{#if m.server.ok}
			<p class="hd"><Status s="ok" text="odpowiada" /><b>{m.server.name ?? 'Serwer LisekMovie'}</b><span>wersja <b class="num">{m.server.version ?? '?'}</b>{#if adv}{' '}· API {m.server.apiVersion}{/if}</span><span class="small mute"><Icon name="clock" size={13} /> sprawdzono {ago(m.server.checkedAt)}</span></p>
		{:else if m.server.configured}
			<p class="hd"><Status s="bad" text="brak połączenia" /><span class="small">{m.server.error ?? 'jeszcze sprawdzam…'}</span></p>
		{:else}
			<p class="mute">Adres serwera nie jest ustawiony (LISEK_SERVER_URL w pliku .env).</p>
		{/if}
		{#if m.serverRelease}<p class="small mute">Najnowsze wydanie serwera na GitHubie: {m.serverRelease}{#if m.server.ok && m.server.version && !m.serverRelease.replace(/^v/, '').startsWith(m.server.version.replace(/^v/, ''))} (serwer działa na innej wersji){/if}</p>{/if}
		{#if m.server.configured}<form method="POST" action="?/check" use:enhance><button><Icon name="refresh" size={16} />Sprawdź teraz</button></form>{/if}
	</div>
</section>

<section class="section">
	<header><h2>Oglądanie</h2><Help text="Statystyki z serwera LisekMovie: ile godzin oglądano, co i kto. Panel czyta je kluczem API z uprawnieniem „stats”, który tylko czyta statystyki i niczego nie zmienia." /></header>
	{#if !data.stats.configured}
		<p class="small mute">Żeby widzieć statystyki, osoba prowadząca serwer tworzy w panelu admina LisekMovie (zakładka API) klucz z uprawnieniem <b>stats</b>. Wpisz go w pliku .env jako LISEK_STATS_KEY=… i uruchom panel ponownie.</p>
	{:else if data.stats.error}
		<p class="err">Nie udało się pobrać statystyk: {data.stats.error}</p>
	{:else if !data.stats.daily}
		<p class="mute small">Pobieram…</p>
	{:else}
		<div class="grid">
			{#each [['Dziś', data.stats.daily], ['Ostatnie 7 dni', data.stats.weekly]] as [title, s]}
				<div class="card">
					<h3>{title} <span class="mute small">{s.label}</span></h3>
					<div class="tot"><div><b class="num">{s.totals.watched}</b><span class="xs mute">obejrzano</span></div><div><b class="num">{s.totals.plays}</b><span class="xs mute">odtworzeń</span></div><div><b class="num">{s.totals.active_users}</b><span class="xs mute">osób</span></div></div>
					{#if s.top_movies?.length}<p class="small"><b>Filmy:</b> {s.top_movies.map((/** @type {any} */ t) => `${t.title} (${t.watched})`).join(' · ')}</p>{/if}
					{#if s.top_series?.length}<p class="small"><b>Seriale:</b> {s.top_series.map((/** @type {any} */ t) => `${t.title} (${t.watched})`).join(' · ')}</p>{/if}
					{#if s.users?.length}<p class="small"><b>Kto:</b> {s.users.map((/** @type {any} */ u) => `${u.username} ${u.watched}`).join(' · ')}</p>{/if}
					{#if !s.totals.plays}<p class="small mute">Nikt nic nie oglądał.</p>{/if}
				</div>
			{/each}
		</div>
	{/if}
</section>

<section class="section">
	<header><h2>Aplikacje</h2></header>
	<div class="grid">
		{#each m.apps as a (a.repo)}
			<div class="card app">
				<div class="hd"><Icon name={a.icon} size={18} /><b>{a.label}</b>{#if a.version}<span class="mute small num">{a.version}</span>{/if}<span class="lvl"><Status s={a.level} text={a.level === 'ok' ? 'zgodna' : a.level === 'bad' ? 'niezgodna' : a.level === 'warn' ? 'częściowo' : 'nie wiadomo'} /></span></div>
				<p class="small">Potrzebuje serwera: <b>{a.min ?? 'dowolnego'}</b>{a.min ? ' lub nowszego' : ''}{#if adv && a.levels} · API {a.levels.join(', ')}{/if}</p>
				{#if a.level === 'ok' && !a.notes.length}<p class="small">Działa z tym serwerem w pełni.</p>{/if}
				{#each a.notes as n}<p class="small lvl-{n.level} note"><span class="ni"><Icon name={n.level in { ok: 1, warn: 1, bad: 1 } ? n.level : 'info'} size={15} /></span>{n.text}</p>{/each}
			</div>
		{/each}
	</div>
	{#if m.missing.length}<p class="small mute">Bez pliku compat.json: {m.missing.join(', ')}. Te aplikacje nie są jeszcze w tabeli.</p>{/if}
	{#if m.invalid.length}<p class="small err">Plik compat.json ma błąd w: {m.invalid.join(', ')}.</p>{/if}
</section>

<section class="section">
	<header><h2>Funkcje serwera</h2><Help text="Funkcje (feature flags) to dodatki, które serwer może mieć albo nie. Aplikacja sprawdza je przy łączeniu i pokazuje tylko to, co serwer umie. „Używa” = aplikacja skorzysta, gdy serwer to ma. „Wymaga” = bez tego aplikacja nie zadziała." /></header>
	<div class="card flat scroll tbl">
		<table class="stack">
			<thead><tr><th>Funkcja</th><th>Serwer</th>{#each m.apps as a (a.repo)}<th>{a.label}</th>{/each}</tr></thead>
			<tbody>
				{#each m.features as f (f.name)}
					<tr>
						<td>{f.text}{#if adv}<br /><code class="small">{f.name}</code>{/if}</td>
						<td>{#if f.server === null}<Status s="info" text="nie wiadomo" />{:else if f.server}<Status s="ok" text="jest" />{:else}<span class="mute">brak</span>{/if}</td>
						{#each m.apps as a (a.repo)}<td>{f.apps[a.label] ? USE[f.apps[a.label]] : ''}{#if f.apps[a.label] && f.server === false} <span class="mute small">(ukryte)</span>{/if}</td>{/each}
					</tr>
				{:else}
					<tr><td colspan="9" class="mute">Brak danych o funkcjach.</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

<style>
	.hd { display: flex; gap: 8px 10px; align-items: center; flex-wrap: wrap; margin: 0; }
	.hd span { display: inline-flex; gap: 4px; align-items: center; }
	.lvl { margin-left: auto; }
	.app { display: grid; gap: 6px; align-content: start; }
	.app p { margin: 0; }
	.note { display: flex; gap: 6px; align-items: flex-start; }
	.ni { color: var(--ci); display: inline-flex; margin-top: 2px; flex: none; }
	.srv { display: grid; gap: 10px; justify-items: start; }
	.srv p { margin: 0; }
	.tot { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 10px 0; }
	.tot div { display: grid; }
	.tot b { font-size: var(--t-num); font-weight: 700; letter-spacing: -0.02em; }
	.tbl { padding: 0; }
	.tbl td:first-child, .tbl th:first-child { padding-left: 16px; }
	h3 { margin: 0; }
</style>
