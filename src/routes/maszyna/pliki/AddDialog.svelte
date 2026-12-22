<!-- "Dodać 3 pliki?": which library, what they will be called, what is already on the server. The panel guesses,
     the person corrects. -->
<script>
	import { onMount } from 'svelte';
	import { useTr } from '#lib/i18n.js';
	import { bytes, plural } from '#lib/format.js';
	import { ext, kindOf } from '#lib/file-kinds.js';
	import { parseName, planFiles, resolvePlace, safeName } from '#lib/media-names.js';
	import { enqueue, up } from '#lib/uploads.svelte.js';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import FolderPicker from './FolderPicker.svelte';
	import { readFolder } from './ls.js';

	/** @type {{ files: { path: string, file: File }[], roots: any[], dir: string, max: number, onclose: () => void }} */
	let { files, roots, dir, max, onclose } = $props();
	const tr = useTr();
	/** @type {HTMLDialogElement|undefined} */
	let dlg = $state();
	onMount(() => dlg?.showModal());

	const targets = $derived(roots.filter((r) => r.exists && r.kind !== 'backup'));
	const NAMED = ['movies', 'tv_shows'];
	const named = $derived(targets.filter((r) => r.kind === 'media' && NAMED.includes(r.type)));
	// svelte-ignore state_referenced_locally
	let rows = $state(planFiles(files.map((f) => ({ path: f.path, size: f.file.size }))));
	const isEpisode = (/** @type {string} */ nice) => parseName(nice).type === 'episode';
	const videos = $derived(rows.filter((r) => r.kind === 'video'));

	// ---- where to: a movie or series library with tidy names, or any folder with the names left alone ----
	const here = () => roots.filter((r) => dir === r.path || dir.startsWith(r.path + '/')).sort((a, b) => b.path.length - a.path.length)[0];
	function guess() {
		const eps = videos.filter((v) => isEpisode(v.nice)).length;
		if (!videos.length || !named.length) return 'other';
		const type = eps * 2 > videos.length ? 'tv_shows' : 'movies', h = here();
		if (h?.kind === 'media' && !NAMED.includes(h.type)) return 'other';
		return (h?.type === type ? h : named.find((r) => r.type === type) ?? named[0]).path;
	}
	// svelte-ignore state_referenced_locally
	let target = $state(guess());
	function firstFolder() {
		const music = rows.length && rows.every((r) => kindOf(r.path) !== 'video') && rows.some((r) => kindOf(r.path) === 'audio') ? targets.find((r) => r.type === 'music') : null;
		const h = here();
		return h && h.kind !== 'backup' ? dir : (music ?? targets.find((r) => r.kind === 'upload') ?? targets[0])?.path ?? '';
	}
	// svelte-ignore state_referenced_locally
	let folder = $state(firstFolder());
	const keep = $derived(target === 'other');
	const root = $derived(targets.filter((r) => (keep ? folder === r.path || folder.startsWith(r.path + '/') : r.path === target)).sort((a, b) => b.path.length - a.path.length)[0]);

	// ---- what is already there ----
	/** @type {Map<string, Promise<any[]>>} */
	const seen = new Map();
	const ls = (/** @type {string} */ d) => {
		if (!seen.has(d)) seen.set(d, readFolder(d).then((r) => r.entries));
		return /** @type {Promise<any[]>} */ (seen.get(d));
	};
	/** @type {Record<number, { sub: string, base: string, there: boolean }>} */
	let places = $state({});
	/** Rows the person ticked or unticked: the panel leaves them alone. */
	const touched = new Set();
	const nices = $derived(keep ? '' : videos.map((v) => `${v.i}:${v.nice}`).join('\n'));
	$effect(() => {
		if (keep || !target) return;
		nices;
		const at = target, list = rows.filter((r) => r.kind === 'video').map((r) => ({ i: r.i, nice: r.nice }));
		let live = true;
		const t = setTimeout(async () => {
			for (const v of list) {
				if (!safeName(v.nice)) continue;
				const p = await resolvePlace(at, v.nice, ls);
				if (!live) return;
				places[v.i] = p;
				const row = rows.find((r) => r.i === v.i);
				if (row && !touched.has(v.i) && !/\bsample\b/i.test(row.path)) row.on = !p.there;
			}
		}, 250);
		return () => { live = false; clearTimeout(t); };
	});

	const JUNK = /(^|\/)(\.[^/]*|thumbs\.db|desktop\.ini)$/i;
	const nice = (/** @type {number|null} */ i) => rows.find((r) => r.i === i);
	const goes = $derived(keep ? rows.filter((r) => !JUNK.test(r.path)) : rows.filter((r) => (r.kind === 'video' ? r.on && safeName(r.nice) : r.kind === 'subs' && r.on && nice(r.of)?.on)));
	const skipped = $derived(keep ? 0 : rows.filter((r) => r.kind === 'other' || (r.kind === 'subs' && r.of == null)).length);
	const size = $derived(goes.reduce((n, r) => n + r.size, 0));
	const free = $derived(root?.free ?? null);
	const full = $derived(free != null && size > free - 1073741824);
	const tooBig = $derived(goes.find((r) => r.size > max));
	const base = (/** @type {string} */ p) => p.split('/').pop() ?? p;

	function start() {
		if (!root || !goes.length) return;
		enqueue(goes.map((r) => {
			const file = files[r.i].file, name = base(r.path);
			if (keep) {
				const under = [folder.slice(root.path.length), r.path.split('/').slice(0, -1).join('/')].join('/').split('/').filter(Boolean).join('/');
				return { title: name, library: root.kind === 'media' ? root.label : null, root: root.path, sub: under, name, file };
			}
			const v = r.kind === 'subs' ? /** @type {any} */ (nice(r.of)) : r;
			const p = places[v.i] ?? { sub: '', base: safeName(v.nice) };
			return { title: r.kind === 'subs' ? `Napisy: ${p.base}` : p.base, library: root.label, root: root.path, sub: p.sub, name: `${p.base}${r.tail}.${ext(name)}`, file };
		}));
		dlg?.close();
	}
	const ready = $derived(goes.length && !full && !tooBig && root && (keep || goes.every((r) => r.kind !== 'video' || places[r.i]?.base === safeName(r.nice))));
	const word = $derived(plural(rows.length, 'plik', 'pliki', 'plików'));
