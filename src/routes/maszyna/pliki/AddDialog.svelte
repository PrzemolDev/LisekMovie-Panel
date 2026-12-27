<!-- "Dodać 3 pliki?": which library, what they will be called, what is already on the server. The panel guesses,
     the person corrects. -->
<script>
	import { onMount } from 'svelte';
	import { useTr } from '#lib/i18n.js';
	import { bytes, plural } from '#lib/format.js';
	import { ext, kindOf } from '#lib/file-kinds.js';
	import { PICTURES, foldTitle, idTag, parseName, planFiles, resolvePlace, safeName, showFolder, showName, takeIds } from '#lib/media-names.js';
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
	onMount(() => { dlg?.showModal(); shapes(); });

	const targets = $derived(roots.filter((r) => r.exists && r.kind !== 'backup'));
	const NAMED = ['movies', 'tv_shows'];
	const named = $derived(targets.filter((r) => r.kind === 'media' && NAMED.includes(r.type)));
	// svelte-ignore state_referenced_locally
	let rows = $state(planFiles(files.map((f) => ({ path: f.path, size: f.file.size }))));
	/** Two folders of one library have one name: the path tells them apart. @param {any} r */
	const twins = (r) => named.filter((x) => x.label === r.label).length > 1;
	const showOf = (/** @type {string} */ nice) => { const p = parseName(nice); return p.type === 'episode' ? foldTitle(showName(p.show).name) : null; };
	const isEpisode = (/** @type {string} */ nice) => parseName(nice).type === 'episode';
	const videos = $derived(rows.filter((r) => r.kind === 'video'));

	// ---- pictures: one whose name says nothing is told by its shape; the server wants JPEG (PNG for a logo) ----
	async function shapes() {
		for (const r of rows.filter((x) => x.kind === 'pic' && !x.role)) {
			const b = await createImageBitmap(files[r.i].file).catch(() => null);
			if (!b) continue;
			const role = b.height > b.width * 1.2 && b.width >= 300 ? 'poster' : b.width > b.height * 1.5 && b.width >= 900 ? 'backdrop' : null;
			b.close();
			if (role && !rows.some((x) => x.kind === 'pic' && x.of === r.of && x.role === role)) {
				r.role = role;
				r.on = true;
			}
		}
	}
	/** @param {File} file @param {'poster'|'backdrop'|'logo'} role */
	async function picture(file, role) {
		const type = role === 'logo' ? 'image/png' : 'image/jpeg';
		if (kindOf(file.name) === 'image' && (role === 'logo' ? ext(file.name) === 'png' : /^jpe?g$/.test(ext(file.name)))) return file;
		const b = await createImageBitmap(file), c = document.createElement('canvas');
		c.width = b.width;
		c.height = b.height;
		c.getContext('2d')?.drawImage(b, 0, 0);
		b.close();
		const out = await new Promise((ok) => c.toBlob(ok, type, 0.92));
		if (!out) throw new Error('picture');
		return new File([out], PICTURES[role], { type, lastModified: file.lastModified });
	}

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
	/** The person picked the library: the panel does not change it any more. */
	let chose = false;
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
	/** @type {Record<number, { sub: string, base: string, group: string, there: boolean, names: string[], near: string|null, known?: boolean, for: string }>} */
	let places = $state({});
	/** The outer folder (of episodes: the series' folder) typed by the person, instead of the proposed one. @type {Record<number, string>} */
	let groups = $state({});

	/** One question and one folder for a whole series: its first file speaks for all. @param {{ i: number, nice: string }} v */
	const lead = (v) => { const s = showOf(v.nice); return s == null ? v.i : videos.find((x) => x.on && showOf(x.nice) === s)?.i ?? v.i; };

	// ---- the film's number for the square brackets: written in a name already, or asked by title and year ----
	/** @typedef {{ tag: string, imdb: string|null, tmdb: string|null, tvdb: string|null, title: string, year: number|null }} Found */
	/** @type {Record<number, { key: string, busy: boolean, films: Found[], error?: string }>} */
	let looked = $state({});
	/** The number chosen for a film: "imdbid-tt0133093", or "" for none. @type {Record<number, string>} */
	let ids = $state({});
	/** Numbers the person chose or that the file came with: a new name does not change them. */
	const pinned = new Set();
	const films = $derived(keep ? [] : videos.filter((v) => (isEpisode(v.nice) ? root?.type === 'tv_shows' && lead(v) === v.i : root?.type === 'movies')));
	const titles = $derived(films.filter((v) => v.on).map((v) => `${v.i}:${v.nice}`).join('\n'));
	const wrote = (/** @type {string} */ path) => idTag(Object.assign({}, ...path.split('/').map((p) => takeIds(p).ids)));
	$effect(() => {
		titles;
		const list = films.filter((v) => v.on).map((v) => ({ i: v.i, path: v.path, nice: v.nice }));
		const t = setTimeout(() => {
			/** @type {{ i: number, key: string, title: string, year: number|null }[]} */
			const todo = [];
			for (const v of list) {
				const p = parseName(v.nice);
				// The year of a series stands in its name or in the folder the files came from.
				const s = p.type === 'episode' ? showName(p.show) : null, title = s ? s.name : p.type === 'movie' ? p.title : '';
				const year = s ? s.year ?? v.path.split('/').slice(0, -1).map((d) => showName(d).year).find(Boolean) ?? null : p.type === 'movie' ? p.year : null;
				if (!title) continue;
				const key = `${s ? 'series|' : ''}${title.toLowerCase()}|${year ?? ''}`, own = idTag(takeIds(v.nice).ids) || wrote(v.path);
				if (looked[v.i]?.key === key) continue;
				if (own && !pinned.has(v.i)) { ids[v.i] = own; pinned.add(v.i); }
				looked[v.i] = { key, busy: !pinned.has(v.i), films: looked[v.i]?.films ?? [] };
				if (!pinned.has(v.i)) todo.push({ i: v.i, key, title, year });
			}
			for (let n = 0; n < 3; n++) (async () => {
				for (let v; (v = todo.shift()); ) {
					const r = await fetch(`/maszyna/pliki/numer?q=${encodeURIComponent(v.title)}&y=${v.year ?? ''}${v.key.startsWith('series|') ? '&kind=series' : ''}`).then((x) => x.json()).catch(() => null);
					if (looked[v.i]?.key !== v.key) continue; // renamed meanwhile: a newer question is on its way
					looked[v.i] = { key: v.key, busy: false, films: r?.films ?? [], error: r?.films ? r.error : 'Nie udało się zapytać o numer filmu.' };
					if (!pinned.has(v.i)) ids[v.i] = r?.sure ?? '';
				}
			})();
		}, 400);
		return () => clearTimeout(t);
	});
	/** @param {any} r @param {string} id */
	function choose(r, id) {
		pinned.add(r.i);
		ids[r.i] = id;
		const f = looked[r.i]?.films.find((x) => x.tag === id), p = parseName(r.nice);
		if (f?.year && p.type === 'movie' && !p.year) r.nice = `${p.title} (${f.year})`;
	}
	const idOf = (/** @type {{ i: number, nice: string }} */ v) => (root?.type === (isEpisode(v.nice) ? 'tv_shows' : 'movies') ? ids[lead(v)] ?? '' : '');
	const groupOf = (/** @type {{ i: number, nice: string }} */ v) => (isEpisode(v.nice) && root?.type !== 'tv_shows' ? '' : groups[lead(v)] ?? '');
	const placeKey = (/** @type {{ i: number, nice: string }} */ v) => `${v.nice}|${idOf(v)}|${groupOf(v)}`;
	/** What is known of a series: a folder may hold its number of another service. @param {{ i: number, nice: string, path: string }} v */
	function about(v) {
		const f = isEpisode(v.nice) ? looked[lead(v)]?.films.find((x) => x.tag === idOf(v)) : null, p = parseName(v.nice);
		const year = f?.year ?? v.path.split('/').slice(0, -1).map((d) => showName(d).year).find(Boolean) ?? null;
		return { show: p.type === 'episode' ? p.show : '', year, ids: Object.fromEntries(Object.entries({ imdb: f?.imdb, tmdb: f?.tmdb, tvdb: f?.tvdb }).flatMap(([k, x]) => (x ? [[k, x]] : []))) };
	}
	/** Rows the person ticked or unticked: the panel leaves them alone. */
	const touched = new Set();
	const nices = $derived(keep ? '' : videos.map((v) => `${v.i}:${placeKey(v)}`).join('\n'));
	$effect(() => {
		if (keep || !target) return;
		nices;
		const at = target, list = rows.filter((r) => r.kind === 'video').map((r) => ({ i: r.i, nice: r.nice, id: idOf(r), group: groupOf(r), key: placeKey(r), about: about(r) }));
		let live = true;
		const t = setTimeout(async () => {
			// Several libraries of series: the one that holds this series already.
			const first = list.find((v) => v.about.show), libs = named.filter((x) => x.type === 'tv_shows');
			if (!chose && first && libs.length > 1 && libs.some((x) => x.path === at)) {
				const has = async (/** @type {string} */ path) => !!showFolder(first.about.show, (await ls(path)).filter((e) => e.dir).map((e) => e.name), first.about);
				if (!(await has(at))) for (const x of libs) if (x.path !== at && (await has(x.path))) {
					if (live && !chose) target = x.path;
					return;
				}
				if (!live) return;
			}
			for (const v of list) {
				if (!safeName(v.nice)) continue;
				const p = await resolvePlace(at, v.nice, ls, v.id, v.group, v.about);
				if (!live) return;
				places[v.i] = { ...p, for: v.key };
				const row = rows.find((r) => r.i === v.i);
				if (row && !touched.has(v.i) && !/\bsample\b/i.test(row.path)) row.on = !p.there;
			}
		}, 250);
		return () => { live = false; clearTimeout(t); };
	});

	const JUNK = /(^|\/)(\.[^/]*|thumbs\.db|desktop\.ini)$/i;
	const nice = (/** @type {number|null} */ i) => rows.find((r) => r.i === i);
	const goes = $derived(keep ? rows.filter((r) => !JUNK.test(r.path)) : rows.filter((r) => (r.kind === 'video' ? r.on && safeName(r.nice) : r.kind === 'subs' ? r.on && nice(r.of)?.on : r.kind === 'pic' && picOn(r))));
	/** A picture goes with its film, unless the folder on the server has one already. @param {any} r */
	const picOn = (r) => r.on && r.role && nice(r.of)?.on && picsFit(r) && !places[r.of]?.names.includes(PICTURES[/** @type {'poster'|'backdrop'|'logo'} */ (r.role)]);
	/** Pictures of a film go into a film library, pictures of a series into a series library. @param {any} r */
	const picsFit = (r) => root?.type === (isEpisode(nice(r.of)?.nice ?? '') ? 'tv_shows' : 'movies');
	const skipped = $derived(keep ? 0 : rows.filter((r) => r.kind === 'other' || (r.kind === 'subs' && r.of == null) || (r.kind === 'pic' && !r.role)).length);
	const size = $derived(goes.reduce((n, r) => n + r.size, 0));
	const free = $derived(root?.free ?? null);
	const full = $derived(free != null && size > free - 1073741824);
	const tooBig = $derived(goes.find((r) => r.size > max));
	const base = (/** @type {string} */ p) => p.split('/').pop() ?? p;

	let starting = $state(false);
	async function start() {
		if (!root || !goes.length || starting) return;
		starting = true;
		const WORD = { poster: 'Plakat', backdrop: 'Baner', logo: 'Logo' };
		/** @type {Map<number, File>} */
		const pics = new Map();
		for (const r of goes) if (!keep && r.kind === 'pic' && r.role) {
			const f = await picture(files[r.i].file, r.role).catch(() => null); // a broken picture stays at home, the film goes
			if (f) pics.set(r.i, f);
		}
		enqueue(goes.filter((r) => keep || r.kind !== 'pic' || pics.has(r.i)).map((r) => {
			const file = pics.get(r.i) ?? files[r.i].file, name = base(r.path);
			if (keep) {
				const under = [folder.slice(root.path.length), r.path.split('/').slice(0, -1).join('/')].join('/').split('/').filter(Boolean).join('/');
				return { title: name, library: root.kind === 'media' ? root.label : null, root: root.path, sub: under, name, file };
			}
			const v = r.kind === 'video' ? r : /** @type {any} */ (nice(r.of));
			const p = places[v.i] ?? { sub: '', base: safeName(v.nice) };
			if (r.kind === 'pic' && r.role) return { title: `${WORD[r.role]}: ${v.nice}`, library: root.label, root: root.path, sub: isEpisode(v.nice) ? p.sub.split('/').slice(0, -1).join('/') : p.sub, name: PICTURES[r.role], file };
			return { title: r.kind === 'subs' ? `Napisy: ${v.nice}` : v.nice, library: root.label, root: root.path, sub: p.sub, name: `${p.base}${r.tail}.${ext(name)}`, file, film: r.kind === 'video' && root.type === 'movies' && !isEpisode(v.nice), show: r.kind === 'video' && root.type === 'tv_shows' && isEpisode(v.nice) && lead(r) === r.i };
		}));
		dlg?.close();
	}
	/** Its number is still being asked for. @param {{ i: number, nice: string }} r */
	const waiting = (r) => { const i = lead(r); return films.some((f) => f.i === i) && (!looked[i] || looked[i].busy); };
	const ready = $derived(goes.length && !full && !tooBig && root && (keep || goes.every((r) => r.kind !== 'video' || (places[r.i]?.for === placeKey(r) && !waiting(r)))));
	const word = $derived(plural(rows.length, 'plik', 'pliki', 'plików'));
