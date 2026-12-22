<!-- "What do you want to do?": things to do in plain words, run with one click. Commands that change something
     or need a name first open a small form; the page asks once more before sending them. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from '#lib/components/Icon.svelte';
	import { TASKS, RISK, GAPS, gaps, fill, findTasks } from '#lib/terminal-guide.js';
	/** @type {{ values: Record<string, string[]>, disabled: boolean, run: (cmd: string, task: any) => void, put: (cmd: string) => void }} */
	let { values, disabled, run, put } = $props();
	const tr = useTr();
	let q = $state('');
	let group = $state('check');
	/** Command of the open row. */
	let open = $state('');
	/** @type {Record<string, string>} */
	let vals = $state({});
	const items = $derived(q.trim().length > 2 ? findTasks(q, tr) : (TASKS.find((g) => g.id === group)?.items ?? []));
	/** @param {any} t */
	export function choose(t) {
		const [, tpl, risk] = t;
		const need = gaps(tpl);
		// The server's service is known: no question needed.
		const known = need.every((g) => g === 'unit') && values.unit?.length;
		if (risk === 'read' && (!need.length || known)) return run(/** @type {string} */ (fill(tpl, { unit: values.unit?.[0] ?? '' })), t);
		if (open === tpl) return (open = '');
		vals = Object.fromEntries(need.map((g) => [g, values[g]?.[0] ?? '']));
		open = tpl;
	}
</script>

<aside class="tasks">
	<label class="find"><span>{tr('Co chcesz zrobić?')}</span><span class="in"><Icon name="search" size={16} /><input type="search" bind:value={q} placeholder={tr('np. wolne miejsce, temperatura')} /></span></label>
	{#if q.trim().length <= 2}
		<div class="groups" role="group" aria-label={tr('Rodzaj zadania')}>
			{#each TASKS as g}<button type="button" class:on={group === g.id} aria-pressed={group === g.id} onclick={() => { group = g.id; open = ''; }}><Icon name={g.icon} size={15} />{tr(g.title)}</button>{/each}
		</div>
	{/if}
	<ul>
		{#each items as t (t[1])}
			{@const [title, tpl, risk, note] = t}
			{@const cmd = fill(tpl, vals)}
			<li class:open={open === tpl}>
				<button type="button" class="row" {disabled} aria-expanded={open === tpl} onclick={() => choose(t)}>
					<span class="b"><b>{tr(title)}</b><span class="cmd mono">{tpl.replace(/\{(\w+)\}/g, (_, k) => (k === 'unit' && values.unit?.[0]) || `<${tr(GAPS[/** @type {keyof typeof GAPS} */ (k)][0]).toLowerCase()}>`)}</span></span>
					<span class="risk lvl-{RISK[risk].level}"><Icon name={risk === 'read' ? 'eye' : risk === 'stop' ? 'pause' : 'wrench'} size={13} />{tr(RISK[risk].text)}</span>
				</button>
				{#if open === tpl}
					<form onsubmit={(e) => { e.preventDefault(); if (cmd) { run(cmd, t); open = ''; } }}>
						{#each gaps(tpl) as g}
							<label>{tr(GAPS[g][0])}<input bind:value={vals[g]} list="gap-{g}" placeholder={GAPS[g][1]} spellcheck="false" autocomplete="off" autocapitalize="off" /></label>
							<datalist id="gap-{g}">{#each values[g] ?? [] as v}<option value={v}></option>{/each}</datalist>
						{/each}
						<p class="small mute">{tr(note)}</p>
						<div class="acts"><button class="primary" disabled={disabled || !cmd}><Icon name="play" size={15} />{tr('Uruchom')}</button><button type="button" disabled={disabled || !cmd} onclick={() => cmd && put(cmd)}>{tr('Wpisz, ale nie uruchamiaj')}</button></div>
					</form>
				{/if}
			</li>
		{:else}<li class="small mute none">{tr('Nie ma takiego zadania na liście. Spróbuj innego słowa.')}</li>{/each}
	</ul>
</aside>

<style>
	.tasks { display: flex; flex-direction: column; min-width: 0; border-left: 1px solid var(--line); }
	.find { display: grid; gap: 6px; font-weight: 600; padding: 12px 14px 8px; margin: 0; }
	.in { position: relative; }
	.in > :global(svg) { position: absolute; left: 12px; top: 50%; translate: 0 -50%; color: var(--gold-ink); }
	.in input { width: 100%; padding-left: 36px; }
	.groups { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px 14px 10px; border-bottom: 1px solid var(--line); }
	.groups button { min-height: 36px; padding: 0 10px; border: 0; background: transparent; color: var(--ink-3); font-size: var(--t-xs); font-weight: 500; gap: 6px; }
	.groups button.on { background: var(--gold-soft); color: var(--gold-ink); font-weight: 600; }
	ul { list-style: none; margin: 0; padding: 6px; overflow: auto; flex: 1 1 0; min-height: 260px; }
	li { border-radius: var(--radius-sm); }
	li.open { background: var(--bg-bar); }
	.row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 48px; padding: 7px 8px; border: 0; background: transparent; color: var(--ink); text-align: left; font-weight: 400; white-space: normal; }
	.row:hover:not(:disabled) { background: color-mix(in srgb, var(--gold) 10%, transparent); }
	.b { flex: 1; min-width: 0; display: grid; }
	.b b { font-weight: 600; font-size: var(--t-sm); }
	.cmd { font-size: 11.5px; color: var(--ink-3); line-height: 1.5; }
	.risk { flex: none; display: inline-flex; gap: 4px; align-items: center; font-size: var(--t-xs); max-width: 96px; color: var(--ci, var(--ink-3)); }
	form { display: grid; gap: 8px; padding: 2px 8px 12px; }
	form label { display: grid; gap: 4px; font-size: var(--t-xs); font-weight: 600; margin: 0; }
	form p { margin: 0; }
	.acts { display: flex; flex-wrap: wrap; gap: 6px; }
	.none { padding: 10px; }
	@media (max-width: 1100px) { .tasks { border-left: 0; border-bottom: 1px solid var(--line); order: -1; } ul { flex: none; min-height: 0; max-height: 300px; } }
	@media (max-width: 700px), (pointer: coarse) { .groups { flex-wrap: nowrap; overflow-x: auto; } .groups button { flex: none; min-height: 44px; } }
</style>
