<!-- A percentage that has limits (disk, RAM, temperature): ring with the two thresholds marked, the value,
     and what it means in words with an icon, so the state never depends on colour alone. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Help from './Help.svelte';
	import Icon from './Icon.svelte';
	/**
	 * @type {{ label: string, value: number|null|undefined, max?: number, unit?: string, warn: number, bad: number,
	 *   help?: string, note?: string, icon?: string, meaning?: Record<string, string>, children?: import('svelte').Snippet }}
	 */
	let { label, value, max = 100, unit = '%', warn, bad, help, note, icon, meaning = {}, children } = $props();
	const R = 34;
	const C = 2 * Math.PI * R;
	// The ring is 3/4 of a circle, open at the bottom.
	const ARC = 0.75;
	const level = $derived(value == null ? 'info' : value >= bad ? 'bad' : value >= warn ? 'warn' : 'ok');
	const frac = $derived(value == null ? 0 : Math.max(0, Math.min(1, value / max)));
	const WORD = { ok: 'w normie', warn: 'uwaga', bad: 'krytycznie', info: 'brak danych' };
	/** @param {number} v */
	const tick = (v) => {
		const a = (135 + (v / max) * 270) * (Math.PI / 180);
		return { x1: 40 + Math.cos(a) * 28, y1: 40 + Math.sin(a) * 28, x2: 40 + Math.cos(a) * 40, y2: 40 + Math.sin(a) * 40 };
	};
	const tr = useTr();
</script>

<article class="card gauge lvl-{level}">
	<span class="lab">{#if icon}<Icon name={icon} size={15} />{/if}{tr(label)}{#if help}<Help text={help} />{/if}</span>
	<div class="gr">
		<svg viewBox="0 0 80 80" width="80" height="80" role="img" aria-label={tr(`${label}: ${value == null ? 'brak danych' : Math.round(value) + unit}, ${WORD[level]} (uwaga od ${warn}${unit}, krytycznie od ${bad}${unit})`)}>
			<circle class="track" cx="40" cy="40" r={R} stroke-dasharray="{C * ARC} {C}" transform="rotate(135 40 40)" />
			<circle class="fill" cx="40" cy="40" r={R} stroke-dasharray="{C * ARC * frac} {C}" transform="rotate(135 40 40)" />
			{#each [warn, bad] as t, i}{#if t <= max}{@const k = tick(t)}<line class="t t{i}" {...k} />{/if}{/each}
			<text x="40" y="44" text-anchor="middle" class="num">{tr(value == null ? '–' : Math.round(value))}<tspan class="u">{tr(unit)}</tspan></text>
		</svg>
		<div class="side">
			<span class="chip"><Icon name={level} size={14} stroke={2.4} />{tr(WORD[level])}</span>
			{#if meaning[level]}<span class="mean">{tr(meaning[level])}</span>{/if}
		</div>
	</div>
	{#if note}<span class="note">{tr(note)}</span>{/if}
	{@render children?.()}
</article>

<style>
	.gauge { display: flex; flex-direction: column; gap: 6px; min-height: 150px; }
	.lab { display: flex; align-items: center; gap: 6px; color: var(--ink-3); font-size: var(--t-sm); font-weight: 500; }
	.gr { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
	svg { flex: none; }
	circle { fill: none; stroke-width: 8; stroke-linecap: round; }
	.track { stroke: var(--surface-3); }
	.fill { stroke: var(--c); transition: stroke-dasharray 0.5s var(--ease); }
	.lvl-ok .fill { stroke: var(--gold); }
	.t { stroke: var(--ink-3); stroke-width: 1.5; }
	.t1 { stroke: var(--bad); stroke-width: 2; }
	text { fill: var(--ink); font-size: 19px; font-weight: 700; font-variant-numeric: tabular-nums; }
	.u { font-size: 10px; fill: var(--ink-3); font-weight: 600; }
	.side { display: grid; gap: 4px; justify-items: start; min-width: 0; }
	.mean { font-size: var(--t-xs); color: var(--ink-2); line-height: 1.4; }
	.note { font-size: var(--t-xs); color: var(--ink-3); margin-top: auto; }
</style>
