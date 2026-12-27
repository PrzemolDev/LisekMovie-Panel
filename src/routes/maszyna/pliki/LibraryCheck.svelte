<!-- "Sprawdź filmy", "Sprawdź seriale": goes through every folder of a library and says in plain words what is wrong or missing.
     It only reads; correcting is up to the person. -->
<script>
	import { onMount } from 'svelte';
	import { useTr } from '#lib/i18n.js';
	import { plural } from '#lib/format.js';
	import { FLAWS, checkLibrary, folderName } from '#lib/media-names.js';
	import { SHOW_FLAWS, checkShows } from '#lib/show-check.js';
	import CopyText from '#lib/components/CopyText.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import { readFolder } from './ls.js';

	/** @type {{ root: any, href: (p: string) => string, back: () => void }} */
	let { root, href, back } = $props();
	const tr = useTr();
	const shows = $derived(root.type === 'tv_shows'), LABEL = $derived(shows ? SHOW_FLAWS : FLAWS);
	/** @typedef {import('#lib/media-names.js').Checked} Checked */
	let result = $state.raw(/** @type {{ films: Checked[], error?: string, partial: import('#lib/media-names.js').Partial[] }|null} */ (null));
	let done = $state(0), all = $state(0), filter = $state('todo'), shown = $state(100), gone = false, run = 0;
	async function check() {
		const mine = ++run;
		result = null;
		done = all = 0;
		const r = await (shows ? checkShows : checkLibrary)(root.path, readFolder, (d, n) => { if (mine === run) { done = d; all = n; } }, () => gone || mine !== run);
		if (!gone && mine === run) result = r;
	}
	onMount(() => {
		check();
		return () => { gone = true; };
	});

	const ORDER = { bad: 0, warn: 1, info: 2 };
	const ICON = { bad: 'bad', warn: 'warn', info: 'info' };
	const WHY = { cut: 'ma ponad 3000 pozycji, panel obejrzał pierwsze 3000', read: 'nie udało się go odczytać', deep: 'ma w środku więcej folderów, niż panel przegląda' };
	const FEW = 10;
	const wrong = (/** @type {Checked} */ f) => f.flaws.some((x) => x.level !== 'info');
	const films = $derived(result?.films ?? []);
	const todo = $derived(films.filter(wrong));
	const kinds = $derived(Object.keys(LABEL).map((k) => ({ k, n: films.filter((f) => f.flaws.some((x) => x.kind === k)).length })).filter((x) => x.n));
	const list = $derived(filter === 'all' ? films : filter === 'todo' ? todo : films.filter((f) => f.flaws.some((x) => x.kind === filter)));
	const pick = (/** @type {string} */ f) => { filter = f; shown = 100; };

	/** The number for a film that has none, asked for on demand. @type {Record<string, { busy: boolean, name?: string, none?: boolean }>} */
	let found = $state({});
	/** @param {Checked} f */
	async function find(f) {
		const key = f.path + f.name;
		found[key] = { busy: true };
		const r = await fetch(`/maszyna/pliki/numer?q=${encodeURIComponent(f.title)}&y=${f.year ?? ''}${shows ? '&kind=series' : ''}`).then((x) => x.json()).catch(() => null);
		const hit = r?.films?.find((/** @type {any} */ x) => x.tag === r.sure);
		found[key] = r?.sure ? { busy: false, name: folderName(f.title, f.year ?? hit?.year ?? null, r.sure) } : { busy: false, none: true };
	}
</script>

<div class="top">
	<button onclick={back}><Icon name="up" size={16} />{tr('Wróć do plików')}</button>
	<button disabled={!result} onclick={check}><Icon name="refresh" size={16} />{tr('Sprawdź jeszcze raz')}</button>
