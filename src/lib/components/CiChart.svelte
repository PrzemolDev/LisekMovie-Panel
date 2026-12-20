<!-- Daily CI results as stacked bars: passed / failed / cancelled. A day's numbers show on hover, tap or keyboard focus
     (arrow keys move between days), and the whole chart is also available as a table. -->
<script>
	import { useTr, dateLocale } from '#lib/i18n.js';
	import { state as runState } from '#lib/format.js';
	/** @type {{ runs: any[], days?: number }} */
	let { runs, days: initial = 14 } = $props();
	let days = $state(14);
	$effect(() => {
		days = initial;
	});

	const SERIES = /** @type {const} */ ([
		['ok', 'udane', 'var(--ok)'],
		['bad', 'błędy', 'var(--bad)'],
		['cancelled', 'anulowane', 'var(--warn)']
	]);
	const key = (/** @type {Date} */ d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
	const buckets = $derived.by(() => {
		const today = new Date();
		today.setHours(0, 0, 0, 0);
		/** @type {{date: Date, ok: number, bad: number, cancelled: number}[]} */
		const list = [];
		/** @type {Map<string, any>} */
		const by = new Map();
		for (let i = days - 1; i >= 0; i--) {
			const d = new Date(today);
			d.setDate(d.getDate() - i);
			const b = { date: d, ok: 0, bad: 0, cancelled: 0 };
			list.push(b);
			by.set(key(d), b);
		}
		for (const r of runs) {
			const s = runState(r);
			if (s !== 'ok' && s !== 'bad' && s !== 'cancelled') continue;
			const b = by.get(key(new Date(r.created)));
			if (b) b[s]++;
		}
		return list;
	});
	const max = $derived(Math.max(4, ...buckets.map((b) => b.ok + b.bad + b.cancelled)));
	const W = 900, H = 200, PL = 26, PB = 20, PT = 8;
	const bw = $derived((W - PL) / days);
	const y = (/** @type {number} */ v) => PT + (H - PT - PB) * (1 - v / max);
	const ticks = $derived([0, Math.round(max / 2), max]);
	/** @type {number|null} */
	let hover = $state(null);
	const fmt = (/** @type {Date} */ d) => d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
	/** Rounded top only for the top segment of a stack. */
	function seg(/** @type {number} */ x, /** @type {number} */ y0, /** @type {number} */ y1, /** @type {number} */ w, /** @type {boolean} */ top) {
		const h = y0 - y1;
		if (h <= 0) return '';
		const r = top ? Math.min(4, h, w / 2) : 0;
		return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`;
	}
	const tr = useTr();
</script>

<figure class="chart">
	<figcaption>
		<span class="ttl">{tr("Uruchomienia testów dzień po dniu")}</span>
		<span class="legend">{#each SERIES as [, label, c]}<span><i style="background:{c}"></i>{tr(label)}</span>{/each}</span>
		<span class="seg" role="group" aria-label={tr("Okres")}>
			{#each [7, 14, 30] as d}<button type="button" class:on={days === d} aria-pressed={days === d} onclick={() => { days = d; hover = null; }}>{tr(d)} {tr("dni")}</button>{/each}
		</span>
	</figcaption>
	<svg viewBox="0 0 {W} {H}" role="group" aria-label={tr("Wykres: liczba udanych, nieudanych i anulowanych uruchomień testów dziennie. Użyj strzałek, żeby przejść między dniami.")} onmouseleave={() => (hover = null)}>
		{#each ticks as t}
			<line x1={PL} x2={W} y1={y(t)} y2={y(t)} class="grid" />
			<text x={PL - 6} y={y(t) + 4} class="axis" text-anchor="end">{tr(t)}</text>
		{/each}
		{#each buckets as b, i}
			{@const x = PL + i * bw + bw * 0.18}
			{@const w = bw * 0.64}
			{@const parts = SERIES.map(([k]) => b[k])}
			{@const topIdx = parts.findLastIndex((v) => v > 0)}
			{#each SERIES as [k, , c], j}
				{@const below = parts.slice(0, j).reduce((a, v) => a + v, 0)}
				{@const y0 = y(below) - (j > 0 && below > 0 ? 1 : 0)}
				{@const y1 = y(below + parts[j]) + (j < topIdx ? 1 : 0)}
				{#if parts[j]}<path d={seg(x, y0, y1, w, j === topIdx)} fill={c} opacity={hover === null || hover === i ? 1 : 0.45} />{/if}
			{/each}
			{#if days <= 14 || i % 3 === (days - 1) % 3}<text x={x + w / 2} y={H - 6} class="axis" text-anchor="middle">{tr(i === days - 1 ? 'dziś' : `${b.date.getDate()}.${b.date.getMonth() + 1}`)}</text>{/if}
			<rect
				x={PL + i * bw} y={PT} width={bw} height={H - PT - PB} fill="transparent" class="hit" class:sel={hover === i}
				tabindex={i === (hover ?? days - 1) ? 0 : -1} role="button"
				aria-label={tr(`${fmt(b.date)}: udane ${b.ok}, błędy ${b.bad}, anulowane ${b.cancelled}`)}
				onmouseenter={() => (hover = i)} onfocus={() => (hover = i)} onclick={() => (hover = hover === i ? null : i)}
				onkeydown={(e) => {
					const n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
					if (!n) return e.key === 'Escape' && (hover = null);
					e.preventDefault();
					hover = Math.max(0, Math.min(days - 1, i + n));
					/** @type {any} */ (/** @type {SVGElement} */ (e.currentTarget).parentElement?.querySelectorAll('.hit')[hover])?.focus();
				}}
			/>
		{/each}
	</svg>
	{#if hover !== null}
		{@const b = buckets[hover]}
		<div class="tip" role="status" style="left:clamp(80px, {((PL + (hover + 0.5) * bw) / W) * 100}%, calc(100% - 80px))">
			<b>{tr(fmt(b.date))}</b>
			{#each SERIES as [k, label, c]}<span><i style="background:{c}"></i>{tr(label)}: <b class="num">{tr(b[k])}</b></span>{/each}
		</div>
	{/if}
	<p class="axisnote">{tr("Oś pionowa: liczba uruchomień w danym dniu. Najedź, dotknij albo użyj strzałek, żeby zobaczyć liczby.")}</p>
	<details class="small">
		<summary>{tr("Pokaż jako tabelę")}</summary>
		<table>
			<thead><tr><th>{tr("Dzień")}</th>{#each SERIES as [, label]}<th>{tr(label)}</th>{/each}</tr></thead>
			<tbody>{#each buckets as b}<tr><td>{tr(fmt(b.date))}</td>{#each SERIES as [k]}<td>{tr(b[k])}</td>{/each}</tr>{/each}</tbody>
		</table>
	</details>
</figure>

<style>
	.chart { position: relative; margin: 0 0 var(--gap); padding: var(--pad); border: 1px solid var(--line); border-radius: var(--radius-lg); background: var(--surface); box-shadow: var(--shadow); }
	figcaption { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; margin-bottom: 8px; }
	.ttl { flex: 1; font-weight: 600; }
	.legend { display: flex; gap: 14px; font-size: var(--t-xs); color: var(--ink-2); }
	.legend span, .tip span { display: inline-flex; align-items: center; gap: 6px; }
	i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
	.seg { display: inline-flex; padding: 3px; gap: 2px; border-radius: var(--radius-sm); background: var(--bg-bar); border: 1px solid var(--line); }
	.seg button { min-height: 30px; padding: 0 10px; border: 0; border-radius: 6px; background: transparent; color: var(--ink-2); font-size: var(--t-xs); }
	.seg button.on { background: var(--gold); color: var(--on-gold); }
	svg { width: 100%; height: auto; display: block; overflow: visible; }
	.grid { stroke: var(--line); stroke-width: 1; }
	.axis { fill: var(--ink-3); font-size: 8.5px; font-family: var(--font); font-variant-numeric: tabular-nums; }
	.hit { cursor: pointer; outline: none; }
	.hit:focus-visible, .hit.sel { fill: color-mix(in srgb, var(--gold) 8%, transparent); }
	.hit:focus-visible { stroke: var(--gold); stroke-width: 1.5; }
	.tip { position: absolute; top: 56px; transform: translateX(-50%); background: var(--surface-3); border: 1px solid var(--line-strong); border-radius: var(--radius-sm); padding: 8px 12px;
		font-size: var(--t-xs); display: grid; gap: 3px; pointer-events: none; white-space: nowrap; z-index: 5; box-shadow: var(--shadow-pop); }
	.axisnote { margin: 6px 0 0; font-size: var(--t-xs); color: var(--ink-3); }
	details summary { cursor: pointer; color: var(--gold-ink); margin-top: 6px; }
	table { margin-top: 6px; }
	@media (max-width: 640px) { .seg button { min-height: 40px; } }
</style>
