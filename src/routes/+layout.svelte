<script>
	import { useTr, provideLang } from '#lib/i18n.js';
	import { setPref as savePref } from '#lib/prefs.js';
	import '../app.css';
	import '../look.css';
	import { tick } from 'svelte';
	import { afterNavigate, invalidate, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Waiting from '#lib/components/Waiting.svelte';
	import UploadDock from '#lib/components/UploadDock.svelte';
	import Toaster from '#lib/components/Toaster.svelte';
	import CommandPalette from '#lib/components/CommandPalette.svelte';
	import { ago } from '#lib/format.js';
	import { refreshNow } from '#lib/refresh.js';
	import { ROLES } from '#lib/roles.js';

	/** @type {{ data: any, children: import('svelte').Snippet }} */
	let { data, children } = $props();
	provideLang(() => data.lang);
	$effect(() => {
		document.documentElement.lang = data.lang;
	});

	/** Main sections in groups: heading, then [href, label, icon, short label for the phone bar]. */
	const GROUPS = /** @type {[string, string[][]][]} */ ([
		['Aplikacje', [
			['/', 'Przegląd', 'dashboard', 'Przegląd'],
			['/ci', 'Testy (CI)', 'ci', 'Testy'],
			['/wydania', 'Wersje i wydania', 'tag', 'Wydania'],
			['/aktywnosc', 'Aktywność', 'activity', 'Aktywność'],
			['/zdrowie', 'Zdrowie', 'health', 'Zdrowie']
		]],
		['Serwer i komputer', [
			['/zgodnosc', 'Serwer', 'server', 'Serwer'],
			['/maszyna', 'Maszyna', 'cpu', 'Maszyna'],
			['/komputer', 'Komputer', 'desktop', 'Komputer']
		]],
		['', [
			['/pomoc', 'Pomoc', 'help', 'Pomoc'],
			['/ustawienia', 'Ustawienia', 'settings', 'Ustawienia']
		]]
	]);
	const NAV = GROUPS.flatMap(([, list]) => list);
	const PHONE = ['/', '/ci', '/maszyna', '/zgodnosc'];
	const PHONE_NAV = PHONE.map((h) => /** @type {string[]} */ (NAV.find(([x]) => x === h)));
	const EXTRA = [
		['/maszyna/uslugi', 'Maszyna: usługi systemowe', 'cpu'],
		['/maszyna/dysk', 'Maszyna: dysk i sprzątanie', 'disk'],
		['/ustawienia?zakladka=wyglad#wyglad', 'Ustawienia: wygląd, język i gęstość', 'eye'],
		['/ustawienia?zakladka=powiadomienia#powiadomienia', 'Ustawienia: powiadomienia', 'bell'],
		['/ustawienia?zakladka=kopie#aktualizacja', 'Ustawienia: aktualizacja panelu', 'refresh'],
		['/ustawienia?zakladka=kopie#kopie', 'Ustawienia: kopie panelu i przenoszenie', 'database'],
		['/ustawienia?zakladka=konto#konto', 'Ustawienia: konto i hasło', 'user'],
		['/pomoc#maszyna', 'Pomoc: maszyna krok po kroku', 'help'],
		['/dziennik', 'Dziennik zdarzeń (kto, co, kiedy)', 'log'],
		['/maszyna/pliki', 'Maszyna: pliki', 'disk'],
		['/maszyna/biblioteka', 'Maszyna: stan biblioteki, powtórki i miejsce', 'film'],
		['/status', 'Publiczna strona statusu', 'external']
	];

	let live = $state(false);
	let now = $state(Date.now());
	let refreshing = $state(false);
	let palette = $state(false);
	let bell = $state(false);
	let more = $state(false);

	const active = (/** @type {string} */ href) => (href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href) || (href === '/ustawienia' && page.url.pathname === '/dziennik'));
	const current = $derived(NAV.find(([h]) => active(h)));
	const title = $derived(
		page.url.pathname.startsWith('/app/') ? 'Aplikacja' : page.url.pathname.startsWith('/run/') ? 'Uruchomienie testów' : (current?.[1] ?? 'LisekMovie Panel')
	);
	const alertCount = $derived(data.alerts?.count ?? 0);
	const unreadAlerts = $derived(/** @type {any[]} */ (data.alerts?.list ?? []).filter((/** @type {any} */ a) => !a.read));
	const readAlerts = $derived(/** @type {any[]} */ (data.alerts?.list ?? []).filter((/** @type {any} */ a) => a.read));
	let showRead = $state(false);
	/** Mark bell alerts read or unread, then reload the counts. @param {string[]} keys @param {boolean} read */
	async function markAlerts(keys, read) {
		if (!keys.length) return;
		await fetch('/api/alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys, read }) });
		await invalidateAll();
	}
	const moreCount = $derived(NAV.filter(([h]) => !PHONE.includes(h)).reduce((n, [h]) => n + (data.alerts?.badges?.[h] ?? 0), 0));
	const moreBad = $derived(NAV.some(([h]) => !PHONE.includes(h) && data.alerts?.worst?.[h] === 'bad'));
	/** @param {string} href */
	const badge = (href) => data.alerts?.badges?.[href] ?? 0;
	const searchItems = $derived([
		...NAV.map(([href, label, icon]) => ({ href, label, icon, group: 'Zakładki' })),
		...EXTRA.map(([href, label, icon]) => ({ href, label, icon, group: 'Na stronach' })),
		...(data.search ?? []).map((/** @type {any} */ r) => ({ ...r, group: 'Aplikacje i repozytoria' }))
	]);

	// Not onMount: signing in with a password keeps this layout, so it starts when there is a user, not with the page.
	const signedIn = $derived(!!data.user);
	$effect(() => {
		if (!signedIn) return;
		let es = /** @type {EventSource|null} */ (null);
		/** @type {ReturnType<typeof setTimeout>|undefined} */
		let again;
		let lost = false;
		const connect = () => {
			const mine = (es = new EventSource('/api/events'));
			mine.addEventListener('hello', () => {
				live = true;
				// What changed in the meantime was not announced to this page.
				if (lost) invalidateAll();
				lost = false;
			});
			mine.addEventListener('update', () => invalidateAll());
			mine.addEventListener('host', () => invalidate('app:host'));
			mine.addEventListener('pc', () => invalidate('app:pc'));
			mine.onerror = () => {
				live = false;
				lost = true;
				// The browser tries again by itself after a break, but gives up after an error page (a panel just starting).
				if (mine.readyState === EventSource.CLOSED) again = setTimeout(connect, 5000);
			};
		};
		connect();
		const t = setInterval(() => (now = Date.now()), 5000);
		const k = (/** @type {KeyboardEvent} */ e) => {
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault();
				palette = !palette;
			}
		};
		window.addEventListener('keydown', k);
		// Tells the panel that somebody is here, for signing out after a while without use.
		let said = Date.now();
		const here = () => {
			if (Date.now() - said < 60000) return;
			said = Date.now();
			fetch('/api/active', { method: 'POST' }).catch(() => {});
		};
		window.addEventListener('pointerdown', here);
		window.addEventListener('keydown', here);
		return () => {
			es?.close();
			clearTimeout(again);
			live = false;
			clearInterval(t);
			window.removeEventListener('keydown', k);
			window.removeEventListener('pointerdown', here);
			window.removeEventListener('keydown', here);
		};
	});

	// "(2) Przegląd · LisekMovie Panel" while something needs attention.
	async function retitle() {
		await tick();
		const base = document.title.replace(/^\(\d+\)\s*/, '');
		document.title = alertCount ? `(${alertCount}) ${base}` : base;
	}
	afterNavigate(() => {
		bell = false;
		more = false;
		retitle();
	});
	$effect(() => {
		alertCount;
		retitle();
	});

	/** @param {Record<string, string>} pref */
	/** @param {{ mode?: string, theme?: string, density?: string, lang?: string }} pref */
	const setPref = (pref) => savePref(pref, data);
	async function refresh() {
		refreshing = true;
		await refreshNow().finally(() => (refreshing = false));
	}
	const MODE_HELP = 'Tryb prosty pokazuje to, co najważniejsze, z opisami. Zaawansowany dokłada szczegóły techniczne: skróty commitów, nazwy zadań i maszyn, czasy w kolejce, limit zapytań GitHuba, surowe kody błędów, dodatkowe akcje i zwartą gęstość widoku.';
	const THEMES = /** @type {const} */ ([['auto', 'Jak w systemie', 'themeAuto'], ['dark', 'Ciemny', 'moon'], ['light', 'Jasny', 'sun']]);
	const tr = useTr();
