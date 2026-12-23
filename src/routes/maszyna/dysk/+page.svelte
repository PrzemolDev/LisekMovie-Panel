<script>
	import { page } from '$app/state';
	import DeviceCharts from '#lib/components/DeviceCharts.svelte';
	import MachineFacts from '#lib/components/MachineFacts.svelte';
	import { getContext } from 'svelte';
	const modern = /** @type {() => boolean} */ (getContext('machineLayout'));

	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Gauge from '#lib/components/Gauge.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import SecondCheck from '#lib/components/SecondCheck.svelte';
	import Status from '#lib/components/Status.svelte';
	import { ago, bytes } from '#lib/format.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const adv = $derived(data.mode === 'advanced');
	let scanning = $state(false);
	let cleaning = $state(false);
	let confirmOpen = $state(false);
	let code = $state('');
	let codeReady = $state(false);
	let asking = $state(false);
	/** @type {string[]} */
	let picked = $state([]);
	const items = $derived(data.cleanup?.items ?? []);
	const total = $derived(items.filter((/** @type {any} */ i) => picked.includes(i.id)).reduce((/** @type {number} */ s, /** @type {any} */ i) => s + i.bytes, 0));
	const needsCode = $derived(items.some((/** @type {any} */ i) => picked.includes(i.id) && (i.root || !i.safe)));
	const fullest = $derived([...(data.disks ?? [])].sort((a, b) => b.pct - a.pct)[0]);
	const KIND = /** @type {Record<string, [string, string]>} */ ({
		media: ['Filmy, seriale, muzyka', 'Biblioteka mediów. Panel jej nigdy nie usuwa.'],
		build: ['Pliki kompilacji serwera', 'Rust buduje serwer z kodu; zostawia dużo plików pośrednich. Można je bezpiecznie usuwać.'],
		cache: ['Pamięć podręczna', 'Pliki tymczasowe, odtwarzają się same.'],
		logs: ['Logi', 'Zapisy zdarzeń systemu i programów.'],
		system: ['System i programy', 'Linux i zainstalowane programy.'],
		docker: ['Docker', 'Obrazy i dane kontenerów.'],
		backup: ['Kopie zapasowe', 'Kopie baz i plików.'],
		trash: ['Kosz', 'Usunięte pliki czekające w koszu.'],
		other: ['Inne', 'Pozostałe pliki, np. w folderach użytkowników.']
	});
	const days = (/** @type {number} */ d) => (d < 1 ? 'mniej niż dzień' : d < 2 ? 'ok. 1 dzień' : `ok. ${Math.round(d)} dni`);
	const tr = useTr();
</script>

<svelte:head><title>{tr("Dysk · Maszyna · LisekMovie Panel")}</title></svelte:head>

