<script>
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import { ago, LEVEL_ICON } from '#lib/format.js';

	/** @type {{ data: any }} */
	let { data } = $props();
	const m = $derived(data.m);
	const adv = $derived(data.mode === 'advanced');
	const USE = /** @type {Record<string, string>} */ ({ required: 'wymaga', uses: 'używa' });
</script>

<svelte:head><title>Zgodność · LisekMovie Panel</title></svelte:head>

<section class="section">
	<header><h1>Zgodność aplikacji z serwerem</h1><Help text="Aplikacje (Desktop, Android, iOS) łączą się z serwerem LisekMovie. Ta strona pokazuje, czy wersja serwera jest dla nich wystarczająca i które dodatki serwer ma włączone. Wymagania aplikacji panel czyta z pliku compat.json w każdym repo, a dane serwera pyta na żywo." /></header>
	<Verdict v={m.verdict} />
</section>

<section class="section">
	<header><h2>Serwer</h2></header>
	<div class="card srv">
		{#if m.server.ok}
			<p><b>{m.server.name ?? 'Serwer LisekMovie'}</b>: wersja <b>{m.server.version ?? '?'}</b>{#if adv} · API {m.server.apiVersion}{/if} · sprawdzono {ago(m.server.checkedAt)}</p>
		{:else if m.server.configured}
			<p class="err">Brak połączenia: {m.server.error ?? 'jeszcze sprawdzam…'}</p>
		{:else}
			<p class="mute">Adres serwera nie jest ustawiony (LISEK_SERVER_URL w pliku .env).</p>
		{/if}
		{#if m.serverRelease}<p class="small mute">Najnowsze wydanie serwera na GitHubie: {m.serverRelease}{#if m.server.ok && m.server.version && !m.serverRelease.replace(/^v/, '').startsWith(m.server.version.replace(/^v/, ''))} (serwer działa na innej wersji){/if}</p>{/if}
		{#if m.server.configured}<form method="POST" action="?/check" use:enhance><button>Sprawdź teraz</button></form>{/if}
	</div>
</section>

<section class="section">
	<header><h2>Aplikacje</h2></header>
	<div class="grid">
		{#each m.apps as a (a.repo)}
			<div class="card lvl-{a.level} app">
				<div class="row"><Icon name={a.icon} size={18} /><b>{a.label}</b>{#if a.version}<span class="mute small">{a.version}</span>{/if}<span class="lvl">{LEVEL_ICON[a.level] ?? 'ℹ️'}</span></div>
				<p class="small">Potrzebuje serwera: <b>{a.min ?? 'dowolnego'}</b>{a.min ? ' lub nowszego' : ''}{#if adv && a.levels} · API {a.levels.join(', ')}{/if}</p>
				{#if a.level === 'ok' && !a.notes.length}<p class="ok small">Działa z tym serwerem w pełni.</p>{/if}
				{#each a.notes as n}<p class="small lvl-{n.level} note">{LEVEL_ICON[n.level] ?? 'ℹ️'} {n.text}</p>{/each}
			</div>
		{/each}
	</div>
	{#if m.missing.length}<p class="small mute">Bez pliku compat.json: {m.missing.join(', ')}. Te aplikacje nie są jeszcze w tabeli.</p>{/if}
	{#if m.invalid.length}<p class="small warn">Plik compat.json ma błąd w: {m.invalid.join(', ')}.</p>{/if}
</section>

<section class="section">
	<header><h2>Funkcje serwera</h2><Help text="Funkcje (feature flags) to dodatki, które serwer może mieć albo nie. Aplikacja sprawdza je przy łączeniu i pokazuje tylko to, co serwer umie. „Używa” = aplikacja skorzysta, gdy serwer to ma. „Wymaga” = bez tego aplikacja nie zadziała." /></header>
	<div class="scroll">
		<table class="stack">
			<thead><tr><th>Funkcja</th><th>Serwer</th>{#each m.apps as a (a.repo)}<th>{a.label}</th>{/each}</tr></thead>
			<tbody>
				{#each m.features as f (f.name)}
					<tr>
						<td>{f.text}{#if adv}<br /><code class="small">{f.name}</code>{/if}</td>
						<td>{f.server === null ? '?' : f.server ? '✅ jest' : '— brak'}</td>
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
	.row { display: flex; gap: 8px; align-items: center; }
	.lvl { margin-left: auto; }
	.app { border-top: 3px solid var(--c); }
	.note { margin: 6px 0 0; }
	.srv p { margin: 4px 0; }
</style>
