<!-- Daily CI results (last N days) as stacked bars: passed / failed / cancelled. Hover a day for numbers. -->
<script>
	import { state as runState } from '#lib/format.js';
	/** @type {{ runs: any[], days?: number }} */
	let { runs, days = 14 } = $props();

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
	const W = 720, H = 200, PL = 28, PB = 24, PT = 8;
	const bw = $derived((W - PL) / days);
	const y = (/** @type {number} */ v) => PT + (H - PT - PB) * (1 - v / max);
	const ticks = $derived([0, Math.round(max / 2), max]);
	/** @type {number|null} */
	let hover = $state(null);
	const fmt = (/** @type {Date} */ d) => d.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' });
	/** Rounded top only for the top segment of a stack. */
	function seg(/** @type {number} */ x, /** @type {number} */ y0, /** @type {number} */ y1, /** @type {number} */ w, /** @type {boolean} */ top) {
		const h = y0 - y1;
		if (h <= 0) return '';
		const r = top ? Math.min(4, h, w / 2) : 0;
		return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`;
	}
</script>

<figure class="chart">
	<figcaption>
		<span>Wyniki testów z ostatnich {days} dni</span>
		<span class="legend">{#each SERIES as [, label, c]}<span><i style="background:{c}"></i>{label}</span>{/each}</span>
	</figcaption>
	<svg viewBox="0 0 {W} {H}" role="img" aria-label="Liczba udanych, nieudanych i anulowanych uruchomień testów dziennie" onmouseleave={() => (hover = null)}>
		{#each ticks as t}
			<line x1={PL} x2={W} y1={y(t)} y2={y(t)} class="grid" />
			<text x={PL - 6} y={y(t) + 4} class="axis" text-anchor="end">{t}</text>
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
			{#if i % 2 === (days - 1) % 2}<text x={x + w / 2} y={H - 6} class="axis" text-anchor="middle">{b.date.getDate()}</text>{/if}
			<rect x={PL + i * bw} y={PT} width={bw} height={H - PT - PB} fill="transparent" role="presentation" onmouseenter={() => (hover = i)} />
		{/each}
	</svg>
	{#if hover !== null}
		{@const b = buckets[hover]}
		<div class="tip" style="left:{((PL + (hover + 0.5) * bw) / W) * 100}%">
			<b>{fmt(b.date)}</b>
			{#each SERIES as [k, label, c]}<span><i style="background:{c}"></i>{label}: {b[k]}</span>{/each}
		</div>
	{/if}
	<details class="small">
		<summary>Pokaż jako tabelę</summary>
		<table>
			<thead><tr><th>Dzień</th>{#each SERIES as [, label]}<th>{label}</th>{/each}</tr></thead>
			<tbody>{#each buckets as b}<tr><td>{fmt(b.date)}</td>{#each SERIES as [k]}<td>{b[k]}</td>{/each}</tr>{/each}</tbody>
		</table>
	</details>
</figure>

<style>
	.chart { position: relative; margin: 0 0 16px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
	figcaption { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; font-weight: 600; margin-bottom: 6px; }
	.legend { display: flex; gap: 12px; font-weight: 400; font-size: 13px; }
	.legend span, .tip span { display: inline-flex; align-items: center; gap: 6px; }
	i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
	svg { width: 100%; height: auto; display: block; }
	.grid { stroke: var(--line); stroke-width: 1; }
	.axis { fill: var(--mute, #9a917f); font-size: 7.5px; }
	.tip { position: absolute; top: 40px; transform: translateX(-50%); background: #2a251c; border: 1px solid var(--gold); border-radius: 8px; padding: 6px 10px;
		font-size: 13px; display: grid; gap: 2px; pointer-events: none; white-space: nowrap; z-index: 5; }
	table { margin-top: 6px; }
</style>
