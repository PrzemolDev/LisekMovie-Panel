<script>
	import MachineFacts from '#lib/components/MachineFacts.svelte';

	import { useTr, dateLocale } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Repair from '#lib/components/Repair.svelte';
	import Incidents from '#lib/components/Incidents.svelte';
	import AiReport from './AiReport.svelte';
	import Moments from './Moments.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { later } from '#lib/later.svelte.js';
	import { roleBlock } from '#lib/roles.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const R = later(() => data.result);
	/** @type {any} */
	const res = $derived(form?.result ?? R.value);
	let problemsOnly = $state(false);
	let busy = $state(false);
	const list = $derived(/** @type {any[]} */ (res?.list ?? []));
	const bad = $derived(list.filter((c) => c.level === 'bad').length);
	const warn = $derived(list.filter((c) => c.level === 'warn').length);
	const summary = $derived(
		!list.length || res?.error
			? { level: 'bad', title: 'Nie udało się sprawdzić maszyny', text: res?.error || 'Brak danych' }
			: bad
				? { level: 'bad', title: `Do naprawy: ${bad}${warn ? `, do sprawdzenia: ${warn}` : ''}`, text: 'Najważniejsze są na górze listy. Przy każdym jest, co zrobić.' }
				: warn
					? { level: 'warn', title: `Działa, ale do sprawdzenia: ${warn}`, text: 'Nic nie jest zepsute, ale coś warto poprawić.' }
					: { level: 'ok', title: 'Wszystko w porządku', text: `Sprawdzono ${list.length} rzeczy: serwer, bazę, dysk, usługi, sieć i przygotowanie filmów.` }
	);
	const reportWhy = $derived(roleBlock(page.data.user?.role, 'operator'));
	const at = $derived(res?.at ? new Date(res.at).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
	const tr = useTr();
</script>

<svelte:head><title>{tr("Diagnostyka · Maszyna · LisekMovie Panel")}</title></svelte:head>

{#if !data.configured}
	<p class="mute section">{tr("Maszyna nie jest podłączona. Zobacz zakładkę Przegląd.")}</p>
{:else}
	<section class="section">
		<header><h1>{tr("Diagnostyka")}</h1><Help text="Jedno kliknięcie sprawdza wszystko, co zwykle się psuje: czy serwer odpowiada, baza działa, jest miejsce na dysku, usługi działają, jest internet, karta graficzna i certyfikat HTTPS. Gdy panel umie coś naprawić, przy problemie jest przycisk. Najpierw pokaże, co zrobi, i zapyta o zgodę." /></header>
	{#if data.configured}
		<MachineFacts items={[
			['bad','Do naprawy',list.length ? bad : null],['warn','Do sprawdzenia',list.length ? warn : null],
			['ok','Zaliczone',list.length ? list.filter(c=>c.level==='ok').length : null]
		]}/>
	{/if}
		<div class="acts">
			<form method="POST" action="?/check" use:enhance={() => { busy = true; return async ({ update }) => { busy = false; await update({ reset: false, invalidateAll: false }); }; }}>
				<button class="primary" disabled={busy || !R.ready}>{#if busy || !R.ready}<Icon name="spinner" size={16} class="spin" />{:else}<Icon name="check" size={16} />{/if}{tr("Sprawdź wszystko")}</button>
			</form>
			<span class="cf">
				{#if reportWhy}
					<button disabled aria-describedby="rw"><Icon name="download" size={16} />{tr("Pobierz raport diagnostyczny")}</button>
					<span class="why" id="rw"><Icon name="lock" size={13} />{tr(reportWhy)}</span>
				{:else}
					<a class="btn" href="/maszyna/diagnostyka/raport" download><Icon name="download" size={16} />{tr("Pobierz raport diagnostyczny")}</a>
				{/if}
			</span>
			<Help text="Plik tekstowy ze stanem maszyny i ostatnimi logami (serwer, aktualizacja, usługi, sieć, kontenery). Hasła, tokeny i klucze są z niego usunięte, więc można go wysłać koledze albo wkleić Claude’owi." />
		</div>

		{#if !R.ready && !form?.result}
			<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Sprawdzam maszynę (do 15 sekund)…")}</p>
		{:else}
			{#if form?.repair}
				<div class="done" role="status"><Verdict v={form.repair} /></div>
			{/if}
			{#if res?.watch}<div class="done"><p class="q">{tr('Czy można teraz oglądać?')}</p><Verdict hero v={res.watch} /></div>{/if}
			<Verdict v={summary} />
			{#if at}<p class="small mute">{tr("Sprawdzono o")} {tr(at)}.</p>{/if}
			 {#if list.length}
				<label><input type="checkbox" bind:checked={problemsOnly}/> {tr('Tylko problemy')}</label>
				{#if problemsOnly && !bad && !warn}<p>{tr('Brak wyników')}</p>{/if}
			{/if}
			<ul class="list">
				{#each list.filter(c => !problemsOnly || c.level === 'bad' || c.level === 'warn') as c (c.id)}
					<li class="row lvl-{c.level}">
						<span class="ic"><Icon name={c.level === 'info' ? 'info' : c.level} size={18} /></span>
						<div class="what">
							<span class="area small">{tr(c.area)}</span>
							<strong>{tr(c.title)}</strong>
							{#if c.text}<p class="small">{tr(c.text)}</p>{/if}
							{#if c.next}<p class="small next">{tr(c.next)}{#if c.href}{tr(' ')}<a href={c.href}>{tr("Przejdź")}</a>{/if}</p>{/if}
						</div>
						{#if c.fix && data.fixes[c.fix]}<Repair fix={c.fix} info={data.fixes[c.fix]} primary={c.level === 'bad'} disabled={busy} />{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
	<AiReport why={reportWhy} />
	<Moments list={data.moments} />
	<Incidents d={data.incidents} />
{/if}

<style>
	.acts { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-start; margin: 14px 0; }
	.cf { display: inline-flex; flex-direction: column; gap: 4px; }
	.why { display: inline-flex; gap: 6px; align-items: center; font-size: var(--t-xs, 12px); color: var(--ink-3); max-width: 300px; }
	.loading { display: flex; gap: 8px; align-items: center; margin: 14px 0; }
	.list { list-style: none; padding: 0; margin: 14px 0 0; display: grid; gap: 8px; }
	.done { margin-bottom: 12px; }
	.q { margin: 0 0 6px; font-weight: 600; }
	.row { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; padding: 12px 14px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
	.what { flex: 1 1 260px; min-width: 0; }
	.row strong { display: block; }
	.row p { margin: 4px 0 0; }
	.ic { flex: none; width: 32px; height: 32px; border-radius: 8px; display: grid; place-items: center; background: var(--cs); color: var(--ci); }
	.area { display: block; color: var(--ink-3); text-transform: uppercase; letter-spacing: 0.04em; font-size: 11px; }
	.next { color: var(--ink-2); }
	.lvl-ok { --cs: var(--ok-soft); --ci: var(--ok-ink); }
	.lvl-warn { --cs: var(--warn-soft); --ci: var(--warn-ink); border-color: color-mix(in srgb, var(--warn) 35%, var(--line)); }
	.lvl-bad { --cs: var(--bad-soft); --ci: var(--bad-ink); border-color: color-mix(in srgb, var(--bad) 45%, var(--line)); }
	.lvl-info { --cs: var(--info-soft); --ci: var(--info-ink); }
</style>
