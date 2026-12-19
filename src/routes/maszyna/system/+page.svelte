<script>
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import LiveLog from '#lib/components/LiveLog.svelte';
	import Status from '#lib/components/Status.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { ago } from '#lib/format.js';
	import { later } from '#lib/later.svelte.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const adv = $derived(data.mode === 'advanced');
	// Streamed from the machine: the page shows at once, these fill in.
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const A = later(() => apt);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const PW = later(() => power);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const J = later(() => data.job);
	/** @type {any} */
	const apt = $derived(/** @type {any} */ (A.value));
	/** @type {any} */
	const power = $derived(/** @type {any} */ (PW.value));
	const noRoot = $derived(data.root ? null : 'Wymaga pomocnika administratora: npm run host-setup -- --root');
	/** @type {any} */
	const job = $derived(/** @type {any} */ (J.value));
	const jobRunning = $derived(job?.state === 'running');
	const updating = $derived(data.update?.state === 'running');
	const busyWhy = $derived(updating ? 'Trwa aktualizacja serwera LisekMovie. Poczekaj, aż się skończy.' : jobRunning ? 'Trwa inne zadanie. Poczekaj, aż się skończy.' : null);
	const aptJob = $derived(job && /^apt-/.test(job.name ?? ''));
	let showLog = $state(false);
	const pk = $derived(apt?.packages ?? []);
	const sec = $derived(pk.filter((/** @type {any} */ p) => p.security));
	const stale = $derived(!apt?.refreshed || Date.now() / 1000 - apt.refreshed > 3 * 86400);
	let all = $state(false);
	const listed = $derived(all || adv ? pk : pk.slice(0, 12));
	const kernel = (/** @type {string} */ n) => /^linux-(image|modules|headers)|^linux-generic/.test(n);
	const verdict = $derived(
		apt?.error
			? { level: 'bad', title: 'Nie udało się sprawdzić aktualizacji', text: apt.error }
			: sec.length
				? { level: 'warn', title: `Aktualizacje bezpieczeństwa: ${sec.length}`, text: `Łatki na znane luki w zabezpieczeniach. Wszystkich aktualizacji: ${pk.length}.`, next: 'Zainstaluj aktualizacje bezpieczeństwa. Serwer zwykle działa dalej bez przerwy.' }
				: pk.length
					? { level: 'info', title: `Dostępne aktualizacje: ${pk.length}`, text: 'Żadna nie jest pilna (brak łatek bezpieczeństwa).', next: 'Możesz je zainstalować w wolnej chwili, najlepiej gdy nikt nie ogląda.' }
					: { level: 'ok', title: 'System jest aktualny', text: stale ? 'Ale lista nie była dawno odświeżana. Kliknij „Sprawdź aktualizacje”.' : 'Nic nie musisz robić.' }
	);
	const sched = $derived(power?.scheduled ? { at: new Date(power.scheduled), mode: power.mode } : null);
	let at = $state('04:00');
	let what = $state('reboot');
	const onJobLine = (/** @type {string} */ l) => {
		if (l.startsWith('== finished')) setTimeout(() => invalidateAll(), 800);
	};
</script>

<svelte:head><title>System · Maszyna · LisekMovie Panel</title></svelte:head>

