<!-- A number that matters: label, big value, trend line and change against the previous period, in plain words. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Help from './Help.svelte';
	import Icon from './Icon.svelte';
	/** @type {{ c: {label: string, value: string, help?: string, href?: string, spark?: (number|null)[], tone?: string, level?: string, delta?: {text: string, good: boolean}|null, note?: string} }} */
	let { c } = $props();
	const pts = $derived.by(() => {
		const v = (c.spark ?? []).map((x) => (x == null ? null : x));
		const nums = /** @type {number[]} */ (v.filter((x) => x != null));
		if (nums.length < 2) return '';
		const lo = Math.min(...nums), hi = Math.max(...nums), span = hi - lo || 1;
		let d = '', pen = false;
		v.forEach((x, i) => {
			if (x == null) return void (pen = false);
			d += `${pen ? 'L' : 'M'}${((i / (v.length - 1)) * 120).toFixed(1)},${(26 - ((x - lo) / span) * 22).toFixed(1)}`;
			pen = true;
		});
		return d;
	});
	const tr = useTr();
</script>

<article class="card stat tone-{c.tone ?? 'gold'}">
	<span class="lab">{tr(c.label)}{#if c.help}<Help text={c.help} />{/if}</span>
	<span class="val num">{#if c.level}<span class="lvl-{c.level} ic"><Icon name={c.level} size={20} /></span>{/if}{tr(c.value)}</span>
	<svg class="sp" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true">{#if pts}<path d={pts} />{/if}</svg>
	<span class="note">{#if c.delta}<b class:good={c.delta.good} class:bad={!c.delta.good}>{tr(c.delta.text)}</b>{tr(' ')}{/if}{tr(c.note ?? '')}</span>
	{#if c.href}<a class="cover" href={c.href} aria-label={tr(`${c.label}: szczegóły`)}></a>{/if}
</article>

<style>
	.stat { position: relative; display: flex; flex-direction: column; gap: 4px; min-height: 150px; }
	.lab { display: flex; align-items: center; gap: 6px; color: var(--ink-3); font-size: var(--t-sm); font-weight: 500; }
	.val { display: flex; align-items: center; gap: 8px; font-size: var(--t-num); font-weight: 700; letter-spacing: -0.02em; line-height: 1.15; }
	.ic { color: var(--ci); display: inline-flex; }
	.sp { width: 100%; height: 28px; margin-top: auto; }
	.sp path { fill: none; stroke: var(--line-c); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
	.tone-ok { --line-c: var(--ok); } .tone-gold { --line-c: var(--gold); } .tone-bad { --line-c: var(--bad); } .tone-warn { --line-c: var(--warn); } .tone-run { --line-c: var(--run); }
	.note { font-size: var(--t-xs); color: var(--ink-3); min-height: 1.5em; }
	.good { color: var(--ok-ink); } .bad { color: var(--bad-ink); }
	.cover { position: absolute; inset: 0; border-radius: inherit; }
	.cover:hover { background: color-mix(in srgb, var(--gold) 4%, transparent); }
	.lab :global(.help) { position: relative; z-index: 1; }
</style>
