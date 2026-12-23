<!-- One switch for the terminal, the files and the power, and an honest answer to "who can reach this panel?". -->
<script>
	import { page } from '$app/state';
	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import CopyText from '#lib/components/CopyText.svelte';
	import { toast } from '#lib/toast.svelte.js';
	import Icon from '#lib/components/Icon.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	/** @type {{ data: any }} */
	let { data } = $props();
	const tr = useTr();
	const g = $derived(data.gate);
	const REACH = /** @type {Record<string, { level: string, title: string, text: string }>} */ ({
		here: { level: 'ok', title: 'Bezpiecznie: panel otworzysz tylko na tym komputerze', text: 'Nikt inny w sieci nie widzi panelu.' },
		home: { level: 'ok', title: 'Bezpiecznie: panel widać tylko w domu i przez VPN', text: 'Tak ma być. Nie przekierowuj portu panelu na routerze.' },
		public: { level: 'bad', title: 'Niebezpiecznie: panel widać z internetu', text: '' }
	});
	const v = $derived(REACH[g.reach.level]);
	const block = $derived(!data.actionsEnabled ? (page.data.locked ? 'Wszystkie akcje są zablokowane. Odblokuje je administrator w Ustawieniach.' : 'Akcje są wyłączone. Włącza je administrator (PANEL_ACTIONS=1 w pliku .env).') : g.reach.level === 'public' ? 'Najpierw zamknij dostęp z internetu.' : null);
</script>

<svelte:head><title>{tr(`Bezpieczeństwo · ${data.pc.name} · LisekMovie Panel`)}</title></svelte:head>

<section class="section">
	<header><h1>{tr("Bezpieczeństwo")}</h1></header>
	<Verdict v={{ level: v.level, title: v.title, text: v.text || g.reach.why }}>
		{#if g.reach.level === 'public' && g.admin}<Confirm totp action="?/fixed" icon="check" label="Już to naprawiłem" text="Panel zapomni o wejściach spoza domu i sprawdzi od nowa. Zrób to dopiero po zamknięciu dostępu z internetu, na przykład po usunięciu przekierowania portu na routerze." />{/if}
	</Verdict>
	<div class="two">
		<article class="card">
			<h2><Icon name={g.on ? 'check' : 'lock'} size={18} />{tr(g.on ? 'Sterowanie komputerem jest włączone' : 'Sterowanie komputerem jest wyłączone')}</h2>
			<p>{tr('Sterowanie to terminal, pliki oraz wyłączanie i usypianie komputera. Podgląd informacji działa zawsze.')}</p>
			<ul>
				<li>{tr('Używa go tylko administrator.')}</li>
				<li>{tr(`Przed użyciem panel prosi o klucz dostępu albo kod 2FA i pyta znowu po ${data.minutes} minutach bez używania.`)}</li>
				<li>{tr('Każda komenda i każda operacja na plikach trafia do dziennika.')} <a href="/dziennik">{tr('Otwórz dziennik')}</a></li>
				{#if !data.remote}<li>{tr('Panel ma takie prawa jak ty na tym komputerze, bez praw administratora Windows.')}</li>{/if}
			</ul>
			<div class="row">
				{#if g.on}
					<Confirm danger action="?/off" icon="lock" label="Wyłącz sterowanie" text="Otwarty terminal się zamknie, a trwające kopiowanie plików się przerwie. Włączysz to z powrotem kluczem dostępu albo kodem." />
					{#if g.open}<Confirm action="?/lock" icon="key" label="Zamknij teraz" text="Terminal się zamknie, a panel poprosi o potwierdzenie przy następnym użyciu." />{/if}
				{:else}
					<Confirm primary totp action="?/on" icon="key" label="Włącz sterowanie" blocked={block} text="Administrator panelu będzie mógł wpisywać komendy, otwierać pliki i wyłączać ten komputer. Włącz to tylko wtedy, gdy panelu nie widać z internetu." />
				{/if}
			</div>
		</article>
		<article class="card">
			<h2><Icon name="shield" size={18} />{tr('Jak używać bezpiecznie')}</h2>
			<ul>
				<li>{tr('W domu otwieraj panel na tym komputerze albo z urządzeń w tej samej sieci.')}</li>
				<li>{tr('Poza domem połącz się najpierw przez VPN (WireGuard), a potem otwórz panel tym samym adresem co w domu.')}</li>
				<li>{tr('Nie przekierowuj portu panelu na routerze i nie używaj tuneli typu ngrok.')}</li>
				<li>{tr('Nie udostępniaj swojego konta. Innym osobom załóż konto z rolą „Podgląd”.')}</li>
			</ul>
			<p class="small mute">{tr('Panel sam pilnuje adresów, z których ktoś go otwiera. Gdy zauważy wejście z internetu, od razu blokuje terminal, pliki i wyłączanie komputera.')}</p>
		</article>
	</div>
	{#if data.remote && g.admin}
		<article class="card far">
			<h2><Icon name="link" size={18} />{tr('Połączenie z tym komputerem')}</h2>
			<p>{tr('Połączenie jest szyfrowane. Panel ma tam osobne konto bez praw administratora i może uruchomić tylko jeden program: ten, który czyta stan, pokazuje błędy oraz wyłącza i usypia komputer.')}</p>
			<form class="addr" method="POST" action="?/address" use:enhance={() => async ({ result, update }) => { const d = /** @type {any} */ (result).data ?? {}; toast(d.ok ? 'ok' : 'bad', d.ok ?? d.error ?? 'Nie udało się.'); await update({ reset: false }); }}>
				<label>{tr('Adres w sieci')}<input name="host" value={data.remote.host} required inputmode="decimal" autocomplete="off" /></label><button>{tr('Zmień adres')}</button>
			</form>
			<h3>{tr('Jak odłączyć na stałe')}</h3>
			<ol><li>{tr('Na tamtym komputerze otwórz PowerShell jako administrator i wklej komendę. Usunie konto, program i ustawienia.')}<CopyText text={data.remote.removeCommand} /></li><li>{tr('Potem usuń komputer z panelu.')}</li></ol>
			<div class="row"><Confirm danger action="?/forget" icon="trash" label="Usuń z panelu" text="Komputer zniknie z listy razem z historią wykresów. Program na tamtym komputerze usuniesz komendą wyżej." /></div>
		</article>
	{/if}
</section>

<style>
	.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-top: 14px; }
	.card { display: flex; flex-direction: column; gap: 10px; }
	h2 { display: flex; gap: 8px; align-items: center; margin: 0; }
	h2 :global(.ico) { color: var(--gold-ink); }
	p { margin: 0; }
	ul { margin: 0; padding-left: 20px; display: grid; gap: 8px; color: var(--ink-2); }
	.far { margin-top: 14px; }
	h3 { margin: 6px 0 0; font-size: var(--t-md); }
	ol { margin: 0; padding-left: 20px; display: grid; gap: 8px; }
	.addr { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; }
	.addr label { display: grid; gap: 6px; font-size: var(--t-sm); font-weight: 600; }
	.row { margin-top: auto; padding-top: 6px; }
	@media (max-width: 900px) { .two { grid-template-columns: minmax(0, 1fr); } }
</style>
