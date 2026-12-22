<!-- The latest runs of one workflow as small bars, oldest on the left; each bar opens its run. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { state, when, STATE_TEXT } from '#lib/format.js';
	/** @type {{ w: any, repo: string }} */
	let { w, repo } = $props();
	const tr = useTr();
</script>

<div class="wf small">
	<span class="mute">{tr(w.name)}</span>
	<span class="strip">
		{#each [...w.history].reverse() as x}
			<a class="lvl-{state(x)}" href="/run/{repo}/{x.id}" title={tr(`${when(x.created)} · ${STATE_TEXT[state(x)]} · ${x.sha} ${x.title}`)}><span class="sr">{tr(STATE_TEXT[state(x)])}</span></a>
		{/each}
	</span>
</div>

<style>
	.wf { display: grid; grid-template-columns: minmax(0, 9em) 1fr; gap: 8px; align-items: center; }
	.strip { display: flex; gap: 3px; flex-wrap: wrap; }
	.strip a { width: 10px; height: 18px; border-radius: 3px; background: var(--c); display: block; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
