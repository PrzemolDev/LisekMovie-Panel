<!-- A score as a ring with the number next to it. -->
<script>
	import { useTr } from '#lib/i18n.js';
	/** @type {{ pct: number, value: string, note: string, level?: string }} */
	let { pct, value, note, level = 'ok' } = $props();
	const tr = useTr();
</script>

<div class="ring lvl-{level}">
	<svg viewBox="0 0 66 66" aria-hidden="true"><circle cx="33" cy="33" r="28" /><circle class="v" cx="33" cy="33" r="28" pathLength="100" stroke-dasharray="{Math.max(0, Math.min(100, pct))} 100" /></svg>
	<div><b class="lk-big">{tr(value)}</b><span class="small mute">{tr(note)}</span></div>
</div>

<style>
	.ring { display: flex; align-items: center; gap: 14px; }
	svg { width: 62px; flex: none; fill: none; stroke: var(--line-strong); stroke-width: 5; transform: rotate(-90deg); }
	.v { stroke: var(--c); }
	b { display: block; }
</style>