</script>

<dialog bind:this={dlg} aria-labelledby="add-t" {onclose}>
	<!-- svelte-ignore a11y_autofocus (the first stop is the title, not the "?" that would open its bubble) -->
	<h2 id="add-t" tabindex="-1" autofocus>{tr(`Dodać ${rows.length} ${word}?`)}</h2>
	<p class="lead">{tr(keep ? 'Nazwy zostaną takie, jakie są.' : 'Sprawdź, czy panel dobrze odgadł. Każdą nazwę możesz poprawić.')}</p>

	<h3>{tr('Gdzie je wrzucić?')}<Help text="Do biblioteki filmów i seriali panel nadaje nazwy, które serwer na pewno rozpozna, i układa pliki w folderach. „Inny folder” wrzuca pliki bez zmian tam, gdzie wskażesz." /></h3>
	<div class="where">
		{#each named as r}<button type="button" class:on={target === r.path} aria-pressed={target === r.path} onclick={() => { target = r.path; chose = true; }}><Icon name={r.type === 'tv_shows' ? 'tv' : 'film'} size={16} />{tr(r.label)}{#if twins(r)}<span class="small mute">{r.path}</span>{/if}</button>{/each}
		<button type="button" class:on={keep} aria-pressed={keep} onclick={() => { target = 'other'; chose = true; }}><Icon name="folder" size={16} />{tr('Inny folder, bez zmiany nazw')}</button>
	</div>

	{#if keep}
		<FolderPicker roots={targets} bind:value={folder} />
		<ul class="plain">{#each goes.slice(0, 200) as r (r.i)}<li><span class="from">{r.path}</span><span class="small mute">{bytes(r.size)}</span></li>{/each}</ul>
	{:else}
		{#if !videos.length}<p class="note"><Icon name="info" size={16} />{tr('Nie ma tu filmów. Żeby wrzucić te pliki, wybierz „Inny folder”.')}</p>{/if}
		<ul class="plan">
			{#each videos as r (r.i)}
				{@const p = places[r.i]}
				{@const show = isEpisode(r.nice)}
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
						{#if r.on && films.includes(r) && p && (show || !p.there) && p.group}
							<label class="small meta outer">{tr(show ? 'Folder serialu:' : 'Folder główny:')}<input value={groups[r.i] ?? p.group} maxlength="180" onchange={(e) => (groups[r.i] = e.currentTarget.value.trim())} />
								{#if show && p.known}<Icon name="ok" size={14} />{tr('już jest na serwerze')}{/if}
								{#if p.near && !groups[r.i]}<button type="button" class="ghost" onclick={() => (groups[r.i] = p.near ?? '')}>{tr(`Daj do „${p.near}”`)}</button>{/if}</label>
						{/if}
						{#if r.on && films.includes(r) && !p?.there && !(show && p?.known)}
							{@const l = looked[r.i]}
							{#if !l || l.busy}<span class="small meta"><Icon name="spinner" size={14} class="spin" />{tr(show ? 'Szukam numeru serialu…' : 'Szukam numeru filmu…')}</span>
							{:else if ids[r.i] && !l.films.length}<span class="small meta"><Icon name="ok" size={14} />{tr(show ? 'Numer serialu:' : 'Numer filmu:')} <span class="from">{ids[r.i]}</span></span>
							{:else if l.films.length}
								<label class="small meta num">{#if ids[r.i]}<Icon name="ok" size={14} />{:else}<b class="warn"><Icon name="warn" size={14} /></b>{/if}{tr(ids[r.i] ? (show ? 'Numer serialu:' : 'Numer filmu:') : show ? 'Wybierz, który to serial:' : 'Wybierz, który to film:')}
									<select value={ids[r.i] ?? ''} onchange={(e) => choose(r, e.currentTarget.value)}>
										<option value="">{tr('bez numeru')}</option>
										{#each l.films as f}<option value={f.tag}>{f.title}{f.year ? ` (${f.year})` : ''} · {show ? f.tag : f.imdb}</option>{/each}
									</select></label>
							{:else}<span class="small meta"><b class="warn"><Icon name="warn" size={14} />{tr(l.error ?? (show ? 'Nie znam numeru tego serialu.' : 'Nie znam numeru tego filmu.'))}</b> {tr(show ? 'Możesz dopisać go w folderze serialu, np. [tmdbid-00000] z numerem tego serialu zamiast zer, albo wgrać bez numeru.' : 'Możesz dopisać go do nazwy, np. [imdbid-tt0000000] z numerem tego filmu zamiast zer, albo wgrać bez numeru.')}</span>{/if}
						{/if}
						{#each rows.filter((s) => s.kind === 'subs' && s.of === r.i) as s (s.i)}<span class="small meta"><Icon name="text" size={14} />{tr('Napisy trafią obok filmu:')} <span class="from">{base(s.path)}</span></span>{/each}
						{#each rows.filter((s) => s.kind === 'pic' && s.of === r.i && s.role) as s (s.i)}
							{@const has = p?.names.includes(PICTURES[/** @type {'poster'|'backdrop'|'logo'} */ (s.role)])}
							{#if picsFit(s)}<label class="small meta"><input type="checkbox" bind:checked={s.on} disabled={has} />{tr(s.role === 'poster' ? 'Plakat:' : s.role === 'logo' ? 'Logo:' : 'Baner:')} <span class="from">{base(s.path)} → {PICTURES[/** @type {'poster'|'backdrop'|'logo'} */ (s.role)]}</span>{#if has}{tr('(już jest w folderze)')}{/if}</label>{/if}
						{/each}
					</div>
				</li>
			{/each}
		</ul>
		{#if skipped}<p class="note"><Icon name="info" size={16} />{tr(`Pominięte pliki: ${skipped} (na przykład opisy i próbki).`)}</p>{/if}
		{#if films.some((v) => v.on && !isEpisode(v.nice))}<p class="note"><Icon name="image" size={16} />{tr('Plakat i baner serwer pobierze sam, gdy rozpozna film. Twoje obrazki też wgram, ale serwer może je zamienić na swoje. Potem panel sprawdzi, czy folder jest kompletny.')}</p>{/if}
		{#if films.some((v) => v.on && isEpisode(v.nice))}<p class="note"><Icon name="image" size={16} />{tr('Plakat, baner i plakaty sezonów serwer pobierze sam, gdy rozpozna serial.')}</p>{/if}
	{/if}

	<p class="sum" class:warn={full || !!tooBig} aria-live="polite"><Icon name={full || tooBig ? 'warn' : 'disk'} size={16} />
		{#if tooBig}{tr(`Plik „${base(tooBig.path)}” jest za duży. Limit jednego pliku to ${bytes(max)}.`)}
		{:else if full}{tr(`Za mało miejsca: potrzeba ${bytes(size)}, a wolne jest ${bytes(free ?? 0)}. Zwolnij miejsce albo odznacz część plików.`)}
		{:else if !goes.length}{tr('Nic nie jest zaznaczone.')}
		{:else}{tr(`Potrzeba ${bytes(size)}`)}{#if free != null}{tr(`, wolne jest ${bytes(free)}`)}{/if}.{#if up.items.some((i) => i.state === 'send')} {tr('Dołączy do kolejki.')}{/if}{/if}</p>
	<div class="row end">
		<button type="button" onclick={() => dlg?.close()}>{tr('Anuluj')}</button>
		<button type="button" class="primary" disabled={!ready || starting} onclick={start}><Icon name="upload" size={16} />{tr(goes.length ? `Wgraj (${goes.length})` : 'Wgraj')}</button>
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
	.num select { width: auto; max-width: 100%; margin: 0; }
	label.meta { margin: 0; }
	.outer input { flex: 1 1 160px; width: auto; margin: 0; font-weight: 400; }
	label.meta input[type=checkbox] { width: auto; margin: 0; }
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
