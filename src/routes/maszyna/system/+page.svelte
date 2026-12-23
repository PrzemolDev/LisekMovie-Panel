<script>
	import MachineFacts from '#lib/components/MachineFacts.svelte';
	import { getContext } from 'svelte';
	const modern = /** @type {() => boolean} */ (getContext('machineLayout'));

	import { useTr, dateLocale } from '#lib/i18n.js';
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
	const A = later(() => data.apt);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const PW = later(() => data.power);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const J = later(() => data.job);
	/** @type {any} */
	const apt = $derived(/** @type {any} */ (A.value));
	/** @type {any} */
	const power = $derived(/** @type {any} */ (PW.value));
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const PS = later(() => data.powerSet);
	/** @type {any} */
	const ps = $derived(/** @type {any} */ (PS.value));
	const bat = $derived(data.battery);
	const profiles = $derived(String(ps?.profiles ?? '').trim().split(/\s+/).filter(Boolean));
	const LID = /** @type {Record<string, [string, string]>} */ ({
		ignore: ['Nic nie rób', 'Maszyna działa dalej z zamkniętą klapą. Najlepsze dla serwera.'],
		lock: ['Zablokuj ekran', 'Działa dalej, ekran się blokuje.'],
		suspend: ['Uśpij', 'Maszyna zasypia i serwer przestaje działać, dopóki ktoś jej nie obudzi.'],
		poweroff: ['Wyłącz', 'Maszyna się wyłącza.']
	});
	const PROF = /** @type {Record<string, [string, string]>} */ ({
		performance: ['Wydajność', 'Szybciej przygotowuje filmy, zużywa więcej prądu i grzeje się bardziej.'],
		balanced: ['Zrównoważony', 'Dobry wybór na co dzień.'],
		'power-saver': ['Oszczędzanie energii', 'Ciszej i chłodniej, ale przygotowanie filmów (transkodowanie) może się nie wyrabiać.']
	});
	const BST = /** @type {Record<string, string>} */ ({ Full: 'naładowana', Charging: 'ładuje się', Discharging: 'rozładowuje się', 'Not charging': 'nie ładuje (pełna albo ochrona baterii)', Unknown: 'nieznany stan' });
	let lid = $state('ignore');
	let prof = $state('balanced');
	$effect(() => {
		if (ps?.lid) lid = ps.lid;
		if (ps?.profile) prof = ps.profile;
	});
	const noRoot = $derived(data.root ? null : data.root === null ? 'Panel czeka na pierwszą odpowiedź maszyny.' : 'Wymaga pomocnika administratora: npm run host-setup -- --root');
	/** @type {any} */
	const job = $derived(/** @type {any} */ (J.value));
	const jobRunning = $derived(job?.state === 'running');
	const updating = $derived(data.update?.state === 'running');
	const busyWhy = $derived(updating ? 'Trwa aktualizacja serwera LisekMovie. Poczekaj, aż się skończy.' : jobRunning ? 'Trwa inne zadanie. Poczekaj, aż się skończy.' : null);
	const aptJob = $derived(job && /^apt-/.test(job.name ?? ''));
	let showLog = $state(false);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const MBK = later(() => data.machineBackups);
	/** @type {any} */
	const mb = $derived(/** @type {any} */ (MBK.value));
	const mbJob = $derived(job && /^mb-/.test(job.name ?? '') && (jobRunning || Date.now() / 1000 - (job.finished ?? 0) < 3600));
	let showMbLog = $state(false);
	let dest = $state('');
	$effect(() => {
		if (mb?.dest && !dest) dest = mb.dest;
	});
	const kb = (/** @type {number} */ n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} kB`);
	const when = (/** @type {number} */ t) => new Date(t * 1000).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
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
	const tr = useTr();
</script>

<svelte:head><title>{tr("System · Maszyna · LisekMovie Panel")}</title></svelte:head>

{#if !data.configured}
	<p class="mute section">{tr("Maszyna nie jest podłączona. Zobacz zakładkę Przegląd.")}</p>
{:else}
	<section class="section">
		<header><h1>{tr("System maszyny")}</h1><Help text="System operacyjny maszyny, na której działa serwer: aktualizacje programów systemowych i włączanie / wyłączanie maszyny." /></header>
	{#if modern() && data.configured}
		<MachineFacts items={[
			['download','Aktualizacje systemu',apt?.packages?.length],
			['shield','Aktualizacje bezpieczeństwa',apt?.packages ? sec.length : null],
			['database','Kopie ustawień',mb?.files?.length]
		]}/>
	{/if}
		{#if data.root === false}<p class="small notice"><Icon name="lock" size={14} /> {tr("Na maszynie nie ma pomocnika administratora, więc przyciski są wyłączone. Zainstaluj go raz: w folderze panelu")} <code>{tr("npm run host-setup -- --root")}</code>.</p>{/if}

		<article class="card">
			<div class="hd"><h2><Icon name="shield" size={18} />{tr("Aktualizacje systemu")}</h2><Help text="Nowe wersje programów systemowych (Ubuntu/Debian). „Bezpieczeństwa” łatają znane luki i warto je instalować szybko. Serwer LisekMovie aktualizuje się osobno, w Przeglądzie." /></div>
			{#if !A.ready}
				<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Sprawdzam na maszynie, co jest do zaktualizowania (kilka sekund)…")}</p>
			{:else}
			<Verdict compact v={verdict} />
			{#if apt?.refreshed}<p class="small mute">{tr("Lista sprawdzona")} {tr(ago(apt.refreshed * 1000))}.</p>{/if}
			{#if apt?.reboot}<p class="small warnline"><Icon name="restart" size={14} /><span><b>{tr("Po aktualizacjach trzeba uruchomić maszynę ponownie")}</b>{tr(", żeby zadziałały (np. nowe jądro systemu). Możesz to zaplanować niżej, np. na noc.")}</span></p>{/if}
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
						<thead><tr><th>{tr("Program")}</th><th>{tr("Rodzaj")}</th>{#if adv}<th>{tr("Teraz")}</th>{/if}<th>{tr("Nowa wersja")}</th></tr></thead>
						<tbody>
							{#each listed as p}
								<tr><td data-l="Program" class="mono">{tr(p.name)}</td><td data-l="Rodzaj">{#if p.security}<Status s="warn" text="bezpieczeństwo" />{:else if kernel(p.name)}<span class="small">{tr("jądro systemu")}</span>{:else}<span class="small mute">{tr("zwykła")}</span>{/if}</td>{#if adv}<td data-l="Teraz" class="mono small">{tr(p.from)}</td>{/if}<td data-l="Nowa wersja" class="mono small">{tr(p.to)}</td></tr>
							{/each}
						</tbody>
					</table>
					{#if !adv && pk.length > listed.length}<button class="ghost" onclick={() => (all = true)}>{tr("Pokaż wszystkie (")}{tr(pk.length)})</button>{/if}
				</div>
				{#if apt.remove > 0}<p class="small warnline"><Icon name="warn" size={14} />{tr("Pełna aktualizacja chciałaby usunąć")} {tr(apt.remove)} {tr("pakietów, więc „Zainstaluj wszystkie” się zatrzyma. Pokaż to koledze.")}</p>{/if}
			{/if}
			{/if}
			{#if aptJob || showLog}
				<div class="job">
					<div class="hd"><h3>{tr(job?.name === 'apt-refresh' ? 'Sprawdzanie aktualizacji' : 'Instalacja aktualizacji')}</h3>
						{#if jobRunning}<Status s="run" text="trwa" />{:else if job?.state === 'done'}<Status s={job.exit === 0 ? 'ok' : 'bad'} text={job.exit === 0 ? 'udało się' : 'nie udało się'} />{/if}</div>
					<LiveLog which="job" onLine={onJobLine} />
				</div>
			{/if}
		</article>

		<article class="card">
			<div class="hd"><h2><Icon name="power" size={18} />{tr("Zasilanie")}</h2><Help text="Ponowne uruchomienie albo wyłączenie całej maszyny. Na ten czas serwer LisekMovie nie działa, a panel traci z nią kontakt." /></div>
			{#if sched}
				<Verdict compact v={{ level: 'info', title: `${sched.mode === 'poweroff' ? 'Wyłączenie' : 'Ponowne uruchomienie'} zaplanowane na ${sched.at.toLocaleString(dateLocale(), { weekday: 'long', hour: '2-digit', minute: '2-digit' })}`, text: 'Możesz to jeszcze odwołać.' }}>
					{#if data.actionsEnabled}<Confirm action="?/cancel" icon="x" label="Odwołaj" blocked={noRoot} text="Zaplanowane ponowne uruchomienie / wyłączenie maszyny nie nastąpi." />{/if}
				</Verdict>
			{/if}
			{#if data.actionsEnabled}
				<div class="acts">
					<Confirm action="?/power" icon="restart" label="Uruchom maszynę ponownie" danger totp wait fields={{ what: 'reboot' }} blocked={noRoot ?? (updating ? busyWhy : null)}
						effects={[['restart', `Maszyna ${data.hostName} wyłączy się i włączy od nowa. Wraca zwykle po 1–3 minutach.`], ['server', 'Serwer LisekMovie i baza zatrzymają się na ten czas, a potem włączą się same.'], ['ok', 'Dane zostają.', 'ok']]}
						interrupts="Oglądanie zatrzyma się u wszystkich na 1–3 minuty." />
					<Confirm action="?/power" icon="power" label="Wyłącz maszynę" danger totp wait fields={{ what: 'poweroff' }} blocked={noRoot ?? (updating ? busyWhy : null)}
						effects={[['power', `Maszyna ${data.hostName} się wyłączy, a serwer LisekMovie i baza się zatrzymają.`], ['warn', 'Z panelu nie da się jej potem włączyć. Ktoś musi nacisnąć przycisk zasilania na maszynie.', 'warn'], ['ok', 'Dane zostają.', 'ok']]}
						interrupts="Serwer LisekMovie przestanie działać, dopóki ktoś nie włączy maszyny." />
					<Confirm action="?/power" icon="calendar" label="Zaplanuj o godzinie…" totp fields={{ what, at }} blocked={noRoot}
						text="Maszyna uruchomi się ponownie albo wyłączy o podanej godzinie (najbliższej takiej). Dobra pora to noc, gdy nikt nie ogląda. Do tego czasu możesz to anulować.">
						{#snippet extra()}
							<div class="plan">
								<label>{tr("Co")}<select bind:value={what}><option value="reboot">{tr("uruchom ponownie")}</option><option value="poweroff">{tr("wyłącz")}</option></select></label>
								<label>{tr("Godzina")}<input type="time" bind:value={at} required /></label>
							</div>
						{/snippet}
					</Confirm>
				</div>
			{/if}
			{#if form?.actError}<p class="err small">{tr(form.actError)}</p>{/if}
		</article>
		{#if bat || (PS.ready && (ps?.hasLid || profiles.length || ps?.governor))}
		<article class="card">
			<div class="hd"><h2><Icon name="battery" size={18} />{tr("Ustawienia zasilania")}</h2><Help text="Bateria, zasilacz i to, jak maszyna oszczędza prąd. Pokazuje tylko to, co ta maszyna ma (komputer stacjonarny nie ma baterii ani klapy)." /></div>
			{#if bat}
				{@const b = bat.batteries[0]}
				<dl class="kv">
					<dt>{tr("Zasilacz")}</dt><dd>{#if bat.ac === false}<Status s="warn" text="odłączony: działa na baterii" />{:else}<Status s="ok" text="podłączony" />{/if}</dd>
					<dt>{tr("Bateria")}</dt><dd>{tr(b.percent)}% <span class="small mute">({tr(BST[b.status] ?? b.status)})</span></dd>
					{#if bat.health?.percent != null}<dt>{tr("Stan baterii")}</dt><dd>{tr(bat.health.percent)}{tr("% pierwotnej pojemności")}{#if bat.health.cycles}{tr(' ')}<span class="small mute">· {tr(bat.health.cycles)} {tr("cykli")}</span>{/if}{#if bat.health.percent < 60} <Status s="warn" text="zużyta" />{/if}</dd>{/if}
				</dl>
				{#if bat.ac === false}<p class="small warnline"><Icon name="warn" size={14} />{tr("Bez zasilacza maszyna wyłączy się, gdy bateria się wyczerpie. Podłącz ładowarkę.")}</p>{/if}
			{/if}
			{#if PS.ready && !ps?.error}
				{#if ps.hasLid}
					<form class="setrow" onsubmit={(e) => e.preventDefault()}>
						<label><span>{tr("Po zamknięciu klapy")}</span><select bind:value={lid}>{#each Object.entries(LID) as [k, [n]]}<option value={k}>{tr(n)}</option>{/each}</select></label>
						<span class="small mute">{tr(LID[lid]?.[1])}</span>
						{#if data.actionsEnabled && lid !== ps.lid}<Confirm action="?/powerSet" icon="check" small label="Zapisz" fields={{ what: 'lid', value: lid }} blocked={noRoot} text={`Po zamknięciu klapy: ${LID[lid]?.[0]}. ${LID[lid]?.[1]} Zmiana działa od razu i zostaje po restarcie.`} interrupts={lid === 'suspend' || lid === 'poweroff' ? 'Jeśli ktoś zamknie klapę, serwer przestanie działać.' : null} />{/if}
					</form>
					{#if ps.lid === 'suspend' || ps.lid === 'poweroff'}<p class="small warnline"><Icon name="warn" size={14} /><span>{tr("Teraz zamknięcie klapy")} <b>{tr(ps.lid === 'suspend' ? 'usypia' : 'wyłącza')} {tr("maszynę")}</b>{tr(", więc serwer przestaje działać. Dla serwera ustaw „Nic nie rób”.")}</span></p>{/if}
				{/if}
				{#if profiles.length}
					<form class="setrow" onsubmit={(e) => e.preventDefault()}>
						<label><span>{tr("Tryb pracy")}</span><select bind:value={prof}>{#each profiles as k}<option value={k}>{tr(PROF[k]?.[0] ?? k)}</option>{/each}</select></label>
						<span class="small mute">{tr(PROF[prof]?.[1] ?? '')}</span>
						{#if data.actionsEnabled && prof !== ps.profile}<Confirm action="?/powerSet" icon="check" small label="Zapisz" fields={{ what: 'profile', value: prof }} blocked={noRoot} text={`Tryb pracy: ${PROF[prof]?.[0] ?? prof}. ${PROF[prof]?.[1] ?? ''}`} />{/if}
					</form>
				{:else if adv && ps.governor}
					<p class="small mute">{tr("Sterowanie procesorem:")} <span class="mono">{tr(ps.governor)}</span> {tr("(brak programu power-profiles-daemon, więc trybu nie da się zmienić z panelu).")}</p>
				{/if}
			{/if}
		</article>
		{/if}

		<article class="card" id="kopia-maszyny">
			<div class="hd"><h2><Icon name="database" size={18} />{tr("Kopia ustawień maszyny")}</h2><Help text="Jeden plik z tym, czego potrzeba, żeby postawić serwer od nowa: ustawienia serwera, najnowsza kopia bazy, harmonogram i strażnik z panelu, ustawienia SSH, sieci i dysków oraz listy programów i usług. Bez kluczy WireGuard. Plik zawiera hasła serwera, więc zostaje na maszynie albo na Twoim dysku USB i nie da się go pobrać przez przeglądarkę." /></div>
			{#if !MBK.ready && data.root}
				<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Pytam maszynę o kopie…")}</p>
			{:else if mb?.error}
				<Verdict compact v={{ level: 'bad', title: 'Nie udało się odczytać kopii', text: mb.error }} />
			{:else if mb}
				{#if !mb.files?.length}
					<Verdict compact v={{ level: 'warn', title: 'Nie ma jeszcze kopii ustawień maszyny', text: 'Zrób pierwszą teraz, najlepiej od razu na dysk USB. Możesz też ustawić ją w Harmonogramie.' }} />
				{:else}
					<div class="card flat tbl">
						<table class="stack">
							<thead><tr><th>{tr("Kiedy")}</th><th>{tr("Gdzie")}</th><th class="num">{tr("Rozmiar")}</th><th><span class="sr">{tr("Akcje")}</span></th></tr></thead>
							<tbody>
								{#each mb.files as f}
									<tr>
										<td data-l="Kiedy">{tr(when(f.mtime))}</td>
										<td data-l="Gdzie" class="mono small">{tr(f.dir)}</td>
										<td data-l="Rozmiar" class="num">{tr(kb(f.size))}</td>
										<td data-l="Akcje"><div class="acts tight">
											<form method="POST" action="?/mbVerify" use:enhance={() => async ({ update }) => update({ reset: false, invalidateAll: false })}><input type="hidden" name="name" value={f.name} /><button class="ghost small"><Icon name="check" size={14} />{tr("Sprawdź, czy kompletna")}</button></form>
											{#if data.actionsEnabled}<Confirm small action="?/mbRestore" icon="undo" label="Przywróć" totp fields={{ name: f.name }} blocked={noRoot ?? busyWhy} onDone={() => (showMbLog = true)}
												text="Panel najpierw zrobi kopię obecnych ustawień, potem przywróci z tej kopii ustawienia serwera (.env, install.conf) oraz harmonogram i strażnika, i uruchomi serwer ponownie. Baza danych zostaje bez zmian (przywracasz ją osobno w Maszyna → Serwer). Ustawienia SSH, sieci i dysków są w kopii do przeniesienia ręcznie."
												interrupts="Serwer uruchomi się ponownie (kilka sekund przerwy)." />{/if}
										</div>
										{#if form?.mbCheck?.name === f.name}{@const c = form.mbCheck}<p class="small" class:okc={c.valid && c.database && c.settings} class:badc={!c.valid}>
											{#if !c.valid}{tr("Kopia jest uszkodzona:")} {tr(c.message)}.{:else}{tr("Kopia jest cała (")}{tr(c.files)} {tr("plików, sumy kontrolne się zgadzają). Baza danych:")} {tr(c.database ? 'jest' : 'BRAK albo pusta')}{tr(". Ustawienia serwera:")} {tr(c.settings ? 'są' : 'brak')}.{/if}</p>{/if}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
				{#if data.actionsEnabled}
					<div class="acts">
						<Confirm action="?/mbBackup" icon="database" primary={!mb.files?.length} label="Zrób kopię teraz" fields={{ dest }} blocked={noRoot ?? busyWhy} onDone={() => (showMbLog = true)}
							text="Maszyna zrobi kopię bazy danych i spakuje ją razem z ustawieniami do jednego pliku (dostęp tylko dla administratora systemu). W wybranym folderze zostaje 10 najnowszych kopii.">
							{#snippet extra()}
								<label class="row">{tr("Gdzie zapisać")}<select bind:value={dest}>
									<option value="">{tr("na maszynie (/var/backups/lisekmovie/machine)")}</option>
									{#each mb.disks ?? [] as d}{@const [path, size, avail] = String(d).split('\t')}<option value={path}>{tr(path)} {tr("(wolne")} {tr(avail)} {tr("z")} {tr(size)})</option>{/each}
									{#if mb.dest && !(mb.disks ?? []).some((/** @type {string} */ d) => d.startsWith(mb.dest + '\t'))}<option value={mb.dest}>{tr(mb.dest)}</option>{/if}
								</select></label>
								<p class="small mute">{tr("Dysk USB podłączony do maszyny pojawia się tu sam (folder pod /media albo /mnt). Kopia na innym dysku przetrwa awarię dysku maszyny.")}</p>
							{/snippet}
						</Confirm>
					</div>
				{/if}
			{/if}
			{#if mbJob || showMbLog}
				<div class="job">
					<div class="hd"><h3>{tr(job?.name === 'mb-restore' ? 'Przywracanie ustawień' : 'Kopia ustawień maszyny')}</h3>
						{#if jobRunning}<Status s="run" text="trwa" />{:else if job?.state === 'done'}<Status s={job.exit === 0 ? 'ok' : 'bad'} text={job.exit === 0 ? 'udało się' : 'nie udało się'} />{/if}</div>
					<LiveLog which="job" onLine={onJobLine} />
				</div>
			{/if}
		</article>
	</section>
{/if}

<style>
	.loading { display: flex; gap: 8px; align-items: center; margin: 10px 0; }
	.card { margin-top: 14px; }
	.hd { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-bottom: 8px; }
	.hd h2, .hd h3 { margin: 0; display: inline-flex; gap: 8px; align-items: center; }
	.hd h2 { font-size: var(--t-lg); }
	article p { margin: 8px 0; }
	.notice, .warnline { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
	.warnline { color: var(--warn-ink); }
	.kv { display: grid; grid-template-columns: minmax(140px, max-content) 1fr; gap: 8px 18px; margin: 8px 0; }
	.kv dt { color: var(--ink-3); }
	.kv dd { margin: 0; }
	.tight { gap: 6px; margin-top: 0; }
	.row { display: flex; gap: 10px; align-items: center; margin: 8px 0; flex-wrap: wrap; }
	.okc { color: var(--ok-ink); }
	.badc { color: var(--bad-ink); }
	.setrow { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; margin-top: 12px; }
	.setrow label { display: flex; gap: 10px 18px; align-items: center; flex-wrap: wrap; }
	.setrow label span { min-width: 140px; color: var(--ink-3); white-space: nowrap; }
	.setrow select { width: auto; min-width: 200px; font-size: inherit; }
	.acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-start; margin-top: 12px; }
	.tbl { margin-top: 12px; overflow-x: auto; }
	table { width: 100%; border-collapse: collapse; }
	th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid var(--line); }
	th { font-size: var(--t-xs); color: var(--ink-3); font-weight: 600; }
	.job { margin-top: 16px; }
	.plan { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 8px; }
	.plan label { margin: 0; }
</style>
