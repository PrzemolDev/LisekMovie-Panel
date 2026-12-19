<!-- One series over time (24 h up to a year), with a hover line that shows the value and the time. -->
<script>
	/** @type {{ points: {t: number, v: number|null}[], max?: number, unit?: string, label: string, fmt?: (v: number) => string, limit?: number, mini?: boolean, gap?: number }} */
	let { points, max, unit = '', label, fmt = (v) => `${Math.round(v)}${unit}`, limit, mini = false, gap = 5 * 60000 } = $props();
	const W = 300;
	const H = $derived(mini ? 26 : 64);
	const vals = $derived(points.filter((p) => p.v != null));
	const top = $derived(max ?? Math.max(1, ...vals.map((p) => /** @type {number} */ (p.v))) * 1.1);
	const t0 = $derived(points[0]?.t ?? 0);
	const t1 = $derived(points.at(-1)?.t ?? 1);
	const x = (/** @type {number} */ t) => (t1 > t0 ? ((t - t0) / (t1 - t0)) * W : W);
	const y = (/** @type {number} */ v) => H - 2 - (Math.min(v, top) / top) * (H - 4);
	/** Gaps (no data) break the line. */
	const path = $derived.by(() => {
		let d = '';
		let pen = false;
		let prev = 0;
		for (const p of points) {
			if (p.v == null || (pen && p.t - prev > (mini ? 5000 : gap))) pen = false;
			if (p.v == null) continue;
			d += `${pen ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`;
			pen = true;
			prev = p.t;
		}
		return d;
	});
	/** @type {{t: number, v: number}|null} */
	let hover = $state(null);
	function move(/** @type {PointerEvent} */ e) {
		const r = /** @type {SVGElement} */ (e.currentTarget).getBoundingClientRect();
		const t = t0 + ((e.clientX - r.left) / r.width) * (t1 - t0);
		let best = null;
		for (const p of vals) if (!best || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
		hover = /** @type {any} */ (best);
	}
	const long = $derived(t1 - t0 > 36 * 3600e3);
	const hm = (/** @type {number} */ t) => (long ? new Date(t).toLocaleString('pl-PL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : new Date(t).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }));
</script>

<div class="spark" class:mini>
	{#if mini}
		{#if vals.length >= 2}<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" role="img" aria-label="{label}: ostatnia minuta"><path d={path} /></svg>{/if}
	{:else if vals.length < 2}
		<p class="small mute empty">Wykres pojawi się po kilku minutach.</p>
	{:else}
		<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" role="img" aria-label="{label}: wykres w czasie" onpointermove={move} onpointerleave={() => (hover = null)}>
			{#if limit != null && limit < top}<line class="lim" x1="0" x2={W} y1={y(limit)} y2={y(limit)} />{/if}
			<path d={path} />
			{#if hover}
				<line class="cross" x1={x(hover.t)} x2={x(hover.t)} y1="0" y2={H} />
			{/if}
		</svg>
		<div class="axis small mute"><span>{hm(t0)}</span>{#if hover}<span class="tip">{hm(hover.t)}: <b>{fmt(hover.v)}</b></span>{/if}<span>teraz</span></div>
	{/if}
</div>

<style>
	.spark { margin-top: 6px; }
	.mini { margin-top: 4px; height: 26px; }
	.mini svg { height: 26px; cursor: default; }
	svg { width: 100%; height: 64px; display: block; touch-action: none; cursor: crosshair; }
	path { fill: none; stroke: var(--gold); stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
	.lim { stroke: var(--line); stroke-dasharray: 4 4; vector-effect: non-scaling-stroke; }
	.cross { stroke: var(--ink-3); stroke-width: 1; vector-effect: non-scaling-stroke; }
	.axis { display: flex; justify-content: space-between; gap: 8px; }
	.tip { color: var(--ink); }
	.empty { margin: 8px 0; }
</style>
