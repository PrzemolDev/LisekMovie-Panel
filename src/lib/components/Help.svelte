<!-- A small "?" that explains a term in plain words. Works with mouse hover, keyboard focus and a tap on phones. -->
<script>
	/** @type {{ text: string, label?: string }} */
	let { text, label = 'Co to znaczy?' } = $props();
	const id = 'h' + Math.random().toString(36).slice(2, 9);
</script>

<span class="help" tabindex="0" role="button" aria-label={label} aria-describedby={id}>?<span class="tip" role="tooltip" {id}>{text}</span></span>

<style>
	.help {
		position: relative; display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%;
		border: 1px solid var(--line); color: var(--gold2); font-size: 12px; font-weight: 700; cursor: help; vertical-align: middle;
		flex: none; margin-inline: 4px; background: var(--bg2);
	}
	.tip {
		display: none; position: absolute; z-index: 20; bottom: calc(100% + 8px); left: 50%; transform: translateX(-50%);
		width: max-content; max-width: min(320px, 80vw); padding: 10px 12px; border-radius: 10px; background: #2a251c; color: #f4efe4;
		border: 1px solid var(--gold); font-size: 13px; font-weight: 400; line-height: 1.45; text-align: left; white-space: normal;
		box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
	}
	.help:hover .tip, .help:focus .tip, .help:focus-within .tip { display: block; }
</style>
