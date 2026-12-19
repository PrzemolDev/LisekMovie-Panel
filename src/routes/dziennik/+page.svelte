<script>
	import Help from '#lib/components/Help.svelte';
	import Status from '#lib/components/Status.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { plural } from '#lib/format.js';

	/** @type {{ data: any }} */
	let { data } = $props();
	const qs = $derived(new URLSearchParams(Object.entries(data.q).filter(([, v]) => v)).toString());
	/** Rows grouped by day, newest first. */
	const days = $derived.by(() => {
		/** @type {{ day: string, rows: any[] }[]} */
		const out = [];
		for (const r of data.rows) {
			const d = new Date(r.at).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
			if (out.at(-1)?.day !== d) out.push({ day: d, rows: [] });
			out.at(-1)?.rows.push(r);
		}
		return out;
	});
	const hm = (/** @type {number} */ t) => new Date(t).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
	const ok = (/** @type {string|null} */ r) => /^(ok|success)/i.test(r ?? '');
	const bad = (/** @type {string|null} */ r) => /odmow|odrzuc|błąd|fail|error|denied|przerwan/i.test(r ?? '');
	const anyFilter = $derived(Object.values(data.q).some(Boolean));
</script>

<svelte:head><title>Dziennik zdarzeń · LisekMovie Panel</title></svelte:head>

<section class="section">
	<header><h1>Dziennik zdarzeń</h1><Help text="Wszystko, co ktoś zrobił w panelu: logowania, akcje na maszynie, pliki, terminal, zmiany ustawień i osób. Wpisów nie da się zmienić ani usunąć z panelu." /></header>
	<form class="card filters" method="GET">
		<label>Szukaj<input name="q" value={data.q.q} placeholder="np. kosz, restart, film.mkv" /></label>
		<label>Kto<select name="kto"><option value="">wszyscy</option>{#each data.users as u}<option value={u} selected={data.q.kto === u}>{u}</option>{/each}</select></label>
		<label>Rodzaj<select name="rodzaj"><option value="">wszystko</option>{#each data.kinds as k}<option value={k.key} selected={data.q.rodzaj === k.key}>{k.label}</option>{/each}</select></label>
		<label>Wynik<select name="wynik"><option value="">każdy</option><option value="ok" selected={data.q.wynik === 'ok'}>udane</option><option value="bad" selected={data.q.wynik === 'bad'}>nieudane i odmowy</option></select></label>
		<label>Od<input type="date" name="od" value={data.q.od} /></label>
		<label>Do<input type="date" name="do" value={data.q.do} /></label>
		<div class="btns">
			<button class="primary"><Icon name="filter" size={16} />Pokaż</button>
			{#if anyFilter}<a class="btn ghost" href="/dziennik">Wyczyść</a>{/if}
			<a class="btn ghost" href={`/dziennik/csv${qs ? '?' + qs : ''}`} download><Icon name="download" size={16} />Pobierz CSV</a>
		</div>
	</form>
	<p class="small mute">{data.total} {plural(data.total, 'wpis', 'wpisy', 'wpisów')}{anyFilter ? ' pasuje do filtrów' : ' w dzienniku'}. CSV otworzysz w Excelu albo Arkuszach Google.</p>

	{#each days as d}
		<h2 class="day">{d.day}</h2>
		<div class="card flat tbl">
			<table class="stack">
				<thead><tr><th>Godzina</th><th>Kto</th><th>Co</th><th>Czego dotyczy</th><th>Wynik</th></tr></thead>
				<tbody>
					{#each d.rows as a}
						<tr><td data-l="Godzina" class="mono">{hm(a.at)}</td><td data-l="Kto">{a.user}</td><td data-l="Co">{a.action}</td><td data-l="Czego dotyczy" class="tgt">{a.target}</td><td data-l="Wynik">{#if ok(a.result)}<Status s="ok" text={a.result} />{:else if bad(a.result)}<Status s="bad" text={a.result} />{:else}{a.result ?? ''}{/if}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="mute">Nic nie pasuje do filtrów.</p>
	{/each}
	{#if data.more}<p><a class="btn ghost" href={`/dziennik?${qs ? qs + '&' : ''}przed=${data.more}`} data-sveltekit-noscroll><Icon name="down" size={16} />Starsze wpisy</a></p>{/if}
</section>

<style>
	.filters { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; align-items: end; }
	.filters label { display: grid; gap: 6px; font-size: var(--t-sm); font-weight: 600; }
	.btns { display: flex; gap: 8px; flex-wrap: wrap; grid-column: 1 / -1; }
	.day { font-size: var(--t-md, 1rem); margin: 22px 0 8px; }
	.day::first-letter { text-transform: uppercase; }
	.tgt { word-break: break-word; max-width: 420px; }
</style>
