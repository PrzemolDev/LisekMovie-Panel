<script>
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { useTr } from '#lib/i18n.js';
	import Icon from '#lib/components/Icon.svelte';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import Spark from '#lib/components/Spark.svelte';
	import MachineTiles from '#lib/components/MachineTiles.svelte';
	import DeviceCharts from '#lib/components/DeviceCharts.svelte';
	import { ago, bytes, plural, uptime } from '#lib/format.js';

	/** @type {{ data: any }} */
	let { data } = $props();
	const tr = useTr();
	const pc = $derived(data.pc);
	const s = $derived(data.status);
	const r = $derived(data.report);
	const adv = $derived(data.mode === 'advanced');
	const last = $derived(data.history.at(-1));
	let checking = $state(false);

	/** @type {any} */
	let lv = $state(null);
	let lvErr = $state(/** @type {string|null} */ (null));
	/** @type {any[]} */
	let minute = $state([]);
	let now = $state(Date.now());
	const fresh = $derived(lv && now - lv.at < 15000 ? lv : null);
	onMount(() => {
		if (pc.off) return;
		const es = new EventSource('/api/pc-live?id=' + encodeURIComponent(pc.id));
		es.addEventListener('sample', (e) => {
			lv = { ...JSON.parse(e.data), at: Date.now() };
			lvErr = null;
			minute = [...minute, lv].filter((x) => x.at > lv.at - 120000);
		});
		es.addEventListener('fail', (e) => (lvErr = JSON.parse(e.data)));
		const t = setInterval(() => (now = Date.now()), 1000);
		return () => {
			es.close();
			clearInterval(t);
		};
	});
	const rate = (/** @type {number|null|undefined} */ v) => (v == null ? '—' : v < 512 ? '0 KB/s' : `${bytes(v)}/s`);
	const mhz = (/** @type {number|null|undefined} */ v) => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1).replace('.', ',')} GHz` : `${v} MHz`);
	const memPct = (/** @type {any} */ m) => (m?.total ? Math.round((1 - m.available / m.total) * 100) : null);
	const fullest = $derived([...r.disks].sort((a, b) => b.pct - a.pct)[0]);
	const metrics = $derived([
		{ key: 'cpu', icon: 'cpu', label: 'Procesor', unit: '%', value: fresh?.cpu ?? s?.cpu, color: 'gold', limit: data.limits.cpu, live: (/** @type {any} */ x) => x.cpu },
		{ key: 'mem', icon: 'ram', label: 'Pamięć RAM', unit: '%', value: memPct(fresh?.mem) ?? r.mem, color: 'run', limit: data.limits.mem, live: (/** @type {any} */ x) => memPct(x.mem) },
		{ key: 'gpu', icon: 'zap', label: 'Grafika', unit: '%', value: fresh?.gpu ?? s?.gpus?.[0]?.busy, color: 'ok', limit: undefined, live: (/** @type {any} */ x) => x.gpu },
		{ key: 'disk', icon: 'disk', label: fullest ? `Dysk ${fullest.mount}` : 'Dysk', unit: '%', value: fullest?.pct, color: 'gold', limit: data.limits.disk, live: null },
		{ key: 'rx', icon: 'down', label: 'Pobieranie', unit: '', value: fresh?.rx ?? last?.rx, color: 'run', limit: undefined, live: (/** @type {any} */ x) => x.rx },
		{ key: 'tx', icon: 'up', label: 'Wysyłanie', unit: '', value: fresh?.tx ?? last?.tx, color: 'ok', limit: undefined, live: (/** @type {any} */ x) => x.tx }
	]);
	let metric = $state(0);
	const chosen = $derived(metrics[metric]);
	/** Just connected: no history yet, so the big chart shows the live numbers. */
	const early = $derived(data.range === '24h' && data.history.length < 3 && !!chosen.live);
	const top = $derived(fresh?.top ?? s?.top);
	let by = $state(/** @type {'cpu'|'mem'} */ ('cpu'));
	const battery = $derived(s?.power?.batteries?.[0]);
</script>

<svelte:head><title>{pc.name} · LisekMovie Panel</title></svelte:head>

<section class="section first">
	<header class="ph">
		<div>
			<h1>{pc.name}</h1>
			<p class="lede">{tr(pc.here ? 'Ten komputer: tu działa panel.' : 'Twój komputer.')}{#if s}{tr(' ')}{s.os} · {tr("włączony od")} {uptime(s.uptime)}{#if battery}{tr(' ')}· {tr(s.power.ac === false ? 'na baterii' : 'na zasilaczu')} {battery.percent}%{/if}<Help text="Windows po zwykłym „Zamknij” nie zaczyna liczyć od nowa, tylko po „Uruchom ponownie”. Dlatego czas może być dłuższy, niż się wydaje." />{/if}</p>
		</div>
		<div class="row small">
			<span class="mute"><Icon name="clock" size={14} />{#if pc.checkedAt}{tr("sprawdzono")} {tr(ago(pc.checkedAt))}{:else}{tr("jeszcze nie sprawdzono")}{/if}</span>
			{#if !pc.off}<form method="POST" action="?/check" use:enhance={() => { checking = true; return async ({ update }) => { await update(); checking = false; }; }}><button disabled={checking}><Icon name={checking ? 'spinner' : 'refresh'} size={16} class={checking ? 'spin' : ''} />{tr(checking ? 'Sprawdzam…' : 'Sprawdź teraz')}</button></form>{/if}
		</div>
	</header>
	<Verdict hero v={r.items[0]}>{#if pc.off}<a class="btn primary" href="/komputer">{tr("Połącz")}<Icon name="chevron" size={16} /></a>{/if}</Verdict>
	{#if r.items.length > 1}<div class="alerts">{#each r.items.slice(1) as it}<Verdict compact v={it} />{/each}</div>{/if}
	{#if s && !pc.ok}<p class="stale small"><Icon name="clock" size={14} />{tr("Liczby niżej to ostatni znany stan:")} {tr(ago(pc.okAt))}.</p>{/if}
</section>

{#if s}
	<section class="section">
		<header><h2>{tr("Teraz")}</h2>
			{#if fresh}<span class="chip lvl-ok"><Icon name="ok" size={14} />{tr("na żywo")}</span>{:else if lvErr}<span class="chip lvl-warn"><Icon name="warn" size={14} />{tr(lvErr)}</span>{:else if !pc.off}<span class="chip"><Icon name="spinner" size={14} class="spin" />{tr("łączę na żywo…")}</span>{/if}
		</header>
		<div class="meters">
			{#each metrics as m, i}
				<button class:chosen={i === metric} style:--paint={`var(--${m.color}-ink)`} aria-pressed={i === metric} onclick={() => (metric = i)}>
					<span><Icon name={m.icon} size={16} /> {tr(m.label)}</span>
					<b class="num">{m.value == null ? '—' : m.unit ? Math.round(m.value) + m.unit : rate(m.value)}</b>
					{#if m.live}<Spark mini points={minute.map((x) => ({ t: x.at, v: m.live?.(x) ?? null }))} max={m.unit ? 100 : undefined} gap={15000} label={m.label} />
					{:else}<span class="bar"><span style:width="{m.value ?? 0}%"></span></span>{/if}
				</button>
			{/each}
		</div>
		<div class="plots">
			<div class="card chart" style:--paint={`var(--${chosen.color}-ink)`}>
				<div class="ct"><h3>{tr(chosen.label)}</h3>
					<nav class="ranges" aria-label={tr("Zakres wykresów")}>
						{#each data.ranges as x}<a href="?zakres={x.key}" data-sveltekit-noscroll data-sveltekit-replacestate class:on={data.range === x.key} aria-current={data.range === x.key ? 'true' : undefined} title={tr(x.has ? '' : 'Jeszcze za mało danych: panel zbiera je od niedawna.')}>{tr(x.label)}</a>{/each}
					</nav>
				</div>
				{#key chosen.key + data.range}<Spark points={early ? minute.map((x) => ({ t: x.at, v: chosen.live?.(x) ?? null })) : data.history.map((/** @type {any} */ p) => ({ t: p.t, v: p[chosen.key] }))} label={chosen.label} unit={chosen.unit} max={chosen.unit ? 100 : undefined} limit={chosen.limit} gap={data.historyGap} fmt={chosen.unit ? undefined : rate} />{/key}
				<p class="xs mute">{tr(early ? 'Na razie widać ostatnie dwie minuty. Dłuższy wykres pojawi się, gdy panel zbierze dane.' : 'Przerwa w linii to czas, gdy komputer albo panel był wyłączony.')}</p>
			</div>
			<div class="card progs">
				<div class="ct"><h3><Icon name="activity" />{tr("Najbardziej obciążające programy")}</h3>
					<div class="seg" role="group" aria-label={tr("Sortuj programy")}>
						<button class:on={by === 'cpu'} aria-pressed={by === 'cpu'} onclick={() => (by = 'cpu')}>{tr("Procesor")}</button>
						<button class:on={by === 'mem'} aria-pressed={by === 'mem'} onclick={() => (by = 'mem')}>{tr("Pamięć")}</button>
					</div>
				</div>
				<ul>
					{#each (top?.[by] ?? []).slice(0, 6) as p (p.name)}
						<li>
							<span class="nm"><b>{p.label ?? p.name}</b><small>{#if adv || !p.label}{p.name}{/if}{#if p.n > 1}{tr(' ')}{tr(`${p.n} ${plural(p.n, 'proces', 'procesy', 'procesów')}`)}{/if}</small></span>
							<span class="num v">{by === 'cpu' ? `${String(p.cpu).replace('.', ',')}%` : bytes(p.rss)}</span>
							{#if data.canKill}
								{#if p.safe}<Confirm small danger action="?/kill" icon="x" label="Zakończ" fields={{ name: p.name }} blocked={data.actionsEnabled ? null : 'Akcje są wyłączone.'} text={`Program „${p.label ?? p.name}” zamknie się od razu, we wszystkich oknach. Niezapisana praca w nim przepadnie. Sam komputer działa dalej.`} />
								{:else}<span class="sys xs mute" title={tr("Tego programu panel nie zamyka: potrzebuje go Windows albo sam panel.")}><Icon name="lock" size={13} />{tr("systemowy")}</span>{/if}
							{/if}
						</li>
					{:else}<li class="mute">{tr("Brak danych")}</li>{/each}
				</ul>
			</div>
		</div>
	</section>
	<section class="section">
		<header><h2>{tr("Wszystko o komputerze")}</h2></header>
		<MachineTiles pc host={{ status: s }} report={r} limits={data.limits} {adv} {fresh} {uptime} {rate} {mhz} />
	</section>
	<DeviceCharts fill status={s} {fresh} history={data.devices} gap={data.historyGap} range={data.ranges.find((/** @type {any} */ x) => x.key === data.range)?.label ?? '24 h'} />
{/if}

<style>
	.first { margin-top: var(--s4); }
	.ph { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
	.lede { margin-bottom: 0; }
	.ph .row span { display: inline-flex; gap: 6px; align-items: center; }
	.alerts { display: grid; gap: 8px; margin-top: 10px; }
	.stale { display: flex; gap: 6px; align-items: center; color: var(--warn-ink); margin: 10px 0 0; }
	.meters { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; }
	.meters button { display: flex; flex-direction: column; justify-content: flex-start; align-items: stretch; text-align: left; white-space: normal; min-width: 0; background: var(--surface); padding: 14px; border: 1px solid var(--line); border-radius: var(--radius-lg); }
	.meters button.chosen, .meters button:hover { border-color: var(--paint); }
	.meters span { font-size: var(--t-sm); color: var(--ink-2); }
	.meters b { font-size: var(--t-lg); display: block; margin: 6px 0; }
	.meters :global(.ico) { color: var(--paint); }
	.meters :global(path), .chart :global(path) { stroke: var(--paint); }
	.plots { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-top: 14px; }
	.plots .card { min-width: 0; display: flex; flex-direction: column; gap: 10px; }
	.ct { display: flex; justify-content: space-between; align-items: center; gap: 8px 12px; flex-wrap: wrap; }
	h3 { margin: 0; font-size: var(--t-md); display: flex; align-items: center; gap: 8px; }
	h3 :global(.ico) { color: var(--gold-ink); }
	.chart :global(.spark) { flex: 1; display: flex; flex-direction: column; justify-content: center; }
	.chart :global(.spark svg) { flex: 1; min-height: 170px; max-height: 260px; }
	.chart p { margin: auto 0 0; }
	.ranges, .seg { display: inline-flex; flex-wrap: wrap; gap: 2px; padding: 3px; border-radius: var(--radius-sm); background: var(--surface-2); border: 1px solid var(--line); }
	.ranges a { display: flex; align-items: center; min-height: 34px; padding: 0 10px; border-radius: 7px; font-size: var(--t-xs); font-weight: 600; color: var(--ink-2); text-decoration: none; }
	.ranges a.on { background: var(--gold); color: var(--on-gold); }
	.seg button { min-height: 34px; padding: 0 12px; background: transparent; border-color: transparent; font-size: var(--t-xs); }
	.seg button.on { background: var(--surface); border-color: var(--line-strong); color: var(--gold-ink); }
	ul { list-style: none; margin: 0; padding: 0; }
	li { display: flex; align-items: center; gap: 12px; padding: 7px 0; font-size: var(--t-sm); min-height: 46px; }
	li + li { border-top: 1px solid var(--line); }
	.nm { flex: 1; min-width: 0; }
	.nm b { display: block; font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.nm small { color: var(--ink-3); }
	.v { font-weight: 650; white-space: nowrap; }
	.sys { display: inline-flex; gap: 4px; align-items: center; }
	@media (max-width: 1100px) { .meters { grid-template-columns: repeat(3, minmax(0, 1fr)); } .plots { grid-template-columns: minmax(0, 1fr); } }
	@media (max-width: 640px) { .meters { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
	@media (pointer: coarse), (max-width: 640px) { .ranges a, .seg button { min-height: 44px; } }
</style>