<section class="section">
	<header><h1>{tr("Dysk i sprzątanie")}</h1><Help text="Ile miejsca zostało na dyskach maszyny, co je zajmuje i co można bezpiecznie usunąć. Panel usuwa tylko rzeczy, które da się odtworzyć (pliki kompilacji, pamięć podręczną, stare logi). Filmów, seriali i muzyki nigdy nie rusza." /></header>
	{#if modern() && data.configured && data.ok}
		<MachineFacts items={[
			['disk','Wolne miejsce',fullest ? bytes(fullest.avail) : null],
			['calendar','Do zapełnienia',fullest?.forecast?.days != null ? days(fullest.forecast.days) : null],
			['trash','Wybrano do usunięcia',total ? bytes(total) : '0 B']
		]}/>
	{/if}
	{#if !data.configured}
		<p class="mute">{tr("Maszyna nie jest podłączona. Zobacz zakładkę Przegląd.")}</p>
	{:else if !data.ok}
		<p class="err">{tr(data.error ?? 'Sprawdzam maszynę…')}</p>
	{:else}
		{#if fullest}
			<Verdict hero v={fullest.pct >= 95 ? { level: 'bad', title: `Dysk ${fullest.mount} jest prawie pełny (${fullest.pct}%)`, text: `Zostało tylko ${bytes(fullest.avail)}. Przy pełnym dysku aktualizacja serwera się nie zbuduje, a serwer może przestać zapisywać postęp oglądania.`, next: 'Kliknij „Sprawdź, co zajmuje miejsce”, potem zaznacz propozycje sprzątania i usuń je.' } : fullest.pct >= 85 ? { level: 'warn', title: `Dysk ${fullest.mount} zajęty w ${fullest.pct}%`, text: `Wolne ${bytes(fullest.avail)}. Warto niedługo posprzątać.` } : { level: 'ok', title: 'Miejsca na dysku wystarczy', text: `Najbardziej zajęty dysk: ${fullest.pct}%. Nic nie musisz robić.` }} />
		{/if}
		<div class="disks">
			{#each data.disks as d}
				<Gauge icon="disk" label={d.mount === '/' ? 'Dysk systemowy (/)' : d.mount} value={d.pct} warn={85} bad={95}
					meaning={{ ok: 'Miejsca wystarczy.', warn: 'Warto niedługo posprzątać.', bad: 'Zwolnij miejsce przed aktualizacją.' }}
					note="wolne {bytes(d.avail)} z {bytes(d.used + d.avail)}">
					<p class="fc small"><Icon name="calendar" size={14} />
						{#if d.forecast?.days != null}<span>{tr("Przy obecnym tempie (+")}{tr(bytes(d.forecast.perDay))} {tr("dziennie) miejsce skończy się za")} <b>{tr(days(d.forecast.days))}</b>.</span>
						{:else if d.forecast}<span>{tr("Zajętość się nie zwiększa.")}</span>
						{:else}<span>{tr("Prognoza pojawi się po kilku godzinach działania panelu.")}</span>{/if}
					</p>
				</Gauge>
			{/each}
		</div>

		<div class="scanrow">
			<form method="POST" action="?/scan" use:enhance={() => { scanning = true; return async ({ update }) => { await update({ reset: false }); scanning = false; }; }}>
				<button class="primary" disabled={scanning || data.scanning}><Icon name={scanning || data.scanning ? 'spinner' : 'search'} size={16} class={scanning || data.scanning ? 'spin' : ''} />{tr(scanning || data.scanning ? 'Sprawdzam… (na dużym dysku do kilku minut)' : data.scannedAt ? 'Sprawdź jeszcze raz' : 'Sprawdź, co zajmuje miejsce')}</button>
			</form>
			{#if data.scannedAt}<span class="small mute">{tr("Ostatnio sprawdzono")} {tr(ago(data.scannedAt))}</span>{/if}
		</div>
		{#if form?.err}<p class="err">{tr(form.err)}</p>{/if}
	{/if}
</section>

{#if modern() && data.ok}
	<DeviceCharts status={data.status} history={data.history} disksOnly gap={750000} range="24 h"/>
{/if}
{#if data.cleanup}
	<section class="section">
		<header><h2>{tr("Co można bezpiecznie usunąć")}</h2><Help text="Propozycje sprzątania z rozmiarem. Zaznacz, co chcesz usunąć, i kliknij przycisk na dole. Pozycje oznaczone „bezpieczne” odtworzą się same albo nie są potrzebne. Przy pozostałych przeczytaj opis." /></header>
		{#if !data.cleanup.root}<p class="small notice">{tr("Bez pomocnika root panel widzi tylko pliki użytkownika (kompilacja, cache). Logi systemowe, stare paczki i jądra pokaże po instalacji: w folderze panelu")} <code>{tr("npm run host-setup -- --root")}</code>.</p>{/if}
		{#if form?.results}
			<div class="card">
				{#each form.results as r}<p class="small res"><Status s={r.ok ? 'ok' : 'bad'} text={r.ok ? 'usunięto' : 'błąd'} /> {tr(r.label)}{#if !r.ok}: {tr(r.msg)}{/if}</p>{/each}
			</div>
		{/if}
		{#if !items.length}
			<p class="mute">{tr("Nie ma nic do sprzątnięcia.")}</p>
		{:else}
			<form method="POST" action="?/clean" use:enhance={() => { cleaning = true; return async ({ update }) => { await update({ reset: false }); cleaning = false; code = ''; confirmOpen = false; picked = []; }; }}>
				<div class="items">
					{#each items as i (i.id)}
						<label class="item card">
							<input type="checkbox" name="id" value={i.id} bind:group={picked} />
							<div>
								<p><b>{tr(i.label)}</b> <span class="size">{tr(bytes(i.bytes))}</span> {#if i.safe}<span class="chip lvl-ok"><Icon name="shield" size={13} />{tr("bezpieczne")}</span>{:else}<span class="chip lvl-warn"><Icon name="info" size={13} />{tr("przeczytaj opis")}</span>{/if}</p>
								<p class="small">{tr(i.text)}</p>
								{#if adv}<p class="small mute">{tr(i.id)}{tr(i.root ? ' · jako root' : '')}</p>{/if}
							</div>
						</label>
					{/each}
				</div>
				<p class="small mute">{tr("Filmy, seriale, muzyka i inne pliki biblioteki nigdy nie są na tej liście.")}</p>
				{#if data.actionsEnabled}
					{#if !confirmOpen}
						<button type="button" class="danger" disabled={!picked.length} onclick={() => (confirmOpen = true)}><Icon name="trash" size={16} />{tr(picked.length ? `Usuń zaznaczone (${bytes(total)})` : 'Zaznacz, co usunąć')}</button>
					{:else}
						<div class="confirm card">
							<p><b>{tr("Usunąć")} {tr(picked.length)} {tr(picked.length === 1 ? 'pozycję' : 'pozycji')} {tr("i zwolnić ok.")} {tr(bytes(total))}?</b></p>
							<p class="small">{tr("Serwer LisekMovie działa dalej, nikt nie zauważy przerwy. Usuniętych rzeczy nie da się przywrócić, ale wszystkie odtworzą się same albo nie są potrzebne.")}</p>
							{#if needsCode}<SecondCheck bind:code bind:ready={codeReady} bind:busy={asking} disabled={cleaning} label="Kod z aplikacji 2FA (dodatkowe zabezpieczenie przy sprzątaniu systemu)" />{/if}
							<p class="small mute">{tr("Ta czynność zostanie zapisana w dzienniku zdarzeń.")}</p>
							<div class="row">
								<button class="danger" disabled={cleaning || asking || (needsCode && !codeReady)}><Icon name={cleaning ? 'spinner' : 'trash'} size={16} class={cleaning ? 'spin' : ''} />{tr(cleaning ? 'Sprzątam… (może potrwać kilka minut)' : 'Tak, usuń')}</button>
								<button type="button" onclick={() => (confirmOpen = false)} disabled={cleaning}>{tr("Anuluj")}</button>
							</div>
						</div>
					{/if}
				{:else}
					<p class="small mute">{tr(page.data.locked ? 'Wszystkie akcje są zablokowane. Odblokuje je administrator w Ustawieniach.' : 'Sprzątanie jest wyłączone. Włącza je PANEL_ACTIONS=1 w pliku .env.')}</p>
				{/if}
			</form>
		{/if}
	</section>
{/if}

{#if data.usage}
	<section class="section">
		<header><h2>{tr("Co zajmuje miejsce")}</h2><Help text="Podsumowanie największych folderów na dysku, pogrupowanych w proste kategorie, i lista największych folderów." /></header>
		{#if data.usage.partial}<p class="small mute">{tr("Bez pomocnika root widać tylko folder domowy użytkownika, nie cały dysk.")}</p>{/if}
		<div class="usage">
			<div class="card kinds">
				<h3>{tr("Według rodzaju")}</h3>
				{#each data.usage.kinds as [k, n]}
					<p class="small"><b>{tr(KIND[k]?.[0] ?? k)}</b>: {tr(bytes(n))} <Help text={KIND[k]?.[1] ?? ''} /></p>
				{/each}
			</div>
			<div class="card">
				<h3>{tr("Największe foldery")}</h3>
				<table class="small">
					<tbody>
						{#each data.usage.big as e}<tr><td class="path">{tr(e.path)}</td><td>{tr(KIND[e.kind]?.[0] ?? '')}</td><td class="num">{tr(bytes(e.size))}</td></tr>{/each}
					</tbody>
				</table>
			</div>
		</div>
	</section>
{/if}

<style>
	.disks { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr)); margin-top: 14px; }
	.fc { display: flex; gap: 6px; align-items: flex-start; color: var(--ink-2); margin: 4px 0 0; }
	.fc :global(svg) { flex: none; margin-top: 3px; }
	.res { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
	.scanrow { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-top: 14px; }
	.items { display: grid; gap: 8px; }
	.item { display: grid; grid-template-columns: auto 1fr; gap: 12px; align-items: start; cursor: pointer; }
	.item input { margin-top: 4px; width: 18px; height: 18px; }
	.item p { margin: 2px 0; }
	.size { font-weight: 700; color: var(--gold-ink); margin-left: 6px; }
	.confirm { border-color: var(--danger-line); max-width: 560px; margin-top: 10px; }
	.confirm p { margin: 4px 0; }
	.row { display: flex; gap: 8px; margin-top: 8px; }
	.usage { display: grid; gap: 16px; grid-template-columns: minmax(240px, 1fr) minmax(0, 2.2fr); align-items: start; }
	@media (max-width: 760px) { .usage { grid-template-columns: 1fr; } }
	table { width: 100%; border-collapse: collapse; }
	td { padding: 6px 8px 6px 0; }
	td.path { word-break: break-all; }
	td.num { text-align: right; white-space: nowrap; }
	h3 { margin: 0 0 6px; font-size: var(--t-md); }
	.item .chip { margin-left: 6px; vertical-align: middle; }
</style>