{#if !data.configured}
	<p class="mute section">Maszyna nie jest podłączona. Zobacz zakładkę Przegląd.</p>
{:else}
	<section class="section">
		<header><h1>System maszyny</h1><Help text="System operacyjny laptopa, na którym działa serwer: aktualizacje programów systemowych i włączanie / wyłączanie maszyny." /></header>
		{#if !data.root}<p class="small notice"><Icon name="lock" size={14} /> Na maszynie nie ma pomocnika administratora, więc przyciski są wyłączone. Zainstaluj go raz: w folderze panelu <code>npm run host-setup -- --root</code>.</p>{/if}

		<article class="card">
			<div class="hd"><h2><Icon name="shield" size={18} />Aktualizacje systemu</h2><Help text="Nowe wersje programów systemowych (Ubuntu/Debian). „Bezpieczeństwa” łatają znane luki i warto je instalować szybko. Serwer LisekMovie aktualizuje się osobno, w Przeglądzie." /></div>
			{#if !A.ready}
				<p class="mute loading"><Icon name="spinner" size={16} class="spin" />Sprawdzam na maszynie, co jest do zaktualizowania (kilka sekund)…</p>
			{:else}
			<Verdict compact v={verdict} />
			{#if apt?.refreshed}<p class="small mute">Lista sprawdzona {ago(apt.refreshed * 1000)}.</p>{/if}
			{#if apt?.reboot}<p class="small warnline"><Icon name="restart" size={14} /><span><b>Po aktualizacjach trzeba uruchomić maszynę ponownie</b>, żeby zadziałały (np. nowe jądro systemu). Możesz to zaplanować niżej, np. na noc.</span></p>{/if}
			{#if data.actionsEnabled && !apt?.error}
				<div class="acts">
					<Confirm action="?/refresh" icon="refresh" label="Sprawdź aktualizacje" blocked={noRoot ?? busyWhy} onDone={() => (showLog = true)} text="Maszyna pobierze aktualną listę pakietów. Niczego nie instaluje. Trwa zwykle pół minuty." />
					{#if sec.length}<Confirm action="?/upgrade" icon="shield" primary label="Zainstaluj aktualizacje bezpieczeństwa" fields={{ which: 'security' }} blocked={noRoot ?? busyWhy} onDone={() => (showLog = true)}
						text={`Zainstaluje ${sec.length} łatek bezpieczeństwa. Trwa kilka minut. Konfiguracja programów zostaje bez zmian. Serwer LisekMovie działa dalej.`}
						interrupts={sec.some((/** @type {any} */ p) => /^postgresql/.test(p.name)) ? 'Wśród nich jest baza danych: serwer może na chwilę stracić z nią połączenie.' : null} />{/if}
					{#if pk.length}<Confirm action="?/upgrade" icon="download" label="Zainstaluj wszystkie" totp fields={{ which: 'all' }} blocked={noRoot ?? busyWhy} onDone={() => (showLog = true)}
						text={`Zainstaluje wszystkie ${pk.length} aktualizacji. Żaden program nie zostanie usunięty (jeśli aktualizacja wymaga usunięcia, zatrzyma się). Trwa do kilkunastu minut.`}
						interrupts="Jeśli wśród aktualizacji jest baza danych albo biblioteki serwera, serwer może na chwilę przestać odpowiadać." />{/if}
				</div>
			{/if}
			{#if pk.length}
				<div class="card flat tbl">
					<table class="stack">
						<thead><tr><th>Program</th><th>Rodzaj</th>{#if adv}<th>Teraz</th>{/if}<th>Nowa wersja</th></tr></thead>
						<tbody>
							{#each listed as p}
								<tr><td data-l="Program" class="mono">{p.name}</td><td data-l="Rodzaj">{#if p.security}<Status s="warn" text="bezpieczeństwo" />{:else if kernel(p.name)}<span class="small">jądro systemu</span>{:else}<span class="small mute">zwykła</span>{/if}</td>{#if adv}<td data-l="Teraz" class="mono small">{p.from}</td>{/if}<td data-l="Nowa wersja" class="mono small">{p.to}</td></tr>
							{/each}
						</tbody>
					</table>
					{#if !adv && pk.length > listed.length}<button class="ghost" onclick={() => (all = true)}>Pokaż wszystkie ({pk.length})</button>{/if}
				</div>
				{#if apt.remove > 0}<p class="small warnline"><Icon name="warn" size={14} />Pełna aktualizacja chciałaby usunąć {apt.remove} pakietów, więc „Zainstaluj wszystkie” się zatrzyma. Pokaż to koledze.</p>{/if}
			{/if}
			{/if}
			{#if aptJob || showLog}
				<div class="job">
					<div class="hd"><h3>{job?.name === 'apt-refresh' ? 'Sprawdzanie aktualizacji' : 'Instalacja aktualizacji'}</h3>
						{#if jobRunning}<Status s="run" text="trwa" />{:else if job?.state === 'done'}<Status s={job.exit === 0 ? 'ok' : 'bad'} text={job.exit === 0 ? 'udało się' : 'nie udało się'} />{/if}</div>
					<LiveLog which="job" onLine={onJobLine} />
				</div>
			{/if}
		</article>

		<article class="card">
			<div class="hd"><h2><Icon name="power" size={18} />Zasilanie</h2><Help text="Ponowne uruchomienie albo wyłączenie całego laptopa. Na ten czas serwer LisekMovie i ten panel tracą z nim kontakt." /></div>
			{#if sched}
				<Verdict compact v={{ level: 'info', title: `${sched.mode === 'poweroff' ? 'Wyłączenie' : 'Ponowne uruchomienie'} zaplanowane na ${sched.at.toLocaleString('pl-PL', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}`, text: 'Możesz to anulować.' }}>
					{#if data.actionsEnabled}<Confirm action="?/cancel" icon="x" label="Anuluj" blocked={noRoot} text="Zaplanowane ponowne uruchomienie / wyłączenie maszyny nie nastąpi." />{/if}
				</Verdict>
			{/if}
			{#if data.actionsEnabled}
				<div class="acts">
					<Confirm action="?/power" icon="restart" label="Uruchom maszynę ponownie" danger totp fields={{ what: 'reboot' }} blocked={noRoot ?? (updating ? busyWhy : null)}
						text={`Laptop ${data.hostName} uruchomi się ponownie za 5 sekund. Wraca zwykle po 1–3 minutach; serwer LisekMovie włączy się sam.`}
						interrupts="Oglądanie zatrzyma się u wszystkich na 1–3 minuty." />
					<Confirm action="?/power" icon="power" label="Wyłącz maszynę" danger totp fields={{ what: 'poweroff' }} blocked={noRoot ?? (updating ? busyWhy : null)}
						text={`Laptop ${data.hostName} wyłączy się za 5 sekund. Z panelu nie da się go potem włączyć: trzeba nacisnąć przycisk zasilania na laptopie.`}
						interrupts="Serwer LisekMovie przestanie działać, dopóki ktoś nie włączy laptopa." />
					<Confirm action="?/power" icon="calendar" label="Zaplanuj o godzinie…" totp fields={{ what, at }} blocked={noRoot}
						text="Maszyna uruchomi się ponownie albo wyłączy o podanej godzinie (najbliższej takiej). Dobra pora to noc, gdy nikt nie ogląda. Do tego czasu możesz to anulować.">
						{#snippet extra()}
							<div class="plan">
								<label>Co<select bind:value={what}><option value="reboot">uruchom ponownie</option><option value="poweroff">wyłącz</option></select></label>
								<label>Godzina<input type="time" bind:value={at} required /></label>
							</div>
						{/snippet}
					</Confirm>
				</div>
			{/if}
			{#if form?.actError}<p class="err small">{form.actError}</p>{/if}
		</article>
	</section>
{/if}

<style>
	.loading { display: flex; gap: 8px; align-items: center; margin: 10px 0; }
	.card { margin-top: 14px; }
	.hd { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
	.hd h2, .hd h3 { margin: 0; display: inline-flex; gap: 8px; align-items: center; }
	.hd h2 { font-size: var(--t-lg); }
	article p { margin: 8px 0; }
	.notice, .warnline { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
	.warnline { color: var(--warn-ink); }
	.acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-start; margin-top: 12px; }
	.tbl { margin-top: 12px; overflow-x: auto; }
	table { width: 100%; border-collapse: collapse; }
	th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid var(--line); }
	th { font-size: var(--t-xs); color: var(--ink-3); font-weight: 600; }
	.job { margin-top: 16px; }
	.plan { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 8px; }
	.plan label { margin: 0; }
</style>
