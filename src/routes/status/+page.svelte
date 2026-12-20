<script>
	import { useTr, dateLocale } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	// Look again every minute: the page may stay open on a phone or a TV.
	$effect(() => {
		const t = setInterval(() => invalidateAll(), 60e3);
		return () => clearInterval(t);
	});
	const u = $derived(data.uptime);
	const fmtPct = (/** @type {number|null} */ p) => (p == null ? '—' : `${p.toLocaleString(dateLocale(), { maximumFractionDigits: 2 })}%`);
	const date = (/** @type {number} */ t) => new Date(t).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long' });
	const dateTime = (/** @type {number|string} */ t) => new Date(t).toLocaleString(dateLocale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
	/** @param {{ up: number, total: number }} d */
	const level = (d) => (!d.total ? 'none' : d.up / d.total >= 0.999 ? 'ok' : d.up / d.total >= 0.95 ? 'warn' : 'bad');
	/** @param {{ day: number, up: number, total: number }} d */
	const tip = (d) => (!d.total ? `${date(d.day)}: brak danych` : `${date(d.day)}: działał ${fmtPct(Math.floor((d.up / d.total) * 10000) / 100)} czasu${d.up < d.total ? `, przerwa ok. ${d.total - d.up} min` : ''}`);
	/** @type {{ day: number, up: number, total: number }|null} */
	let hover = $state(null);
	const head = $derived(data.up === true ? { cls: 'ok', icon: 'ok', text: 'Serwer działa' } : data.up === false ? { cls: 'bad', icon: 'bad', text: 'Serwer nie działa' } : { cls: 'none', icon: 'clock', text: 'Sprawdzam…' });
	const tr = useTr();
</script>

<svelte:head>
	<title>{tr(data.up === false ? '🔴' : data.up ? '🟢' : '⚪')} {tr(data.title)}{tr(": status")}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<main class="status">
	<header class="brand"><img src="/logo.svg" alt="" width="40" height="40" /><span>{tr(data.title)}</span></header>

	{#if !data.on}
		<p class="small notice">{tr("Tę stronę widzisz tylko Ty (jesteś zalogowany). Dla innych włącza ją")} <code>{tr("PANEL_PUBLIC_STATUS=1")}</code> {tr("w pliku")} <code>{tr(".env")}</code>.</p>
	{/if}

	<section class="now {head.cls}" aria-live="polite">
		<span class="dot" aria-hidden="true"><Icon name={head.icon} size={30} /></span>
		<div>
			<h1>{tr(head.text)}</h1>
			<p class="small">
				{#if data.since && data.up != null}{tr(data.up ? 'Bez przerw od' : 'Nie działa od około')} {tr(dateTime(data.since))}.{/if}
				{#if data.checkedAt}{tr("Sprawdzone")} {tr(dateTime(data.checkedAt))}.{/if}
			</p>
		</div>
	</section>

	{#if data.note}
		<p class="note"><Icon name="info" size={18} /> {tr(data.note)}</p>
	{/if}

	<section class="card">
		<h2>{tr("Jak często działał")}</h2>
		<dl class="pcts">
			<div><dt>{tr("24 godziny")}</dt><dd>{tr(fmtPct(u.day))}</dd></div>
			<div><dt>{tr("7 dni")}</dt><dd>{tr(fmtPct(u.week))}</dd></div>
			<div><dt>{tr("30 dni")}</dt><dd>{tr(fmtPct(u.month))}</dd></div>
			<div><dt>{tr("90 dni")}</dt><dd>{tr(fmtPct(u.quarter))}</dd></div>
		</dl>
		<div class="bars" role="img" aria-label={tr("Ostatnie 90 dni, jeden pasek na dzień")}>
			{#each u.days as d}
				<!-- svelte-ignore a11y_no_static_element_interactions (hover only repeats the title; the table-like text is in the tooltip and the percentages) -->
				<span class="bar {level(d)}" title={tr(tip(d))} onpointerenter={() => (hover = d)} onpointerleave={() => (hover = null)}></span>
			{/each}
		</div>
		<div class="axis small"><span><span class="l">{tr("90 dni temu")}</span><span class="s">{tr("45 dni temu")}</span></span><span class="tip">{tr(hover ? tip(hover) : '')}</span><span>{tr("dziś")}</span></div>
		<ul class="legend small">
			<li><span class="sw ok"></span>{tr("działał cały dzień")}</li>
			<li><span class="sw warn"></span>{tr("krótkie przerwy")}</li>
			<li><span class="sw bad"></span>{tr("dłuższa awaria")}</li>
			<li><span class="sw none"></span>{tr("brak danych")}</li>
		</ul>
	</section>

	{#if data.admin}
		<section class="card">
			<h2>{tr("Komunikat na tej stronie")}</h2>
			<form method="POST" action="?/note" use:enhance class="nf">
				<input name="note" value={data.note} maxlength="300" placeholder={tr("np. W sobotę o 22:00 aktualizacja, serwer wróci po ok. 15 min.")} />
				<button class="primary">{tr("Zapisz")}</button>
			</form>
			<p class="small mute">{tr("Widzą go wszyscy, którzy otworzą tę stronę. Puste pole usuwa komunikat.")} {#if form?.saved}<b class="okc">{tr("Zapisano.")}</b>{/if}</p>
			<p class="small mute">{tr("Dla widżetów i botów:")} <a href="/status/json">{tr("/status/json")}</a>.</p>
		</section>
	{/if}

	<footer class="small mute">{tr("Strona odświeża się sama co minutę.")}</footer>
</main>

<style>
	.status { max-width: 760px; margin: 0 auto; padding: 32px 20px 48px; display: grid; gap: 18px; }
	.brand { display: flex; align-items: center; gap: 12px; font-weight: 800; font-size: 1.25rem; }
	.now { display: flex; gap: 18px; align-items: center; padding: 22px; border-radius: var(--radius-lg); border: 1px solid var(--line); background: var(--surface); }
	.now h1 { margin: 0 0 4px; font-size: 1.7rem; }
	.now p { margin: 0; color: var(--ink-2); }
	.dot { width: 58px; height: 58px; border-radius: 50%; display: grid; place-items: center; flex: none; }
	.now.ok .dot { background: var(--ok-soft); color: var(--ok-ink); }
	.now.bad .dot { background: var(--bad-soft); color: var(--bad-ink); }
	.now.none .dot { background: var(--surface-2); color: var(--ink-3); }
	.now.bad { border-color: var(--bad); }
	.note { display: flex; gap: 10px; align-items: flex-start; margin: 0; padding: 14px 16px; border-radius: var(--radius); background: var(--warn-soft); color: var(--warn-ink); }
	h2 { margin: 0 0 12px; font-size: 1.05rem; }
	.pcts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 0 0 16px; }
	.pcts div { background: var(--surface-2); border-radius: var(--radius-sm); padding: 10px 12px; }
	.pcts dt { font-size: var(--t-xs); color: var(--ink-3); }
	.pcts dd { margin: 2px 0 0; font-size: 1.3rem; font-weight: 700; font-variant-numeric: tabular-nums; }
	.bars { display: grid; grid-template-columns: repeat(90, minmax(0, 1fr)); gap: 2px; height: 38px; }
	.bar { display: block; height: 100%; min-height: 26px; border-radius: 3px; background: var(--surface-3); cursor: default; }
	.bar.ok, .sw.ok { background: var(--ok); }
	.bar.warn, .sw.warn { background: var(--warn); }
	.bar.bad, .sw.bad { background: var(--bad); }
	.bar.none, .sw.none { background: var(--surface-3); }
	.bar:hover { outline: 2px solid var(--ink); outline-offset: 1px; }
	.axis { display: flex; justify-content: space-between; gap: 10px; margin-top: 6px; color: var(--ink-3); }
	.axis .tip { color: var(--ink); text-align: center; }
	.legend { list-style: none; display: flex; flex-wrap: wrap; gap: 6px 16px; padding: 0; margin: 12px 0 0; color: var(--ink-2); }
	.legend li { display: flex; align-items: center; gap: 6px; }
	.sw { width: 12px; height: 12px; border-radius: 3px; display: inline-block; }
	.nf { display: flex; gap: 8px; }
	.nf input { flex: 1; }
	footer { text-align: center; }
	.axis .s { display: none; }
	@media (max-width: 600px) { .axis .s { display: inline; } }
	@media (max-width: 600px) {
		.pcts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
		.bars { grid-template-columns: repeat(45, minmax(0, 1fr)); height: 30px; }
		.bars .bar:nth-child(-n + 45) { display: none; }
		.axis .l { display: none; }
	}
</style>
