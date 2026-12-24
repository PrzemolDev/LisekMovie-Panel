<script>
	import { useTr, dateLocale } from '#lib/i18n.js';
	import Help from '#lib/components/Help.svelte';
	import Status from '#lib/components/Status.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Facts from '#lib/components/look/Facts.svelte';
	import Head from '#lib/components/look/Head.svelte';
	import Back from '#lib/components/settings/Back.svelte';
	import { plural } from '#lib/format.js';

	/** @type {{ data: any }} */
	let { data } = $props();
	const qs = $derived(new URLSearchParams(Object.entries(data.q).filter(([, v]) => v)).toString());
	/** Rows grouped by day, newest first. */
	const days = $derived.by(() => {
		/** @type {{ day: string, rows: any[] }[]} */
		const out = [];
		for (const r of data.rows) {
			const d = new Date(r.at).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
			if (out.at(-1)?.day !== d) out.push({ day: d, rows: [] });
			out.at(-1)?.rows.push(r);
		}
		return out;
	});
	const hm = (/** @type {number} */ t) => new Date(t).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
	const ok = (/** @type {string|null} */ r) => /^(ok|success)/i.test(r ?? '');
	const bad = (/** @type {string|null} */ r) => /odmow|odrzuc|błąd|fail|error|denied|przerwan/i.test(r ?? '');
	const anyFilter = $derived(Object.values(data.q).some(Boolean));
	const tr = useTr();
</script>

<svelte:head><title>{tr("Dziennik zdarzeń · LisekMovie Panel")}</title></svelte:head>

{#snippet log()}
	<form class="card filters" method="GET">
		<label>{tr("Szukaj")}<input name="q" value={data.q.q} placeholder={tr("np. kosz, restart, film.mkv")} /></label>
		<label>{tr("Kto")}<select name="kto"><option value="">{tr("wszyscy")}</option>{#each data.users as u}<option value={u} selected={data.q.kto === u}>{tr(u)}</option>{/each}</select></label>
		<label>{tr("Rodzaj")}<select name="rodzaj"><option value="">{tr("wszystko")}</option>{#each data.kinds as k}<option value={k.key} selected={data.q.rodzaj === k.key}>{tr(k.label)}</option>{/each}</select></label>
		<label>{tr("Wynik")}<select name="wynik"><option value="">{tr("każdy")}</option><option value="ok" selected={data.q.wynik === 'ok'}>{tr("udane")}</option><option value="bad" selected={data.q.wynik === 'bad'}>{tr("nieudane i odmowy")}</option></select></label>
		<label>{tr("Od")}<input type="date" name="od" value={data.q.od} /></label>
		<label>{tr("Do")}<input type="date" name="do" value={data.q.do} /></label>
		<div class="btns">
			<button class="primary"><Icon name="filter" size={16} />{tr("Pokaż")}</button>
			{#if anyFilter}<a class="btn ghost" href="/dziennik">{tr("Wyczyść")}</a>{/if}
			<a class="btn ghost" href={`/dziennik/csv${qs ? '?' + qs : ''}`} download><Icon name="download" size={16} />{tr("Pobierz CSV")}</a>
		</div>
	</form>
	<p class="small mute">{tr(data.total)} {tr(plural(data.total, 'wpis', 'wpisy', 'wpisów'))}{tr(anyFilter ? ' pasuje do filtrów' : ' w dzienniku')}{tr(". CSV otworzysz w Excelu albo Arkuszach Google.")}</p>

	{#each days as d}
		<h2 class="day">{tr(d.day)}</h2>
		<div class="card flat tbl">
			<table class="stack">
				<thead><tr><th>{tr("Godzina")}</th><th>{tr("Kto")}</th><th>{tr("Co")}</th><th>{tr("Czego dotyczy")}</th><th>{tr("Wynik")}</th></tr></thead>
				<tbody>
					{#each d.rows as a}
						<tr><td data-l="Godzina" class="mono">{tr(hm(a.at))}</td><td data-l="Kto">{tr(a.user)}</td><td data-l="Co">{tr(a.action)}</td><td data-l="Czego dotyczy" class="tgt">{tr(a.target)}</td><td data-l="Wynik">{#if ok(a.result)}<Status s="ok" text={a.result} />{:else if bad(a.result)}<Status s="bad" text={a.result} />{:else}{tr(a.result ?? '')}{/if}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="mute">{tr("Nic nie pasuje do filtrów.")}</p>
	{/each}
	{#if data.more}<p><a class="btn ghost" href={`/dziennik?${qs ? qs + '&' : ''}przed=${data.more}`} data-sveltekit-noscroll><Icon name="down" size={16} />{tr("Starsze wpisy")}</a></p>{/if}
{/snippet}

{#if data.look === 'classic'}
	<section class="section">
		<header><h1>{tr("Dziennik zdarzeń")}</h1><Help text="Wszystko, co ktoś zrobił w panelu: logowania, akcje na maszynie, pliki, terminal, zmiany ustawień i osób. Wpisów nie da się zmienić ani usunąć z panelu. Po roku panel sam je kasuje." /></header>
		{@render log()}
	</section>
{:else}
	<div class="lk">
		<Head title="Dziennik zdarzeń" text="Kto, co i kiedy zrobił w panelu." help="Wszystko, co ktoś zrobił w panelu: logowania, akcje na maszynie, pliki, terminal, zmiany ustawień i osób. Wpisów nie da się zmienić ani usunąć z panelu. Po roku panel sam je kasuje." />
		<Back />
		<Facts items={[
			['user', 'Logowania w 7 dni', data.week.logins],
			['wrench', 'Akcje w 7 dni', data.week.actions],
			['shield', 'Nieudane i odmowy w 7 dni', data.week.refused, data.week.refused ? 'warn' : 'ok']
		]} />
		<div class="log">{@render log()}</div>
	</div>
{/if}

<style>
	.filters { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; align-items: end; }
	.filters label { display: grid; gap: 6px; font-size: var(--t-sm); font-weight: 600; }
	.btns { display: flex; gap: 8px; flex-wrap: wrap; grid-column: 1 / -1; }
	.day { font-size: var(--t-md, 1rem); margin: 22px 0 8px; }
	.day::first-letter { text-transform: uppercase; }
	.tgt { word-break: break-word; max-width: 420px; }
</style>
