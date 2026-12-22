<!-- What happened day by day, as stacked bars. A day's numbers show on hover, tap or with the arrow keys. -->
<script>
	import { useTr, dateLocale } from '#lib/i18n.js';
	/** @type {{ title: string, days: ({ t: number } & Record<string, number>)[], series: [string, string, string][], note?: string }} */
	let { title, days, series, note } = $props();
	const sum = (/** @type {any} */ d) => series.reduce((n, [k]) => n + d[k], 0);
	const max = $derived(Math.max(1, ...days.map(sum)));
	const day = (/** @type {number} */ t) => new Date(t).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
	let at = $state(-1);
	const i = $derived(at < 0 || at >= days.length ? days.length - 1 : at);
	const read = $derived(series.map(([k, label]) => `${tr(label)}: ${days[i]?.[k] ?? 0}`).join(' · '));
	function key(/** @type {KeyboardEvent} */ e) {
		const n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
		if (!n) return;
		e.preventDefault();
		at = Math.max(0, Math.min(days.length - 1, i + n));
	}
	const every = $derived(Math.ceil(days.length / 5));
	const tr = useTr();
</script>

<section class="card">
	<h3>{tr(title)}</h3>
	<div class="plot" role="slider" tabindex="0" aria-label={tr(title)} aria-valuemin={0} aria-valuemax={days.length - 1} aria-valuenow={i} aria-valuetext={`${day(days[i].t)}: ${read}`} onkeydown={key} onpointerleave={() => (at = -1)}>
		{#each days as d, n}
			<span class="d" class:on={n === i} role="presentation" onpointerenter={() => (at = n)} onpointerdown={() => (at = n)}>
				{#each series as [k, , c]}{#if d[k]}<i style="height:{(d[k] / max) * 100}%;background:{c}"></i>{/if}{/each}
			</span>
		{/each}
	</div>
	<div class="ax" aria-hidden="true">{#each days as d, n}<span>{(days.length - 1 - n) % every === 0 ? day(d.t) : ''}</span>{/each}</div>
	<div class="lg"><b class="num">{day(days[i].t)}</b>{#each series as [k, label, c]}<span><i style="background:{c}"></i>{tr(label)}: <b class="num">{days[i][k]}</b></span>{/each}</div>
	{#if note}<p class="xs mute">{tr(note)}</p>{/if}
</section>

<style>
	section { display: flex; flex-direction: column; gap: 10px; }
	h3 { font-size: var(--t-md); font-weight: 600; }
	.plot { flex: 1; min-height: 160px; display: flex; gap: 2px; border-bottom: 1px solid var(--line-strong); }
	.d { flex: 1; display: flex; flex-direction: column-reverse; gap: 2px; padding: 0 12%; padding-inline: clamp(1px, 0.5vw, 7px); border-radius: 4px 4px 0 0; }
	.d.on { background: color-mix(in srgb, var(--gold) 9%, transparent); }
	.d i { display: block; min-height: 3px; border-radius: 2px; }
	.ax { display: flex; gap: 2px; font-size: var(--t-xs); color: var(--ink-3); }
	.ax span { flex: 1; text-align: center; white-space: nowrap; display: flex; justify-content: center; }
	.lg { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: var(--t-xs); color: var(--ink-2); }
	.lg span { display: inline-flex; align-items: center; gap: 6px; }
	.lg i { width: 10px; height: 10px; border-radius: 3px; }
	p { margin: 0; }
</style>