</div>
{#if !result}
	<p class="mute wait" role="status"><Icon name="spinner" size={16} class="spin" />{tr(all ? `Sprawdzam foldery: ${done} z ${all}` : 'Czytam bibliotekę…')}</p>
	{#if all}<span class="bar" role="progressbar" aria-label={tr('Postęp sprawdzania')} aria-valuemin="0" aria-valuemax={all} aria-valuenow={done}><span style:width="{(done / all) * 100}%"></span></span>{/if}
{:else if result.error}
	<Verdict compact v={{ level: 'bad', title: 'Nie udało się sprawdzić biblioteki', text: result.error }} />
{:else}
	{@const what = shows ? plural(films.length, 'serial', 'seriale', 'seriali') : plural(films.length, 'film', 'filmy', 'filmów')}
	{#if result.partial.length}
		<Verdict compact v={{ level: 'warn', title: 'Sprawdzono część biblioteki', text: `Obejrzane: ${films.length} ${what}, do poprawy: ${todo.length}. Tych folderów panel nie obejrzał w całości, więc nie wie, czy wszystko jest w nich w porządku.` }} />
		<ul class="part">
			{#each result.partial.slice(0, FEW) as p (p.path + p.why)}<li><a href={href(p.path)}>{p.path === root.path ? root.path : p.path.slice(root.path.length + 1)}</a> <span class="small mute">{tr(WHY[p.why])}</span></li>{/each}
			{#if result.partial.length > FEW}<li class="small mute">{tr(`i jeszcze ${result.partial.length - FEW}`)}</li>{/if}
		</ul>
	{:else}
	<Verdict compact v={!films.length ? { level: 'info', title: shows ? 'W tym folderze nie ma seriali' : 'W tym folderze nie ma filmów', text: '' } : todo.length ? { level: 'warn', title: `Do poprawy: ${todo.length} z ${films.length} ${shows ? plural(films.length, 'serialu', 'seriali', 'seriali') : plural(films.length, 'filmu', 'filmów', 'filmów')}`, text: shows ? 'Panel tylko sprawdza i niczego nie zmienia. Nie wie, ile odcinków ma cały serial, więc szuka tylko dziur w numerach.' : 'Panel tylko sprawdza. Sam niczego nie zmienia ani nie przenosi.' } : { level: 'ok', title: `Wszystko w porządku: ${films.length} ${shows ? plural(films.length, 'serial', 'seriale', 'seriali') : plural(films.length, 'film', 'filmy', 'filmów')}`, text: shows ? 'Każdy serial ma dobrą nazwę, numer, plakat i baner, a w numerach odcinków nie ma dziur.' : 'Każdy film ma dobrą nazwę, numer, plakat i baner.' }} />
	{/if}
	{#if films.length}
		<div class="chips" role="group" aria-label={tr('Co pokazać')}>
			<button class:on={filter === 'todo'} aria-pressed={filter === 'todo'} onclick={() => pick('todo')}>{tr('Do poprawy')} ({todo.length})</button>
			{#each kinds as x (x.k)}<button class:on={filter === x.k} aria-pressed={filter === x.k} onclick={() => pick(x.k)}>{tr(LABEL[x.k])} ({x.n})</button>{/each}
			<button class:on={filter === 'all'} aria-pressed={filter === 'all'} onclick={() => pick('all')}>{tr('Wszystkie')} ({films.length})</button>
		</div>
		<ul>
			{#each list.slice(0, shown) as f (f.path + f.name)}
				{@const q = found[f.path + f.name]}
				{@const name = q?.name ?? f.should}
				<li>
					<a href={href(f.path)}><b>{f.name}</b></a>
					{#each [...f.flaws].sort((a, b) => ORDER[a.level] - ORDER[b.level]) as x}<span class="flaw lvl-{x.level}"><Icon name={ICON[x.level]} size={16} /><span>{tr(x.text)}</span></span>
					{:else}<span class="flaw lvl-ok"><Icon name="ok" size={16} /><span>{tr('Wszystko w porządku.')}</span></span>{/each}
					{#if f.flaws.some((x) => ['year', 'id', 'loose'].includes(x.kind)) && f.title && (name !== f.name || q)}
						<span class="row should"><span class="small mute">{tr('Dobra nazwa folderu:')}</span><code>{name}</code><CopyText text={name} />
							{#if !Object.keys(f.ids).length && (f.year || shows) && !q?.name}<button disabled={q?.busy} onclick={() => find(f)}><Icon name={q?.busy ? 'spinner' : 'search'} size={16} class={q?.busy ? 'spin' : ''} />{tr('Znajdź numer')}</button>{/if}
							{#if q?.none}<span class="small mute">{tr('Nie znalazłem pewnego numeru. Sprawdź go na imdb.com.')}</span>{/if}</span>
					{/if}
				</li>
			{/each}
		</ul>
		{#if list.length > shown}<button onclick={() => (shown += 200)}>{tr(`Pokaż więcej (zostało ${list.length - shown})`)}</button>{/if}
	{/if}
{/if}

<style>
	.top, .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
	.chips { margin: 14px 0 4px; }
	.chips .on { border-color: var(--gold); background: var(--gold-soft); color: var(--gold-ink); }
	.wait { display: flex; gap: 8px; align-items: center; }
	ul { list-style: none; margin: 10px 0; padding: 0; }
	li { display: grid; gap: 6px; padding: 12px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
	.part li { display: block; padding: 6px 0; }
	.flaw { display: flex; gap: 8px; align-items: flex-start; font-size: var(--t-sm); }
	.flaw :global(.ico) { flex: none; margin-top: 2px; color: var(--ci); }
	.should { align-items: center; flex-wrap: wrap; }
</style>
