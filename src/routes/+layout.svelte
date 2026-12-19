<script>
	import '../app.css';
	import { onMount } from 'svelte';
	import { invalidate, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Help from '#lib/components/Help.svelte';
	import { ago } from '#lib/format.js';

	/** @type {{ data: any, children: import('svelte').Snippet }} */
	let { data, children } = $props();

	const NAV = [
		['/', 'Przegląd'],
		['/ci', 'Testy (CI)'],
		['/wydania', 'Wersje i wydania'],
		['/aktywnosc', 'Aktywność'],
		['/zgodnosc', 'Serwer'],
		['/maszyna', 'Maszyna'],
		['/zdrowie', 'Zdrowie'],
		['/pomoc', 'Pomoc'],
		['/ustawienia', 'Ustawienia']
	];

	let live = $state(false);
	let now = $state(Date.now());
	let refreshing = $state(false);

	onMount(() => {
		if (!data.user) return;
		let es = /** @type {EventSource|null} */ (null);
		const connect = () => {
			es = new EventSource('/api/events');
			es.addEventListener('hello', () => (live = true));
			es.addEventListener('update', () => invalidateAll());
			es.addEventListener('host', () => invalidate('app:host'));
			es.onerror = () => (live = false);
		};
		connect();
		const t = setInterval(() => (now = Date.now()), 15000);
		return () => {
			es?.close();
			clearInterval(t);
		};
	});

	async function setMode(/** @type {string} */ mode) {
		await fetch('/api/mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }) });
		invalidateAll();
	}
	async function refresh() {
		refreshing = true;
		try {
			await fetch('/api/refresh', { method: 'POST' });
			await invalidateAll();
		} finally {
			refreshing = false;
		}
	}
	const active = (/** @type {string} */ href) => (href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href));
</script>

<svelte:head><title>LisekMovie Panel</title></svelte:head>

{#if data.user}
	<header class="top">
		<div class="wrap bar">
			<a class="logo" href="/"><span class="brand"><img src="/logo.svg" alt="" width="40" height="40" /><span class="mark lvl-{data.status?.level}" aria-hidden="true"></span></span>LisekMovie <b>Panel</b></a>
			<nav aria-label="Główne">
				{#each NAV as [href, label]}
					<a {href} class:on={active(href)} aria-current={active(href) ? 'page' : undefined}>{label}</a>
				{/each}
			</nav>
			<div class="tools">
				<div class="mode" role="group" aria-label="Tryb widoku">
					<button class:on={data.mode === 'simple'} onclick={() => setMode('simple')} aria-pressed={data.mode === 'simple'}>Prosty</button>
					<button class:on={data.mode === 'advanced'} onclick={() => setMode('advanced')} aria-pressed={data.mode === 'advanced'}>Zaawansowany</button>
				</div>
				<Help text="Tryb prosty pokazuje tylko najważniejsze rzeczy, z opisami. Tryb zaawansowany pokazuje też szczegóły techniczne: skróty commitów, nazwy jobów, czasy w kolejce." />
				<form method="POST" action="/logout"><button title="Wyloguj ({data.user.name})">Wyloguj</button></form>
			</div>
		</div>
		<div class="wrap status small">
			<span class="dot" class:live title={live ? 'Połączono: strona odświeża się sama' : 'Brak połączenia na żywo'}></span>
			{#if data.status?.updatedAt}
				Ostatnia aktualizacja: {ago(data.status.updatedAt, now)}
			{:else}
				Pobieram dane z GitHuba…
			{/if}
			{#if data.status?.rate?.remaining != null}
				· Limit GitHuba: {data.status.rate.remaining} z {data.status.rate.limit}
				<Help text="GitHub pozwala zadać tylko określoną liczbę pytań na godzinę (z tokenem 5000). Panel zapamiętuje odpowiedzi i pyta tylko o zmiany, więc zwykle zużywa mało. Jeśli limit spadnie do zera, panel pokaże ostatnie znane dane i poczeka do odnowienia." />
			{/if}
			{#if data.panelUpdate}<a class="upd" href="/ustawienia#aktualizacja">· Nowa wersja panelu ({data.panelUpdate} {data.panelUpdate === 1 ? 'zmiana' : 'zmian'})</a>{/if}
			{#if data.status && !data.status.hasToken}<span class="warn">· Brak tokena GitHuba (tylko 60 zapytań/godz.)</span>{/if}
			<button class="ghost" onclick={refresh} disabled={refreshing}>{refreshing ? 'Sprawdzam…' : 'Odśwież teraz'}</button>
		</div>
	</header>
{/if}

<main class="wrap" data-mode={data.mode}>
	{@render children()}
</main>

<style>
	.top { background: linear-gradient(180deg, #17130c, var(--bg)); border-bottom: 1px solid var(--line); position: sticky; top: 0; z-index: 10; }
	.bar { display: flex; flex-wrap: wrap; gap: 10px 22px; align-items: center; padding-top: 12px; padding-bottom: 8px; }
	.logo { font-weight: 700; font-size: 20px; color: var(--ink); text-decoration: none; display: flex; align-items: center; gap: 10px; }
	.logo b { color: var(--gold); }
	.brand { position: relative; display: inline-flex; flex: none; }
	.brand img { display: block; width: 40px; height: 40px; filter: drop-shadow(0 0 8px rgba(189, 162, 77, 0.35)); }
	/* Small dot on the logo: colour of the overall project state. */
	.mark { position: absolute; right: -2px; bottom: 2px; width: 11px; height: 11px; border-radius: 50%; border: 2px solid var(--bg);
		background: var(--c, var(--gold)); box-shadow: 0 0 8px var(--c, var(--gold)); }
	nav { display: flex; gap: 2px; flex-wrap: wrap; }
	nav a { color: var(--mute); text-decoration: none; padding: 8px 12px; border-radius: 9px; }
	nav a:hover { color: var(--ink); }
	nav a.on { background: var(--gold); color: #1a1205; font-weight: 600; }
	.tools { margin-left: auto; display: flex; gap: 8px; align-items: center; }
	.mode { display: flex; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
	.mode button { border: 0; border-radius: 0; min-height: 36px; background: transparent; color: var(--mute); }
	.mode button.on { background: var(--bg2); color: var(--gold2); font-weight: 600; }
	.status { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; color: var(--mute); padding-bottom: 10px; }
	.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--info); }
	.upd { color: var(--gold2); font-weight: 600; }
	.dot.live { background: var(--ok); box-shadow: 0 0 8px var(--ok); }
	.warn { color: var(--warn); }
	.ghost { min-height: 30px; font-size: 13px; padding: 0 10px; margin-left: auto; }
	main { padding-bottom: 60px; }
	@media (max-width: 900px) { .top { position: static; } .tools { margin-left: 0; } }
</style>
