<!-- One number over time as a line. Move the pointer, tap, or use the arrow keys to read a value. Missing days break the line. -->
<script>
	import { useTr, dateLocale } from '#lib/i18n.js';
	/** @type {{ title: string, points: { t: number, v: number | null }[], fmt: (v: number) => string, level?: string, from0?: boolean }} */
	let { title, points, fmt, level = 'gold', from0 = false } = $props();
	const W = 640, H = 190, P = 8;
	const vals = $derived(/** @type {number[]} */ (points.map((p) => p.v).filter((v) => v != null)));
	const hi = $derived(Math.max(...vals)), lo = $derived(from0 ? 0 : Math.min(...vals));
	// A flat line sits in the middle instead of on the edge.
	const span = $derived(hi - lo || Math.abs(hi) || 1), base = $derived(hi === lo && !from0 ? lo - span / 2 : lo);
	const x = (/** @type {number} */ i) => (points.length > 1 ? (i / (points.length - 1)) * W : W / 2);
	const y = (/** @type {number} */ v) => H - P - ((v - base) / span) * (H - 2 * P);
	/** Runs of consecutive known values: [first index, path]. */
	const parts = $derived.by(() => {
		/** @type {{ a: number, b: number, d: string }[]} */
		const out = [];
		points.forEach((p, i) => {
			if (p.v == null) return;
			const at = `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`;
			const last = out.at(-1);
			if (last && last.b === i - 1) { last.b = i; last.d += `L${at}`; } else out.push({ a: i, b: i, d: `M${at}` });
		});
		return out;
	});
	/** @type {number | null} */
	let at = $state(null);
	$effect(() => { points; at = null; });
	const known = $derived(points.map((p, i) => (p.v == null ? -1 : i)).filter((i) => i >= 0));
	const shown = $derived(at ?? known.at(-1) ?? 0);
	const day = (/** @type {number} */ t) => new Date(t).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
	function move(/** @type {PointerEvent} */ e) {
		const r = /** @type {Element} */ (e.currentTarget).getBoundingClientRect();
		const i = ((e.clientX - r.left) / r.width) * (points.length - 1);
		at = known.reduce((b, k) => (Math.abs(k - i) < Math.abs(b - i) ? k : b), known[0]);
	}
	function key(/** @type {KeyboardEvent} */ e) {
		const n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
		if (!n) return;
		e.preventDefault();
		at = known[Math.max(0, Math.min(known.length - 1, known.indexOf(shown) + n))];
	}
	const ticks = $derived([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (points.length - 1))).filter((v, i, a) => a.indexOf(v) === i));
	const tr = useTr();
</script>

<section class="card trend lvl-{level}">
	<header><h3>{tr(title)}</h3>{#if vals.length > 1}<span class="read num"><span class="mute">{day(points[shown].t)}</span> <b>{tr(fmt(points[shown].v ?? 0))}</b></span>{/if}</header>
	{#if vals.length > 1}
		<div class="plot" role="slider" tabindex="0" aria-label={tr(title)} aria-valuemin={0} aria-valuemax={known.length - 1} aria-valuenow={known.indexOf(shown)} aria-valuetext={`${day(points[shown].t)}: ${tr(fmt(points[shown].v ?? 0))}`} onpointermove={move} onpointerdown={move} onpointerleave={() => (at = null)} onkeydown={key}>
			<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" aria-hidden="true">
				{#each [0.25, 0.5, 0.75] as f}<line class="g" x1="0" x2={W} y1={H * f} y2={H * f} />{/each}
				{#each parts as p}
					{#if p.b > p.a}<path class="f" d="{p.d}L{x(p.b).toFixed(1)},{H}L{x(p.a).toFixed(1)},{H}Z" />{/if}
					<path class="s" d={p.b > p.a ? p.d : p.d + 'h0.01'} />
				{/each}
				<line class="c" x1={x(shown)} x2={x(shown)} y1="0" y2={H} />
			</svg>
			<i style="left:{(x(shown) / W) * 100}%;top:{(y(points[shown].v ?? 0) / H) * 100}%"></i>
		</div>
		<div class="ax">{#each ticks as i}<span>{day(points[i].t)}</span>{/each}</div>
	{:else}
		<p class="mute small">{tr('Wykres pojawi się, gdy będą dane z kilku dni.')}</p>
	{/if}
</section>

<style>
	.trend { display: flex; flex-direction: column; gap: 12px; --p: var(--c, var(--gold)); }
	header { display: flex; align-items: baseline; gap: 12px; }
	h3 { flex: 1; font-size: var(--t-md); font-weight: 600; }
	.read { font-size: var(--t-sm); white-space: nowrap; }
	.plot { position: relative; flex: 1; min-height: 170px; max-height: 340px; cursor: crosshair; touch-action: pan-y; }
	svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; overflow: visible; }
	.g { stroke: var(--line); vector-effect: non-scaling-stroke; }
	.s { fill: none; stroke: var(--p); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
	.f { fill: var(--p); opacity: 0.12; }
	.c { stroke: var(--line-strong); stroke-dasharray: 3 3; vector-effect: non-scaling-stroke; }
	i { position: absolute; width: 10px; height: 10px; margin: -5px; border-radius: 50%; background: var(--p); border: 2px solid var(--surface); }
	.ax { display: flex; justify-content: space-between; font-size: var(--t-xs); color: var(--ink-3); }
</style>
