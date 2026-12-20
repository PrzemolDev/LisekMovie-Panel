<!-- A small "?" that explains a term in plain words. Works with mouse hover, keyboard focus and a tap on phones.
     The bubble is placed in the window (position: fixed) and kept inside the screen: above the "?" when there
     is room, otherwise below it, and moved sideways near the edges. -->
<script>
	import { useTr } from '#lib/i18n.js';
	/** @type {{ text: string, label?: string }} */
	let { text, label = 'Co to znaczy?' } = $props();
	const id = 'h' + Math.random().toString(36).slice(2, 9);
	/** @type {HTMLSpanElement|undefined} */
	let btn = $state();
	/** @type {HTMLSpanElement|undefined} */
	let tip = $state();
	let open = $state(false);
	let style = $state('');

	const M = 8; // gap from the "?" and from the screen edge

	function show() {
		open = true;
		requestAnimationFrame(place);
	}
	function hide() {
		open = false;
	}
	function place() {
		if (!btn || !tip) return;
		const b = btn.getBoundingClientRect();
		const t = tip.getBoundingClientRect();
		const vw = document.documentElement.clientWidth, vh = window.innerHeight;
		let left = b.left + b.width / 2 - t.width / 2;
		left = Math.max(M, Math.min(left, vw - t.width - M));
		let top = b.top - t.height - M;
		if (top < M) top = Math.min(b.bottom + M, vh - t.height - M);
		style = `left:${Math.round(left)}px;top:${Math.round(Math.max(M, top))}px`;
	}
	const tr = useTr();
</script>

<svelte:window onscroll={() => open && place()} onresize={() => open && place()} />

<span
	class="help"
	tabindex="0"
	role="button"
	aria-label={tr(label)}
	aria-describedby={id}
	bind:this={btn}
	onmouseenter={show}
	onmouseleave={hide}
	onfocus={show}
	onblur={hide}
	onclick={(e) => { e.preventDefault(); e.stopPropagation(); open ? hide() : show(); }}
	onkeydown={(e) => (e.key === 'Escape' ? hide() : (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), open ? hide() : show()))}
	>?<span class="tip" class:open role="tooltip" {id} bind:this={tip} {style}>{tr(text)}</span></span
>

<style>
	@media (pointer: coarse) { .help { width: 26px; height: 26px; } }
	.help {
		position: relative; z-index: 1; display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%;
		border: 1px solid var(--line-strong); color: var(--gold-ink); font: 700 12px var(--font); cursor: help; vertical-align: middle;
		flex: none; margin-inline: 4px; background: var(--surface-2); letter-spacing: 0; text-transform: none;
	}
	.tip {
		position: fixed; left: 0; top: 0; z-index: 1000; visibility: hidden; pointer-events: none;
		width: max-content; max-width: min(320px, calc(100vw - 16px)); padding: 10px 12px; border-radius: var(--radius-sm); background: var(--surface-3); color: var(--ink);
		border: 1px solid var(--line-strong); font-size: 13px; font-weight: 400; line-height: 1.45; text-align: left; white-space: normal;
		box-shadow: var(--shadow-pop);
	}
	.tip.open { visibility: visible; }
</style>
