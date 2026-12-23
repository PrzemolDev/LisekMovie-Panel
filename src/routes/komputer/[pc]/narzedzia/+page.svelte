<!-- Things done to a computer from afar: power, a look at the screen, cleaning, updates, errors. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import { ago, bytes, plural, when } from '#lib/format.js';
	import Confirm from '#lib/components/Confirm.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PcGate from '#lib/components/PcGate.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	/** @type {{ data: any }} */
	let { data } = $props();
	const tr = useTr();
	const here = $derived(data.pc.here);

	/** Answers by task, kept until the page is left. @type {Record<string, { busy?: boolean, error?: string, r?: any, at?: number }>} */
	let got = $state({});
	/** @param {string} co */
	async function get(co) {
		got[co] = { ...got[co], busy: true, error: '' };
		const r = await fetch(`/komputer/${page.params.pc}/narzedzia/dane?co=${co}`).catch(() => null);
		const j = await r?.json().catch(() => null);
		if (r?.status === 423) invalidate('app:pc');
		got[co] = r?.ok ? { r: j, at: Date.now() } : { error: j?.message ?? 'Panel nie odpowiedział. Spróbuj jeszcze raz.' };
	}

	let now = $state(Date.now());
	$effect(() => {
		if (!data.planned) return;
		const t = setInterval(() => (now = Date.now()), 500);
		return () => clearInterval(t);
	});
	const left = $derived(data.planned ? Math.min(60, Math.max(0, Math.round((data.planned.at - now) / 1000))) : 0);
	const note = $derived(here ? ' Panel działa na tym komputerze, więc też przestanie odpowiadać.' : '');
	const clean = $derived(got.sprzatanie?.r);
	const upd = $derived(got.aktualizacje?.r);
	const errs = $derived(got.bledy?.r?.items ?? []);
	const shot = $derived(got.ekran?.r);
</script>

<svelte:head><title>{tr(`Narzędzia · ${data.pc.name} · LisekMovie Panel`)}</title></svelte:head>

