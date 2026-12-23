<script>
	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Status from '#lib/components/Status.svelte';
	import Bars from '#lib/components/look/Bars.svelte';
	import Facts from '#lib/components/look/Facts.svelte';
	import Head from '#lib/components/look/Head.svelte';
	import Metrics from '#lib/components/look/Metrics.svelte';
	import { ago } from '#lib/format.js';

	/** @type {{ data: any }} */
	let { data } = $props();
	const m = $derived(data.m);
	const adv = $derived(data.mode === 'advanced');
	const USE = /** @type {Record<string, string>} */ ({ required: 'wymaga', uses: 'używa' });
	// Modern look.
	const fits = $derived(m.apps.filter((/** @type {any} */ a) => a.level === 'ok').length);
	let period = $state('daily');
	const stats = $derived(data.stats[period]);
	const tr = useTr();
</script>

<svelte:head><title>{tr("Serwer · LisekMovie Panel")}</title></svelte:head>

{#snippet features()}
	<table class="stack">
			<thead><tr><th>{tr("Funkcja")}</th><th>{tr("Serwer")}</th>{#each m.apps as a (a.repo)}<th>{tr(a.label)}</th>{/each}</tr></thead>
			<tbody>
				{#each m.features as f (f.name)}
					<tr>
						<td>{tr(f.text)}{#if adv}<br /><code class="small">{tr(f.name)}</code>{/if}</td>
						<td>{#if f.server === null}<Status s="info" text="nie wiadomo" />{:else if f.server}<Status s="ok" text="jest" />{:else}<span class="mute">{tr("brak")}</span>{/if}</td>
						{#each m.apps as a (a.repo)}<td>{tr(f.apps[a.label] ? USE[f.apps[a.label]] : '')}{#if f.apps[a.label] && f.server === false} <span class="mute small">{tr("(ukryte)")}</span>{/if}</td>{/each}
					</tr>
				{:else}
					<tr><td colspan="9" class="mute">{tr("Brak danych o funkcjach.")}</td></tr>
				{/each}
			</tbody>
		</table>
{/snippet}

{#snippet missing()}
	{#if m.missing.length}<p class="small mute">{tr("Bez pliku compat.json:")} {tr(m.missing.join(', '))}{tr(". Te aplikacje nie są jeszcze w tabeli.")}</p>{/if}
	{#if m.invalid.length}<p class="small err">{tr("Plik compat.json ma błąd w:")} {tr(m.invalid.join(', '))}.</p>{/if}
{/snippet}

{#snippet notes(/** @type {any} */ a)}
	{#each a.notes as n}<p class="small lvl-{n.level} note"><span class="ni"><Icon name={n.level in { ok: 1, warn: 1, bad: 1 } ? n.level : 'info'} size={15} /></span>{tr(n.text)}</p>{/each}
{/snippet}

{#if data.look === 'classic'}
	<section class="section">
		<header><h1>{tr("Serwer i zgodność aplikacji")}</h1><Help text="Aplikacje (Desktop, Android, iOS) łączą się z serwerem LisekMovie. Ta strona pokazuje, czy wersja serwera jest dla nich wystarczająca i które dodatki serwer ma włączone. Wymagania aplikacji panel czyta z pliku compat.json w każdym repo, a dane serwera pyta na żywo." /></header>
		<Verdict hero v={m.verdict} />
	</section>

	<section class="section">
		<header><h2>{tr("Serwer")}</h2></header>
		<div class="card srv">
			{#if m.server.ok}
				<p class="hd"><Status s="ok" text="odpowiada" /><b>{tr(m.server.name ?? 'Serwer LisekMovie')}</b><span>{tr("wersja")} <b class="num">{tr(m.server.version ?? '?')}</b>{#if adv}{tr(' ')}{tr("· API")} {tr(m.server.apiVersion)}{/if}</span><span class="small mute"><Icon name="clock" size={13} /> {tr("sprawdzono")} {tr(ago(m.server.checkedAt))}</span></p>
			{:else if m.server.configured}
				<p class="hd"><Status s="bad" text="brak połączenia" /><span class="small">{tr(m.server.error ?? 'jeszcze sprawdzam…')}</span></p>
			{:else}
				<p class="mute">{tr("Adres serwera nie jest ustawiony (LISEK_SERVER_URL w pliku .env).")}</p>
			{/if}
			{#if m.serverRelease}<p class="small mute">{tr("Najnowsze wydanie serwera na GitHubie:")} {tr(m.serverRelease)}{#if m.server.ok && m.server.version && !m.serverRelease.replace(/^v/, '').startsWith(m.server.version.replace(/^v/, ''))} {tr("(serwer działa na innej wersji)")}{/if}</p>{/if}
			{#if m.server.configured}<form method="POST" action="?/check" use:enhance><button><Icon name="refresh" size={16} />{tr("Sprawdź teraz")}</button></form>{/if}
		</div>
	</section>

	<section class="section">
		<header><h2>{tr("Oglądanie")}</h2><Help text="Statystyki z serwera LisekMovie: ile godzin oglądano, co i kto. Panel czyta je kluczem API z uprawnieniem „stats”, który tylko czyta statystyki i niczego nie zmienia." /></header>
		{#if !data.stats.configured}
			<p class="small mute">{tr("Żeby widzieć statystyki, osoba prowadząca serwer tworzy w panelu admina LisekMovie (zakładka API) klucz z uprawnieniem")} <b>{tr("stats")}</b>{tr(". Wpisz go w pliku .env jako LISEK_STATS_KEY=… i uruchom panel ponownie.")}</p>
		{:else if data.stats.error}
			<p class="err">{tr("Nie udało się pobrać statystyk:")} {tr(data.stats.error)}</p>
		{:else if !data.stats.daily}
			<p class="mute small">{tr(m.server.ok ? 'Pobieram…' : 'Serwer teraz nie odpowiada, więc nie ma statystyk.')}</p>
		{:else}
			<div class="grid">
				{#each [['Dziś', data.stats.daily], ['Ostatnie 7 dni', data.stats.weekly]] as [title, s]}
					<div class="card">
						<h3>{tr(title)} <span class="mute small">{tr(s.label)}</span></h3>
						<div class="tot"><div><b class="num">{tr(s.totals.watched)}</b><span class="xs mute">{tr("obejrzano")}</span></div><div><b class="num">{tr(s.totals.plays)}</b><span class="xs mute">{tr("odtworzeń")}</span></div><div><b class="num">{tr(s.totals.active_users)}</b><span class="xs mute">{tr("osób")}</span></div></div>
						{#if s.top_movies?.length}<p class="small"><b>{tr("Filmy:")}</b> {tr(s.top_movies.map((/** @type {any} */ t) => `${t.title} (${t.watched})`).join(' · '))}</p>{/if}
						{#if s.top_series?.length}<p class="small"><b>{tr("Seriale:")}</b> {tr(s.top_series.map((/** @type {any} */ t) => `${t.title} (${t.watched})`).join(' · '))}</p>{/if}
						{#if s.users?.length}<p class="small"><b>{tr("Kto:")}</b> {tr(s.users.map((/** @type {any} */ u) => `${u.username} ${u.watched}`).join(' · '))}</p>{/if}
						{#if !s.totals.plays}<p class="small mute">{tr("Nikt nic nie oglądał.")}</p>{/if}
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<section class="section">
		<header><h2>{tr("Aplikacje")}</h2></header>
		<div class="grid">
			{#each m.apps as a (a.repo)}
				<div class="card app">
					<div class="hd"><Icon name={a.icon} size={18} /><b>{tr(a.label)}</b>{#if a.version}<span class="mute small num">{tr(a.version)}</span>{/if}<span class="lvl"><Status s={a.level} text={a.level === 'ok' ? 'zgodna' : a.level === 'bad' ? 'niezgodna' : a.level === 'warn' ? 'częściowo' : 'nie wiadomo'} /></span></div>
					<p class="small">{tr("Potrzebuje serwera:")} <b>{tr(a.min ?? 'dowolnego')}</b>{tr(a.min ? ' lub nowszego' : '')}{#if adv && a.levels} {tr("· API")} {tr(a.levels.join(', '))}{/if}</p>
					{#if a.level === 'ok' && !a.notes.length}<p class="small">{tr("Działa z tym serwerem w pełni.")}</p>{/if}
					{@render notes(a)}
				</div>
			{/each}
		</div>
		{@render missing()}
	</section>

	<section class="section">
		<header><h2>{tr("Funkcje serwera")}</h2><Help text="Funkcje (feature flags) to dodatki, które serwer może mieć albo nie. Aplikacja sprawdza je przy łączeniu i pokazuje tylko to, co serwer umie. „Używa” = aplikacja skorzysta, gdy serwer to ma. „Wymaga” = bez tego aplikacja nie zadziała." /></header>
		<div class="card flat scroll tbl">
			{@render features()}
		</div>
	</section>
{:else}
	<div class="lk">
		<Head title="Serwer LisekMovie" text="Czy serwer działa, kto ogląda i czy aplikacje do niego pasują." help="Aplikacje (Desktop, Android, iOS) łączą się z serwerem LisekMovie. Ta strona pokazuje, czy wersja serwera jest dla nich wystarczająca i które dodatki serwer ma włączone. Wymagania aplikacji panel czyta z pliku compat.json w każdym repo, a dane serwera pyta na żywo.">
			{#if m.server.checkedAt}<span class="small mute">{tr("sprawdzono")} {tr(ago(m.server.checkedAt))}</span>{/if}
			{#if m.server.configured}<form method="POST" action="?/check" use:enhance><button><Icon name="refresh" size={16} />{tr("Sprawdź teraz")}</button></form>{/if}
		</Head>
		<Facts items={[
			m.server.ok ? ['ok', 'Stan', 'odpowiada', 'ok'] : m.server.configured ? ['bad', 'Stan', 'brak połączenia', 'bad'] : ['info', 'Stan', 'nie ustawiono adresu', 'info'],
			['tag', 'Wersja serwera', m.server.version ? m.server.version + (adv && m.server.apiVersion != null ? ` · API ${m.server.apiVersion}` : '') : '—'],
			['desktop', 'Zgodne aplikacje', `${fits} z ${m.apps.length}`, fits === m.apps.length ? 'ok' : 'warn']
		]} />
		<Verdict hero v={m.verdict} />
		{#if !m.server.configured}<p class="small mute">{tr("Adres serwera nie jest ustawiony (LISEK_SERVER_URL w pliku .env).")}</p>{/if}

		<div class="lk-h"><h2>{tr("Oglądanie")}</h2><Help text="Statystyki z serwera LisekMovie: ile godzin oglądano, co i kto. Panel czyta je kluczem API z uprawnieniem „stats”, który tylko czyta statystyki i niczego nie zmienia." />
			{#if stats}<div class="seg" role="group" aria-label={tr("Okres")}>{#each [['daily', 'Dziś'], ['weekly', 'Ostatnie 7 dni']] as [id, label]}<button class:on={period === id} aria-pressed={period === id} onclick={() => (period = id)}>{tr(label)}</button>{/each}</div>{/if}
		</div>
		{#if !data.stats.configured}
			<section class="card empty"><span class="lk-tile"><Icon name="play" size={18} /></span><p class="small">{tr("Żeby widzieć statystyki, osoba prowadząca serwer tworzy w panelu admina LisekMovie (zakładka API) klucz z uprawnieniem")} <b>{tr("stats")}</b>{tr(". Wpisz go w pliku .env jako LISEK_STATS_KEY=… i uruchom panel ponownie.")}</p></section>
		{:else if data.stats.error}
			<p class="err">{tr("Nie udało się pobrać statystyk:")} {tr(data.stats.error)}</p>
		{:else if !stats}
			<p class="mute small">{tr(m.server.ok ? 'Pobieram…' : 'Serwer teraz nie odpowiada, więc nie ma statystyk.')}</p>
		{:else}
			<Metrics items={[
				{ id: 'time', icon: 'clock', label: 'Obejrzano', value: stats.totals.watched, note: stats.label },
				{ id: 'plays', icon: 'play', level: 'ok', label: 'Odtworzenia', value: String(stats.totals.plays), note: 'filmy i odcinki' },
				{ id: 'users', icon: 'user', level: 'run', label: 'Osoby', value: String(stats.totals.active_users), note: 'które coś oglądały' }
			]} />
			{#if stats.totals.plays}
				<div class="lk-3">
					{#each [['film', 'Najczęściej oglądane filmy', stats.top_movies, 'title', ''], ['play', 'Najczęściej oglądane seriale', stats.top_series, 'title', 'run'], ['user', 'Kto oglądał', stats.users, 'username', 'ok']] as [icon, title, list, name, level]}
						<section class="card lk-card {level === 'run' ? 'lk-blue' : level === 'ok' ? 'lk-mint' : ''}">
							<div class="lk-t"><Icon name={icon} /><h3>{tr(title)}</h3></div>
							{#if list?.length}<Bars rows={list.slice(0, 5).map((/** @type {any} */ x) => ({ label: x[name], value: x.watched, n: x.watched_seconds ?? 0, level }))} />{:else}<p class="small mute">{tr("Nic w tym czasie.")}</p>{/if}
						</section>
					{/each}
				</div>
			{:else}<p class="small mute">{tr("Nikt nic nie oglądał.")}</p>{/if}
		{/if}

		<div class="lk-h"><h2>{tr("Aplikacje")}</h2></div>
		<div class="lk-3">
			{#each m.apps as a (a.repo)}
				<section class="card lk-card app">
					<div class="lk-t"><Icon name={a.icon} /><h3>{tr(a.label)}</h3><Status s={a.level} text={a.level === 'ok' ? 'zgodna' : a.level === 'bad' ? 'niezgodna' : a.level === 'warn' ? 'częściowo' : 'nie wiadomo'} /></div>
					<div class="lk-pair"><span>{tr("Wersja aplikacji")}</span><span class="num">{tr(a.version ?? '—')}</span></div>
					<div class="lk-pair"><span>{tr("Potrzebuje serwera")}</span><span>{tr(a.min ? `${a.min} lub nowszego` : 'dowolnego')}</span></div>
					{#if adv && a.levels}<div class="lk-pair"><span>API</span><span class="num">{a.levels.join(', ')}</span></div>{/if}
					{#if a.level === 'ok' && !a.notes.length}<p class="small">{tr("Działa z tym serwerem w pełni.")}</p>{/if}
					{@render notes(a)}
				</section>
			{/each}
		</div>
		{@render missing()}
		{#if m.serverRelease}<p class="small mute">{tr("Najnowsze wydanie serwera na GitHubie:")} {tr(m.serverRelease)}</p>{/if}

		<div class="lk-h"><h2>{tr("Funkcje serwera")}</h2><Help text="Funkcje (feature flags) to dodatki, które serwer może mieć albo nie. Aplikacja sprawdza je przy łączeniu i pokazuje tylko to, co serwer umie. „Używa” = aplikacja skorzysta, gdy serwer to ma. „Wymaga” = bez tego aplikacja nie zadziała." /></div>
		<div class="card flat scroll tbl">{@render features()}</div>
	</div>
{/if}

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
	@media (max-width: 640px) { .lk .tbl { padding: 0 16px; } .lk .tbl td:first-child { padding-left: 0; } }
	h3 { margin: 0; }
	.empty { display: flex; gap: 14px; align-items: center; }
	.empty p { margin: 0; }
	.seg { margin-left: auto; display: inline-flex; padding: 3px; gap: 2px; border-radius: var(--radius-sm); background: var(--bg-bar); border: 1px solid var(--line); }
	.seg button { min-height: 34px; padding: 0 12px; border: 0; background: transparent; color: var(--ink-2); font-size: var(--t-xs); }
	.seg button.on { background: var(--gold); color: var(--on-gold); }
	@media (pointer: coarse), (max-width: 700px) { .seg button { min-height: 40px; } }
</style>