</script>

<svelte:head><title>{tr("LisekMovie Panel")}</title></svelte:head>

{#snippet modeSwitch()}
	<div class="seg" role="group" aria-label={tr("Tryb widoku")}>
		<button class:on={data.mode === 'simple'} aria-pressed={data.mode === 'simple'} onclick={() => setPref({ mode: 'simple' })}>{tr("Prosty")}</button>
		<button class:on={data.mode === 'advanced'} aria-pressed={data.mode === 'advanced'} onclick={() => setPref({ mode: 'advanced' })}>{tr("Zaawansowany")}</button>
	</div>
{/snippet}

{#snippet themeSwitch()}
	<div class="seg three" role="group" aria-label={tr("Motyw")}>
		{#each THEMES as [id, label, icon]}
			<button class:on={data.theme === id} aria-pressed={data.theme === id} title={tr(label)} aria-label={tr(`Motyw: ${label}`)} onclick={() => setPref({ theme: id })}><Icon name={icon} size={16} /></button>
		{/each}
	</div>
{/snippet}

{#snippet langSwitch()}
	<div class="seg three" role="group" aria-label={tr("Język")}>
		{#each [['auto', tr('Auto')], ['pl', 'PL'], ['en', 'EN']] as [id, label]}
			<button class:on={(data.langPref ?? 'auto') === id} aria-pressed={(data.langPref ?? 'auto') === id} onclick={() => setPref({ lang: id })}>{label}</button>
		{/each}
	</div>
{/snippet}

{#snippet densitySwitch()}
	<div class="seg" role="group" aria-label={tr("Gęstość widoku")}>
		<button class:on={data.density !== 'compact'} aria-pressed={data.density !== 'compact'} onclick={() => setPref({ density: 'comfortable' })}><Icon name="comfortable" size={15} />{tr("Wygodna")}</button>
		<button class:on={data.density === 'compact'} aria-pressed={data.density === 'compact'} onclick={() => setPref({ density: 'compact' })}><Icon name="compact" size={15} />{tr("Zwarta")}</button>
	</div>
{/snippet}

{#if data.user && !page.url.pathname.startsWith('/setup') && page.url.pathname !== '/status'}
	<div class="shell" data-mode={data.mode}>
		<aside class="side" aria-label={tr("Pasek boczny")}>
			<a class="logo" href="/"><img src="/logo.svg" alt="" width="34" height="34" /><span>{tr("LisekMovie")} <b>{tr("Panel")}</b></span></a>
			<nav aria-label={tr("Główne")}>
				{#each GROUPS as [name, list]}
					<div class="grp" class:end={!name} role="group" aria-label={name ? tr(name) : undefined}>
						{#if name}<p class="lbl" aria-hidden="true">{tr(name)}</p>{/if}
						{#each list as [href, label, icon]}
							<a {href} class:on={active(href)} aria-current={active(href) ? 'page' : undefined}>
								<Icon name={icon} size={18} /><span class="l">{tr(label)}</span>
								{#if badge(href)}<span class="badge" class:warn={data.alerts.worst[href] !== 'bad'} aria-label={tr(`${badge(href)} do sprawdzenia`)}>{tr(badge(href))}</span>{/if}
							</a>
						{/each}
					</div>
				{/each}
			</nav>
			<div class="foot">
				<p class="lbl side-lbl">{tr("Tryb widoku")} <Help text={MODE_HELP} /></p>
				{@render modeSwitch()}
				{#if data.mode === 'advanced'}{@render densitySwitch()}{/if}
				<div class="me">
					<span class="av" aria-hidden="true">{tr(data.user.name.slice(0, 1).toUpperCase())}</span>
					<span class="who"><b>{tr(data.user.name)}</b><span>{tr(ROLES[/** @type {keyof typeof ROLES} */ (data.user.role)]?.label ?? "Zalogowany")}</span></span>
					<form method="POST" action="/logout"><button class="icon" aria-label={tr("Wyloguj")} title={tr("Wyloguj")}><Icon name="logout" size={16} /></button></form>
				</div>
				<div class="theme-row"><span class="xs mute">{tr("Motyw")}</span>{@render themeSwitch()}</div>
			</div>
		</aside>

		<div class="main">
			<header class="top">
				<a class="mlogo" href="/" aria-label={tr("LisekMovie Panel, przegląd")}><img src="/logo.svg" alt="" width="30" height="30" /></a>
				<h1 class="title">{tr(title)}</h1>
				<button class="search" onclick={() => (palette = true)} aria-label={tr("Szukaj (Ctrl+K)")}><Icon name="search" size={16} /><span>{tr("Szukaj aplikacji, usług, ustawień…")}</span><kbd>{tr("Ctrl K")}</kbd></button>
				<span class="conn" title={tr(live ? 'Strona odświeża się sama' : 'Brak połączenia na żywo; dane mogą być starsze')}>
					<span class="dot" class:live aria-hidden="true"></span>
					<span class="ct">
						{#if data.status?.trouble}{tr(data.status.trouble === 'limit' ? 'Limit GitHuba' : 'GitHub nie odpowiada')}{#if data.status.updatedAt} · {tr('dane sprzed')} {tr(ago(data.status.updatedAt, now).replace(/ temu$/, ''))}{/if}{:else if data.status?.updatedAt}{tr(live ? 'Połączono' : 'Łączę się z panelem…')} · {tr(ago(data.status.updatedAt, now))}{:else}{tr("Pobieram dane z GitHuba…")}{/if}
						{#if data.mode === 'advanced' && data.status?.rate?.remaining != null}<span class="rate"> {tr("· limit")} {tr(data.status.rate.remaining)}/{tr(data.status.rate.limit)}</span>{/if}
					</span>
				</span>
				<button class="icon" onclick={refresh} disabled={refreshing} aria-label={tr("Odśwież teraz")} title={tr("Odśwież teraz")}><Icon name="refresh" size={17} class={refreshing ? 'spin' : ''} /></button>
				<div class="bellw">
					<button class="icon" onclick={() => (bell = !bell)} aria-expanded={bell} aria-controls="bell-pop" aria-label={tr(alertCount ? `Powiadomienia: ${alertCount} do sprawdzenia` : 'Powiadomienia: nic nowego')}>
						<Icon name="bell" size={17} />{#if alertCount}<span class="badge pip" class:warn={!data.alerts.bad} aria-hidden="true">{tr(alertCount)}</span>{/if}
					</button>
					{#if bell}
						<div id="bell-pop" class="pop rise" role="dialog" aria-label={tr("Powiadomienia")}>
							<header><b>{tr("Do sprawdzenia")}</b><span class="hb">{#if unreadAlerts.length}<button class="ghost sm" onclick={() => markAlerts(unreadAlerts.map((a) => a.key), true)}><Icon name="checkAll" size={15} />{tr("Oznacz wszystkie jako przeczytane")}</button>{/if}<button class="ghost icon" aria-label={tr("Zamknij")} onclick={() => (bell = false)}><Icon name="x" size={16} /></button></span></header>
							{#each unreadAlerts as a (a.key)}
								<div class="ntw"><a class="nt lvl-{a.level}" href={a.href}><span class="ni"><Icon name={a.level} size={16} /></span><span><b>{tr(a.title)}</b><span>{tr(a.text)}</span></span></a><button class="ghost icon mk" title={tr("Oznacz jako przeczytane")} aria-label={tr("Oznacz jako przeczytane")} onclick={() => markAlerts([a.key], true)}><Icon name="check" size={16} /></button></div>
							{:else}
								<p class="empty"><Icon name="ok" size={20} />{tr(readAlerts.length ? "Wszystko przeczytane." : "Nic nie wymaga uwagi.")}</p>
							{/each}
							{#if readAlerts.length}
								<button class="ghost sm rd" aria-expanded={showRead} onclick={() => (showRead = !showRead)}><Icon name={showRead ? 'chevronDown' : 'chevron'} size={15} />{tr(`Przeczytane (${readAlerts.length})`)}</button>
								{#if showRead}
									<p class="xs mute rdn">{tr("Problem wraca na listę, gdy się pogorszy albo zmieni.")}</p>
									{#each readAlerts as a (a.key)}
										<div class="ntw read"><a class="nt lvl-{a.level}" href={a.href}><span class="ni"><Icon name={a.level} size={16} /></span><span><b>{tr(a.title)}</b><span>{tr(a.text)}</span></span></a><button class="ghost icon mk" title={tr("Oznacz jako nieprzeczytane")} aria-label={tr("Oznacz jako nieprzeczytane")} onclick={() => markAlerts([a.key], false)}><Icon name="undo" size={16} /></button></div>
									{/each}
									<button class="ghost sm rd" onclick={() => markAlerts(readAlerts.map((a) => a.key), false)}>{tr("Przywróć wszystkie")}</button>
								{/if}
							{/if}
						</div>
					{/if}
				</div>
			</header>
			{#if data.panelUpdate || data.locked || (data.status && !data.status.hasToken)}
				<div class="strip">
					{#if data.panelUpdate}<a href="/ustawienia?zakladka=kopie#aktualizacja"><Icon name="sparkles" size={15} />{tr("Nowa wersja panelu (")}{tr(data.panelUpdate)} {tr(data.panelUpdate === 1 ? 'zmiana' : 'zmian')})</a>{/if}
					{#if data.locked}<a class="w" href="/ustawienia#blokada"><Icon name="lock" size={15} />{tr("Wszystkie akcje są zablokowane")}</a>{/if}
					{#if data.status && !data.status.hasToken}<a class="w" href="/ustawienia?zakladka=repozytoria#github"><Icon name="warn" size={15} />{tr("Brak tokena GitHuba: tylko 60 zapytań na godzinę")}</a>{/if}
				</div>
			{/if}
			<main id="tresc" data-mode={data.mode}>
				{#if data.waiting}{#key data.waiting.id}<Waiting waiting={data.waiting} />{/key}{/if}
				{@render children()}
			</main>
		</div>

		<nav class="tabbar" aria-label={tr("Główne (telefon)")}>
			{#each PHONE_NAV as [href, , icon, short]}
				<a {href} class:on={active(href)} aria-current={active(href) ? 'page' : undefined}>
					<span class="ti"><Icon name={icon} size={22} />{#if badge(href)}<span class="badge pip" class:warn={data.alerts.worst[href] !== 'bad'} aria-hidden="true">{tr(badge(href))}</span>{/if}</span>
					{tr(short)}{#if badge(href)}<span class="sr">, {tr(badge(href))} {tr("do sprawdzenia")}</span>{/if}
				</a>
			{/each}
			<button class:on={more || !PHONE.some((h) => active(h))} onclick={() => (more = !more)} aria-expanded={more} aria-controls="more-sheet">
				<span class="ti"><Icon name="menu" size={22} />{#if moreCount}<span class="badge pip" class:warn={!moreBad} aria-hidden="true">{tr(moreCount)}</span>{/if}</span>{tr("Więcej")}
			</button>
		</nav>
		{#if more}
			<div class="scrim" role="presentation" onclick={() => (more = false)}></div>
			<div id="more-sheet" class="sheet rise" role="dialog" aria-label={tr("Więcej")}>
				<nav aria-label={tr("Pozostałe zakładki")}>
					{#each NAV.filter(([h]) => !PHONE.includes(h)) as [href, label, icon]}
						<a {href} class:on={active(href)}><Icon name={icon} size={20} /><span class="l">{tr(label)}</span>{#if badge(href)}<span class="badge" class:warn={data.alerts.worst[href] !== 'bad'}>{tr(badge(href))}</span>{/if}</a>
					{/each}
				</nav>
				<p class="lbl">{tr("Tryb widoku")} <Help text={MODE_HELP} /></p>
				{@render modeSwitch()}
				{#if data.mode === 'advanced'}<p class="lbl">{tr("Gęstość")}</p>{@render densitySwitch()}{/if}
				<p class="lbl">{tr("Motyw")}</p>
				{@render themeSwitch()}
				<p class="lbl">{tr("Język")}</p>
				{@render langSwitch()}
				<form method="POST" action="/logout"><button class="out2"><Icon name="logout" size={18} />{tr("Wyloguj (")}{tr(data.user.name)})</button></form>
			</div>
		{/if}
		<UploadDock />
		<CommandPalette bind:open={palette} items={searchItems} onclose={() => (palette = false)} />
	</div>
{:else}
	<main class="bare">{@render children()}</main>
{/if}
<Toaster />

<style>
	.shell { display: flex; min-height: 100vh; }
	.side {
		position: sticky; top: 0; height: 100vh; flex: 0 0 var(--sidebar); width: var(--sidebar); display: flex; flex-direction: column; gap: 2px;
		padding: 18px 14px; background: var(--bg-bar); border-right: 1px solid var(--line); overflow-y: auto;
	}
	.logo { display: flex; align-items: center; gap: 10px; padding: 4px 8px 20px; text-decoration: none; color: var(--ink); font-weight: 700; font-size: 16px; }
	.logo b, .logo :global(b) { color: var(--gold); }
	.logo img { filter: drop-shadow(0 0 8px rgba(189, 162, 77, 0.3)); }
	.side nav { flex: 1 0 auto; display: flex; flex-direction: column; gap: 14px; }
	.grp { display: flex; flex-direction: column; gap: 2px; }
	.grp .lbl { margin: 0 12px 4px; }
	.grp.end { margin-top: auto; }
	.side nav a { display: flex; align-items: center; gap: 12px; height: 42px; padding: 0 12px; border-radius: var(--radius-sm); color: var(--ink-2); text-decoration: none; font-weight: 500; font-size: var(--t-sm); transition: background 0.15s; }
	.side nav a:hover { background: var(--surface); color: var(--ink); }
	.side nav a.on { background: var(--gold-soft); color: var(--gold-ink); font-weight: 600; }
	.l { flex: 1; }
	.foot { margin-top: 10px; padding-top: 14px; border-top: 1px solid var(--line); display: flex; flex-direction: column; gap: 10px; }
	.side-lbl { margin: 0; display: flex; align-items: center; gap: 6px; }
	.theme-row { display: flex; align-items: center; justify-content: space-between; }
	.seg { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 3px; gap: 2px; border-radius: var(--radius-sm); background: var(--surface); border: 1px solid var(--line); }
	.seg.three { grid-template-columns: repeat(3, 36px); }
	.seg button { min-height: 32px; padding: 0 8px; border: 0; border-radius: 7px; background: transparent; color: var(--ink-2); font-size: var(--t-xs); font-weight: 600; gap: 6px; }
	.seg button.on { background: var(--gold); color: var(--on-gold); }
	.seg button:hover:not(.on) { color: var(--ink); }
	.me { display: flex; align-items: center; gap: 10px; }
	.av { width: 32px; height: 32px; border-radius: 50%; background: var(--gold-soft); color: var(--gold-ink); display: grid; place-items: center; font-weight: 700; font-size: 13px; flex: none; }
	.who { flex: 1; display: flex; flex-direction: column; line-height: 1.25; font-size: var(--t-sm); }
	.who span { color: var(--ink-3); font-size: var(--t-xs); }

	.main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.top { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; gap: 12px; padding: 12px 32px; min-height: 66px; background: color-mix(in srgb, var(--bg) 88%, transparent); backdrop-filter: blur(10px); border-bottom: 1px solid var(--line); }
	.title { font-size: var(--t-xl); flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.mlogo { display: none; }
	.search { width: 340px; justify-content: flex-start; font-weight: 400; color: var(--ink-3); background: var(--surface); border-color: var(--line); }
	.search span { flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; }
	kbd { font: 600 11px var(--font); border: 1px solid var(--line-strong); border-radius: 5px; padding: 2px 6px; color: var(--ink-3); }
	.conn { display: flex; align-items: center; gap: 8px; color: var(--ink-3); font-size: var(--t-xs); white-space: nowrap; }
	.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--info); flex: none; }
	.dot.live { background: var(--ok); box-shadow: 0 0 0 4px var(--ok-soft); }
	.bellw { position: relative; }
	.pip { position: absolute; top: -6px; right: -6px; min-width: 18px; height: 18px; font-size: 11px; padding: 0 5px; }
	.icon { position: relative; }
	.pop { position: absolute; right: 0; top: 50px; width: min(400px, calc(100vw - 24px)); max-height: 70vh; overflow: auto; background: var(--surface); border: 1px solid var(--line-strong); border-radius: var(--radius-lg); box-shadow: var(--shadow-pop); padding: 6px; z-index: 30; }
	.pop header { display: flex; align-items: center; justify-content: space-between; padding: 4px 6px 4px 10px; }
	.nt { display: flex; gap: 12px; padding: 10px; border-radius: var(--radius-sm); text-decoration: none; color: var(--ink); }
	.nt:hover { background: var(--surface-2); }
	.ntw { display: flex; align-items: flex-start; gap: 2px; }
	.ntw .nt { flex: 1; min-width: 0; }
	.ntw .mk { flex: 0 0 auto; margin-top: 6px; color: var(--ink-2); }
	.ntw.read { opacity: 0.6; }
	.pop .hb { display: flex; align-items: center; gap: 4px; }
	.pop .sm { font-size: var(--t-sm); padding: 6px 8px; min-height: 0; gap: 6px; }
	.pop .rd { margin: 6px 4px 2px; }
	.pop .rdn { padding: 0 10px; }
	.nt > span:last-child { display: flex; flex-direction: column; font-size: var(--t-sm); }
	.nt > span:last-child span { color: var(--ink-2); }
	.ni { color: var(--ci); padding-top: 2px; }
	.empty { display: flex; gap: 10px; align-items: center; padding: 14px; color: var(--ink-2); }
	.strip { display: flex; flex-wrap: wrap; gap: 8px 20px; padding: 8px 32px; border-bottom: 1px solid var(--line); background: var(--surface); font-size: var(--t-sm); }
	.strip a, .strip span { display: inline-flex; gap: 6px; align-items: center; font-weight: 600; text-decoration: none; }
	.strip .w { color: var(--warn-ink); }
	main { padding: 24px 32px 64px; max-width: 1320px; width: 100%; }
	main.bare { max-width: none; padding: 0; }

	.tabbar { display: none; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
	.scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.5); z-index: 40; }
	.sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 41; max-height: 85vh; overflow: auto; padding: 16px 16px 100px; background: var(--surface); border-top: 1px solid var(--line-strong); border-radius: var(--radius-lg) 20px 0 0; box-shadow: var(--shadow-pop); display: flex; flex-direction: column; gap: 8px; }
	.sheet nav { display: flex; flex-direction: column; }
	.sheet nav a { display: flex; align-items: center; gap: 14px; min-height: 50px; padding: 0 8px; color: var(--ink); text-decoration: none; font-weight: 500; border-bottom: 1px solid var(--line); }
	.sheet nav a.on { color: var(--gold-ink); }
	.lbl { margin: 12px 0 2px; font-size: var(--t-xs); font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; color: var(--ink-3); }
	.sheet .seg button { min-height: 44px; font-size: var(--t-sm); }
	.sheet .seg.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
	.out2 { width: 100%; margin-top: 16px; }

	@media (max-width: 1180px) { .search span { display: none; } .search { width: auto; } .search kbd { display: none; } }
	@media (max-width: 1023px) {
		.side { display: none; }
		.top { padding: 10px 16px; min-height: 60px; }
		.mlogo { display: block; }
		.title { font-size: var(--t-lg); }
		.conn .ct { display: none; }
		.strip { padding: 8px 16px; }
		main { padding: 18px 16px 110px; }
		.tabbar {
			display: flex; position: fixed; left: 0; right: 0; bottom: 0; z-index: 42; background: var(--bg-bar); border-top: 1px solid var(--line);
			padding: 4px 4px calc(6px + env(safe-area-inset-bottom));
		}
		.tabbar a, .tabbar button { all: unset; flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; min-height: 56px; font-size: 11.5px; font-weight: 500; color: var(--ink-3); cursor: pointer; }
		.tabbar .on { color: var(--gold-ink); font-weight: 600; }
		.tabbar a:focus-visible, .tabbar button:focus-visible { outline: 2px solid var(--gold); border-radius: 8px; }
		.ti { position: relative; display: inline-flex; }
		.ti .pip { top: -6px; right: -12px; }
	}
</style>