</script>

<dialog bind:this={dlg} aria-labelledby="add-t" {onclose}>
	<!-- svelte-ignore a11y_autofocus (the first stop is the title, not the "?" that would open its bubble) -->
	<h2 id="add-t" tabindex="-1" autofocus>{tr(`Dodać ${rows.length} ${word}?`)}</h2>
	<p class="lead">{tr(keep ? 'Nazwy zostaną takie, jakie są.' : 'Sprawdź, czy panel dobrze odgadł. Każdą nazwę możesz poprawić.')}</p>

	<h3>{tr('Gdzie je wrzucić?')}<Help text="Do biblioteki filmów i seriali panel nadaje nazwy, które serwer na pewno rozpozna, i układa pliki w folderach. „Inny folder” wrzuca pliki bez zmian tam, gdzie wskażesz." /></h3>
	<div class="where">
		{#each named as r}<button type="button" class:on={target === r.path} aria-pressed={target === r.path} onclick={() => (target = r.path)}><Icon name={r.type === 'tv_shows' ? 'tv' : 'film'} size={16} />{tr(r.label)}</button>{/each}
		<button type="button" class:on={keep} aria-pressed={keep} onclick={() => (target = 'other')}><Icon name="folder" size={16} />{tr('Inny folder, bez zmiany nazw')}</button>
	</div>

	{#if keep}
		<FolderPicker roots={targets} bind:value={folder} />
		<ul class="plain">{#each goes.slice(0, 200) as r (r.i)}<li><span class="from">{r.path}</span><span class="small mute">{bytes(r.size)}</span></li>{/each}</ul>
	{:else}
		{#if !videos.length}<p class="note"><Icon name="info" size={16} />{tr('Nie ma tu filmów. Żeby wrzucić te pliki, wybierz „Inny folder”.')}</p>{/if}
		<ul class="plan">
			{#each videos as r (r.i)}
				{@const p = places[r.i]}
				<li class:off={!r.on}>
					<label class="tick"><input type="checkbox" bind:checked={r.on} onchange={() => touched.add(r.i)} /><span class="sr">{tr(`Wgraj: ${r.nice}`)}</span></label>
					<div class="body">
						<span class="from">{r.path}</span>
						<input aria-label={tr(`Nazwa dla ${base(r.path)}`)} bind:value={r.nice} maxlength="180" />
						<span class="small meta">{bytes(r.size)}
							{#if p?.there}{' · '}<b class="warn"><Icon name="warn" size={14} />{tr('już jest na serwerze')}</b>
							{:else if !safeName(r.nice)}{' · '}<b class="warn"><Icon name="warn" size={14} />{tr('wpisz nazwę')}</b>
							{:else if !isEpisode(r.nice) && root?.type === 'tv_shows'}{' · '}<b class="warn"><Icon name="warn" size={14} />{tr('dopisz numer odcinka, np. S01E02')}</b>
							{:else if !isEpisode(r.nice) && !/\(\d{4}\)/.test(r.nice)} · <b class="warn"><Icon name="warn" size={14} />{tr('dopisz rok, np. (2024), żeby serwer nie pomylił filmu')}</b>
							{:else if p}{' · '}{tr('folder')} „{p.sub}”{/if}</span>
						{#each rows.filter((s) => s.kind === 'subs' && s.of === r.i) as s (s.i)}<span class="small meta"><Icon name="text" size={14} />{tr('Napisy trafią obok filmu:')} <span class="from">{base(s.path)}</span></span>{/each}
					</div>
				</li>
			{/each}
		</ul>
		{#if skipped}<p class="note"><Icon name="info" size={16} />{tr(`Pominięte pliki: ${skipped} (na przykład plakaty i opisy). Serwer pobierze własne.`)}</p>{/if}
	{/if}

	<p class="sum" class:warn={full || !!tooBig} aria-live="polite"><Icon name={full || tooBig ? 'warn' : 'disk'} size={16} />
		{#if tooBig}{tr(`Plik „${base(tooBig.path)}” jest za duży. Limit jednego pliku to ${bytes(max)}.`)}
		{:else if full}{tr(`Za mało miejsca: potrzeba ${bytes(size)}, a wolne jest ${bytes(free ?? 0)}. Zwolnij miejsce albo odznacz część plików.`)}
		{:else if !goes.length}{tr('Nic nie jest zaznaczone.')}
		{:else}{tr(`Potrzeba ${bytes(size)}`)}{#if free != null}{tr(`, wolne jest ${bytes(free)}`)}{/if}.{#if up.items.some((i) => i.state === 'send')} {tr('Dołączy do kolejki.')}{/if}{/if}</p>
	<div class="row end">
		<button type="button" onclick={() => dlg?.close()}>{tr('Anuluj')}</button>
		<button type="button" class="primary" disabled={!ready} onclick={start}><Icon name="upload" size={16} />{tr(goes.length ? `Wgraj (${goes.length})` : 'Wgraj')}</button>
	</div>
</dialog>

<style>
	dialog { width: min(720px, calc(100vw - 24px)); max-height: min(86vh, 900px); padding: 22px; border: 1px solid var(--line-strong); border-radius: var(--radius-lg); background: var(--surface); color: var(--ink); box-shadow: var(--shadow-pop); }
	dialog::backdrop { background: rgba(0, 0, 0, 0.55); }
	h2 { font-size: var(--t-lg); outline: none; }
	h3 { font-size: var(--t-md); margin: 16px 0 8px; }
	.lead { color: var(--ink-2); }
	.where { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
	.where button { min-height: 44px; }
	.where .on { border-color: var(--gold); background: var(--gold-soft); color: var(--gold-ink); }
	ul { list-style: none; margin: 0; padding: 0; }
	.plan li { display: flex; gap: 12px; padding: 12px 0; border-top: 1px solid var(--line); }
	.plan li.off .body { opacity: 0.65; }
	.tick { margin: 0; min-width: 32px; min-height: 44px; display: grid; place-items: start center; padding-top: 30px; cursor: pointer; }
	.body { flex: 1; display: grid; gap: 4px; }
	.body input { font-weight: 600; }
	.from { font: 12px/1.5 var(--mono); color: var(--ink-3); overflow-wrap: anywhere; }
	.meta { color: var(--ink-2); display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
	.warn { color: var(--warn-ink); }
	b.warn { display: inline-flex; gap: 4px; align-items: center; font-weight: 600; }
	.plain { margin-top: 12px; max-height: 180px; overflow-y: auto; }
	.plain li { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-top: 1px solid var(--line); }
	.note, .sum { display: flex; gap: 8px; align-items: flex-start; margin: 12px 0 0; font-size: var(--t-sm); color: var(--ink-2); }
	.sum.warn { color: var(--warn-ink); }
	.note :global(.ico), .sum :global(.ico) { flex: none; margin-top: 3px; }
	.end { justify-content: flex-end; margin-top: 18px; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
	@media (pointer: coarse) { .where button { white-space: normal; } }
</style>