{#snippet head(/** @type {string} */ icon, /** @type {string} */ title, /** @type {string} */ co, /** @type {string} */ label)}
	<div class="hd"><h2><Icon name={icon} size={18} />{tr(title)}</h2>
		<button onclick={() => get(co)} disabled={got[co]?.busy}><Icon name={got[co]?.busy ? 'spinner' : got[co]?.r ? 'refresh' : 'search'} size={16} class={got[co]?.busy ? 'spin' : ''} />{tr(got[co]?.busy ? 'Sprawdzam…' : got[co]?.r ? (co === 'ekran' ? 'Zrób nowy zrzut' : 'Sprawdź ponownie') : label)}</button></div>
	{#if got[co]?.error}<p class="badc small" role="alert">{tr(got[co].error)}</p>{/if}
{/snippet}

<section class="section">
	<header><h1>{tr("Narzędzia")}</h1></header>
	{#if !data.windows}
		<Verdict v={{ level: 'info', title: 'Narzędzia działają tylko na komputerach z Windows', text: 'Ten komputer ma inny system. Informacje, terminal i pliki działają normalnie.' }} />
	{:else if !data.gate.open}
		<PcGate gate={data.gate} what="Otwórz narzędzia" icon="wrench" />
	{:else}
		{#if data.planned && left > 0}
			<Verdict v={{ level: 'warn', title: data.planned.what === 'off' ? `Komputer wyłączy się za ${left} s` : `Komputer uruchomi się ponownie za ${left} s`, text: 'Zapisz otwarte pliki albo odwołaj to teraz.' }}>
				<Confirm primary action="?/power" icon="undo" label="Odwołaj" fields={{ what: 'cancel' }} text="Komputer będzie działał dalej, jakby nic się nie stało." />
			</Verdict>
		{/if}
		<div class="grid">
			<article class="card">
				<div class="hd"><h2><Icon name="power" size={18} />{tr('Zasilanie')}</h2></div>
				<p>{tr('Wyłączenie i restart zaczynają się po minucie, więc zdążysz je odwołać. Uśpienie działa od razu.')}</p>
				{#if here}<p class="small mute">{tr('Tego komputera nie włączysz ani nie obudzisz z panelu, bo panel działa właśnie na nim.')}</p>{/if}
				<div class="row">
					<Confirm danger action="?/power" icon="restart" label="Uruchom ponownie" fields={{ what: 'restart' }} text={`Wszystkie programy się zamkną, a niezapisana praca przepadnie.${here ? `${note} Po restarcie panel wróci, jeśli włącza się razem z Windows.` : ''}`} />
					<Confirm action="?/power" icon="moon" label="Uśpij" fields={{ what: 'sleep' }} text={`Programy zostaną otwarte, a komputer przestanie pracować do czasu obudzenia.${note} Obudzisz go klawiaturą${here ? '' : ', z panelu'} albo przyciskiem.`} />
					<Confirm danger action="?/power" icon="power" label="Wyłącz" fields={{ what: 'off' }} text={`Wszystkie programy się zamkną, a niezapisana praca przepadnie.${note} Komputer włączysz przyciskiem${here ? '' : ' albo z panelu, jeśli obsługuje budzenie przez sieć'}.`} />
				</div>
			</article>
			{#if here}
			<article class="card">
				{@render head('trash', 'Sprzątanie', 'sprzatanie', 'Sprawdź, ile można zwolnić')}
				{#if clean}
					<ul class="lines">
						<li><span><b>{tr('Stare pliki tymczasowe')}</b><small>{tr(`${clean.temp.count} ${plural(clean.temp.count, 'plik', 'pliki', 'plików')} starszych niż 2 dni`)}</small></span><b class="num">{bytes(clean.temp.bytes)}</b>
							<Confirm small danger action="?/clean" icon="trash" label="Usuń" fields={{ what: 'temp' }} disabled={!clean.temp.count} onDone={() => get('sprzatanie')} text="Usuną się stare pliki, które programy zostawiły w folderze tymczasowym. Twoich dokumentów, zdjęć ani pobranych plików to nie dotyczy. Plików używanych teraz Windows nie pozwoli usunąć." /></li>
						<li><span><b>{tr('Kosz')}</b><small>{tr(`${clean.bin.count} ${plural(clean.bin.count, 'rzecz', 'rzeczy', 'rzeczy')}`)}</small></span><b class="num">{bytes(clean.bin.bytes)}</b>
							<Confirm small danger action="?/clean" icon="trash" label="Opróżnij" fields={{ what: 'bin' }} disabled={!clean.bin.count} onDone={() => get('sprzatanie')} text="Wszystko z Kosza zniknie na zawsze. Tego nie da się cofnąć." /></li>
					</ul>
				{:else}<p>{tr('Panel policzy pliki, które programy zostawiły po sobie, i to, co leży w Koszu. Niczego nie usunie bez pytania.')}</p>{/if}
			</article>
			<article class="card">
				{@render head('refresh', 'Aktualizacje', 'aktualizacje', 'Sprawdź aktualizacje')}
				{#if upd}
					<h3>{tr('Windows')}</h3>
					{#if upd.windows == null}<p class="small mute">{tr('Windows nie odpowiedział na pytanie o aktualizacje.')}</p>
					{:else if !upd.windows.length}<p class="okc">{tr('Windows jest aktualny.')}</p>
					{:else}<ul class="lines">{#each upd.windows as u}<li><span><b>{u.title}</b>{#if !u.important}<small>{tr('opcjonalna')}</small>{/if}</span></li>{/each}</ul><p class="small mute">{tr('Zainstalujesz je w Windows: Ustawienia → Windows Update.')}</p>{/if}
					<h3>{tr('Programy')}</h3>
					{#if upd.apps == null}<p class="small mute">{tr('Na tym komputerze nie ma programu winget, więc panel nie sprawdzi innych programów.')}</p>
					{:else if !upd.apps.length}<p class="okc">{tr('Programy są aktualne.')}</p>
					{:else}<ul class="lines">{#each upd.apps as u}<li><span><b>{u.name}</b><small class="mono">{u.id}</small></span><span class="num small">{u.have} → {u.next}</span></li>{/each}</ul><p class="small mute">{tr('Zaktualizujesz je w terminalu: zakładka Terminal → Naprawa → „Zaktualizuj jeden program”.')}</p>{/if}
				{:else}<p>{tr('Panel zapyta Windows i spis programów (winget). Trwa to do paru minut. Niczego nie zainstaluje.')}</p>{/if}
			</article>
			{/if}
			<article class="card">
				{@render head('log', 'Błędy z ostatnich 7 dni', 'bledy', 'Pokaż błędy')}
				{#if got.bledy?.r}
					{#if errs.length}<ul class="lines errs">{#each errs as e}<li><span><b>{e.source}</b>{#if e.critical}{' '}<em class="badc">{tr('poważny')}</em>{/if}<small>{e.text}</small></span><span class="small mute rt" title={when(new Date(e.last).toISOString())}>{tr(ago(e.last))}<br />{#if e.count > 1}{tr(`${e.count} razy`)}{/if}</span></li>{/each}</ul>
						<p class="small mute">{tr('Pojedyncze błędy są normalne. Zajmij się tymi, które wracają albo pasują do problemu, który widzisz.')}</p>
					{:else}<p class="okc">{tr('Windows nie zapisał żadnych błędów.')}</p>{/if}
				{:else}<p>{tr('Lista błędów zapisanych przez Windows. Przydaje się, gdy komputer sam się wyłącza albo program się zawiesza.')}</p>{/if}
			</article>
		</div>
		{#if here}
		<article class="card shot">
			{@render head('image', 'Zrzut ekranu', 'ekran', 'Zrób zrzut')}
			{#if shot}<img src={`data:image/jpeg;base64,${shot.jpeg}`} alt={tr('Ekran komputera')} />
				<p class="small mute">{tr(ago(got.ekran.at))} · <a href={`data:image/jpeg;base64,${shot.jpeg}`} download="ekran.jpg">{tr('Zapisz obrazek')}</a></p>
			{:else}<p>{tr('Zobaczysz to, co jest teraz na ekranie. Panel nigdzie nie zapisuje obrazka. Zadziała, gdy ktoś jest zalogowany w Windows i ekran nie jest zablokowany.')}</p>{/if}
		</article>
		{/if}
	{/if}
</section>

<style>
	.badc { color: var(--bad-ink); }
	.grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-top: 14px; }
	.card { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
	.hd { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; justify-content: space-between; min-height: 40px; }
	h2 { display: flex; gap: 8px; align-items: center; margin: 0; }
	h2 :global(.ico) { color: var(--gold-ink); }
	h3 { margin: 6px 0 0; font-size: var(--t-sm); }
	p { margin: 0; }
	.row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: auto; padding-top: 6px; }
	.lines { list-style: none; margin: 0; padding: 0; }
	.lines li { display: flex; gap: 14px; align-items: center; padding: 10px 0; border-top: 1px solid var(--line); }
	.lines li > span:first-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
	.lines b { font-weight: 600; }
	.lines small { display: block; color: var(--ink-3); }
	.errs { max-height: 360px; overflow: auto; }
	.errs li { align-items: flex-start; }
	.rt { text-align: right; white-space: nowrap; }
	.shot { margin-top: 14px; }
	.shot img { display: block; width: 100%; height: auto; border: 1px solid var(--line); border-radius: var(--radius-sm); }
	@media (max-width: 1000px) { .grid { grid-template-columns: minmax(0, 1fr); } }
</style>
