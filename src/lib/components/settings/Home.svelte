<!-- The front page of Settings: search, is the panel safe, and eight sections with their state. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { SETTINGS_FIND, SETTINGS_TABS, settingsHref } from '#lib/settings-map.js';
	import Icon from '../Icon.svelte';
	import Head from '../look/Head.svelte';
	import Line from './Line.svelte';
	import Lock from './Lock.svelte';
	/** @type {{ home: { checks: { level: string, title: string, text: string, href?: string, button?: string }[], states: Record<string, [string, string]> }, off: boolean }} */
	let { home, off } = $props();
	const tr = useTr();
	const good = $derived(home.checks.filter((c) => c.level === 'ok'));
	const todo = $derived(home.checks.filter((c) => c.level !== 'ok').sort((a, b) => Number(b.level === 'bad') - Number(a.level === 'bad')));
	const worst = $derived(todo.some((c) => c.level === 'bad') ? 'bad' : todo.length ? 'warn' : 'ok');
	let q = $state('');
	const plain = (/** @type {string} */ s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l');
	const words = $derived(plain(q).split(/\s+/).filter(Boolean));
	const found = $derived(words.length ? SETTINGS_FIND.filter(([label, , more]) => words.every((w) => plain(`${label} ${tr(label)} ${more}`).includes(w))) : []);
</script>

<Head title="Ustawienia" text="Wszystko w jednym miejscu, z zaznaczonym stanem." />

<div class="find" role="search">
	<label for="szukaj">{tr('Szukaj ustawienia')}</label>
	<div class="box"><Icon name="search" size={18} /><input id="szukaj" type="search" bind:value={q} placeholder={tr('np. hasło, token, ciche godziny')} autocomplete="off" /></div>
	{#if words.length}
		<div class="card res" aria-live="polite">
			{#each found as [label, href]}<a {href}>{tr(label)}<Icon name="chevron" size={16} /></a>{:else}<p class="mute">{tr('Nie ma takiego ustawienia. Spróbuj innego słowa.')}</p>{/each}
		</div>
	{/if}
</div>

<section class="card" aria-labelledby="bezp">
	<header><h2 id="bezp">{tr('Bezpieczeństwo panelu')}</h2><span class="chip lvl-{worst}">{good.length} {tr('z')} {home.checks.length} {tr('w porządku')}</span></header>
	{#each todo as c (c.title)}
		<Line icon={c.level} level={c.level} title={c.title} text={c.text}>{#if c.href}<a class="btn" class:primary={c === todo[0]} href={c.href}>{tr(c.button)}</a>{/if}</Line>
	{/each}
	<div class="two">{#each good as c (c.title)}<Line icon="ok" level="ok" title={c.title} text={c.text} />{/each}</div>
</section>

<nav class="tiles" aria-label={tr('Działy ustawień')}>
	{#each SETTINGS_TABS as [id, label, icon, text]}
		{@const [state, level] = home.states[id]}
		<a class="card lvl-{level}" href={settingsHref(id)}>
			<Icon name={icon} size={22} /><h3>{tr(label)}</h3><p>{tr(text)}</p><strong>{tr(state)}</strong>
		</a>
	{/each}
</nav>

<Lock {off} />

<style>
	.find { display: grid; gap: 8px; }
	.find label { font-weight: 600; }
	.box { position: relative; }
	.box :global(svg) { position: absolute; left: 14px; top: 50%; transform: translateY(-50%); color: var(--ink-3); }
	.box input { width: 100%; padding-left: 42px; }
	.res { display: grid; padding: 6px 16px; }
	.res a { display: flex; justify-content: space-between; align-items: center; min-height: 44px; color: var(--ink); text-decoration: none; }
	.res a + a { border-top: 1px solid var(--line); }
	.res a:hover { color: var(--gold-ink); }
	section header { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin-bottom: 12px; }
	h2 { margin: 0; font-size: var(--t-lg); }
	.two { display: grid; grid-template-columns: 1fr 1fr; column-gap: 28px; }
	.tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
	.tiles a { display: grid; grid-template-rows: auto auto 1fr auto; gap: 6px; color: var(--ink); text-decoration: none; }
	.tiles a:hover { border-color: var(--gold); }
	.tiles a > :global(svg) { color: var(--gold-ink); margin-bottom: 4px; }
	h3 { margin: 0; font-size: var(--t-md); }
	.tiles p { margin: 0; color: var(--ink-3); font-size: var(--t-sm); }
	.tiles strong { color: var(--ci); font-size: var(--t-sm); font-weight: 600; }
	@media (max-width: 1100px) { .tiles { grid-template-columns: 1fr 1fr; } }
	@media (max-width: 700px) {
		.two { grid-template-columns: 1fr; }
		/* A plain list, like Settings on a phone. */
		.tiles { grid-template-columns: 1fr; gap: 0; border: 1px solid var(--line); border-radius: var(--radius-lg); background: var(--surface); }
		.tiles a { grid-template: 'i h' auto 'i s' auto / 34px 1fr; align-items: center; gap: 0 8px; border: 0; border-radius: 0; background: none; padding: 12px 16px; min-height: 60px; }
		.tiles a + a { border-top: 1px solid var(--line); }
		.tiles a > :global(svg) { grid-area: i; margin: 0; }
		.tiles h3 { grid-area: h; }
		.tiles p { display: none; }
		.tiles strong { grid-area: s; }
	}
</style>
