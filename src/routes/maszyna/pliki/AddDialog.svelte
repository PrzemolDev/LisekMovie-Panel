<!-- "Dodać 3 pliki?": which library, what they will be called, what is inside them, what is already on the server and
     which copy is better. The panel guesses, the person corrects. The files are on this computer (sent) or already on
     the machine, in the folder "Do dodania" (put in their place). -->
<script>
	import { onMount } from 'svelte';
	import { STATES, asVersion, judge } from '#lib/add-plan.js';
	import { look } from '#lib/file-work.js';
	import { polish } from '#lib/media-facts.js';
	import { runs } from '#lib/show-check.js';
	import { toast } from '#lib/toast.svelte.js';
	import { useTr } from '#lib/i18n.js';
	import { bytes, plural, timeLeft } from '#lib/format.js';
	import { ext, kindOf } from '#lib/file-kinds.js';
	import { PICTURES, foldTitle, idTag, parseName, placeFor, planFiles, resolvePlace, safeName, showFolder, showName, takeIds } from '#lib/media-names.js';
	import { enqueue, up } from '#lib/uploads.svelte.js';
	import AddRow from './AddRow.svelte';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import FolderPicker from './FolderPicker.svelte';
	import { readFolder } from './ls.js';

	/** @type {{ files: { path: string, file?: File, size?: number, at?: string }[], roots: any[], dir: string, max: number, adv?: boolean, onclose: () => void }} at: the file is on the machine already, here */
	let { files, roots, dir, max, adv = false, onclose } = $props();
	const tr = useTr();
	/** @type {HTMLDialogElement|undefined} */
	let dlg = $state();
	onMount(() => { dlg?.showModal(); shapes(); readAll(); howFast(); return () => { gone = true; }; });
	let gone = false;

	// svelte-ignore state_referenced_locally
	const remote = !!files[0]?.at;
	const targets = $derived(roots.filter((r) => r.exists && r.kind !== 'backup'));
	const NAMED = ['movies', 'tv_shows'];
	const named = $derived(targets.filter((r) => r.kind === 'media' && NAMED.includes(r.type)));
	// svelte-ignore state_referenced_locally
	let rows = $state(planFiles(files.map((f) => ({ path: f.path, size: f.file?.size ?? f.size ?? 0 }))));
	/** Two folders of one library have one name: the path tells them apart. @param {any} r */
	const twins = (r) => named.filter((x) => x.label === r.label).length > 1;
	const showOf = (/** @type {string} */ nice) => { const p = parseName(nice); return p.type === 'episode' ? foldTitle(showName(p.show).name) : null; };
	const isEpisode = (/** @type {string} */ nice) => parseName(nice).type === 'episode';
	const videos = $derived(rows.filter((r) => r.kind === 'video'));

	// ---- pictures: one whose name says nothing is told by its shape; the server wants JPEG (PNG for a logo) ----
	async function shapes() {
		for (const r of rows.filter((x) => x.kind === 'pic' && !x.role)) {
			const file = files[r.i].file, b = file && await createImageBitmap(file).catch(() => null);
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

	// ---- what is inside: read here, a few megabytes of each film, before anything is sent ----
	/** Missing: not read yet, null: cannot be read. @type {Record<number, import('#lib/media-facts.js').Facts|null>} */
	let facts = $state.raw({});
	async function readAll() {
		const list = [...rows.filter((x) => x.kind === 'video')];
		const work = async () => {
			for (let v; !gone && (v = list.shift()); ) {
				const f = files[v.i], got = f.file ? await look(f.file) : f.at ? await inside(f.at) : null;
				facts = { ...facts, [v.i]: got };
			}
		};
		await Promise.all(remote ? [work(), work()] : [work()]);
	}
	const inside = (/** @type {string} */ path) => fetch(`/maszyna/pliki/dane?p=${encodeURIComponent(path)}`).then((x) => x.json()).then((x) => x.facts ?? null).catch(() => null);
	/** Copies in the library, asked for once each. @type {Record<string, import('#lib/media-facts.js').Facts|null>} */
	let theirs = $state.raw({});
	const asking = new Set();
	$effect(() => {
		for (const v of videos) for (const f of places[v.i]?.files?.slice(0, 3) ?? []) if (!asking.has(f.path)) {
			asking.add(f.path);
			inside(f.path).then((x) => { theirs = { ...theirs, [f.path]: x }; });
		}
	});
	/** Bytes a second of the last bigger uploads. */
	let speed = $state(/** @type {number|null} */ (null));
	async function howFast() {
		if (remote) return;
		const r = await fetch('/maszyna/pliki/historia?state=ok').then((x) => x.json()).catch(() => null);
		const list = (r?.rows ?? []).filter((/** @type {any} */ x) => x.kind === 'upload' && x.size > 1e8 && x.seconds > 5).map((/** @type {any} */ x) => x.size / x.seconds).sort((/** @type {number} */ a, /** @type {number} */ b) => a - b);
		speed = list[Math.floor(list.length / 2)] ?? null;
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
	/** @type {Record<number, { sub: string, base: string, group: string, there: boolean, names: string[], near: string|null, known?: boolean, files?: { name: string, path: string, size: number, version: string }[], for: string }>} */
	let places = $state({});
	/** The outer folder (of episodes: the series' folder) typed by the person, instead of the proposed one. @type {Record<number, string>} */
	let groups = $state({});

	/** One question and one folder for a whole series: its first file speaks for all. @param {{ i: number, nice: string }} v */
	const lead = (v) => { const s = showOf(v.nice); return s == null ? v.i : videos.find((x) => x.on && showOf(x.nice) === s)?.i ?? v.i; };

	// ---- the film's number for the square brackets: written in a name already, or asked by title and year ----
	/** @typedef {{ tag: string, imdb: string|null, tmdb: string|null, tvdb: string|null, title: string, year: number|null, poster?: string|null, overview?: string, runtime?: number|null, lang?: string }} Found */
	/** @type {Record<number, { key: string, busy: boolean, films: Found[], error?: string, wrong?: string }>} */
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
			/** @type {{ i: number, key: string, title: string, year: number|null, own?: string }[]} */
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
				else if (own && ids[v.i] === own) todo.push({ i: v.i, key, title, year, own });
			}
			for (let n = 0; n < 3; n++) (async () => {
				for (let v; (v = todo.shift()); ) {
					const about = `q=${encodeURIComponent(v.title)}&y=${v.year ?? ''}${v.key.startsWith('series|') ? '&kind=series' : ''}`;
					if (v.own) {
						// The name brought a number: is it really this film's? A copied example once made "Listy do M. 2" a "Matrix".
						const c = await fetch(`/maszyna/pliki/numer?id=${v.own}&${about}`).then((x) => x.json()).catch(() => null);
						if (looked[v.i]?.key !== v.key || ids[v.i] !== v.own) continue;
						if (c?.fits !== false) { if (c?.film) looked[v.i] = { ...looked[v.i], films: [{ ...c.film, tag: v.own }] }; continue; }
						const r = await fetch(`/maszyna/pliki/numer?${about}`).then((x) => x.json()).catch(() => null);
						looked[v.i] = { key: v.key, busy: false, films: r?.films ?? [], wrong: `${c.film.title}${c.film.year ? ` (${c.film.year})` : ''}` };
						continue;
					}
					const r = await fetch(`/maszyna/pliki/numer?${about}`).then((x) => x.json()).catch(() => null);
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
		if (looked[r.i]) looked[r.i].wrong = undefined;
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

	// ---- the verdict about each ----
	const readyName = (/** @type {any} */ v) => places[v.i]?.for === placeKey(v) && !waiting(v);
	/** @param {any} v */
	function details(v) {
		const f = facts[v.i], film = looked[lead(v)]?.films.find((x) => x.tag === idOf(v)), subs = rows.filter((s) => s.kind === 'subs' && s.of === v.i).map((s) => base(s.path));
		return { name: base(v.path), files: subs, original: film?.lang ?? '', facts: f ?? null, size: v.size };
	}
	const verdicts = $derived(Object.fromEntries(keep ? [] : videos.map((v) => {
		const l = looked[lead(v)], p = places[v.i], d = details(v), e = parseName(v.nice), eps = episodes[idOf(v)];
		const unknownEpisode = !!eps?.length && e.type === 'episode' && !e.aired && !eps.some((x) => x.season === e.season && x.episode === e.episode);
		return [v.i, { busy: !readyName(v) || facts[v.i] === undefined, ...judge({ nice: v.nice, size: v.size, type: root?.type, there: p?.there, files: p?.files, facts: facts[v.i], polish: facts[v.i] ? polish(facts[v.i], d) : null, id: idOf(v), films: l?.films, asked: l?.error, wrong: l?.wrong, unknownEpisode, known: p?.known }) }];
	})));
	const count = $derived(videos.reduce((n, v) => { const x = verdicts[v.i]; n[x?.busy ? 'busy' : x?.state ?? 'busy'] = (n[x?.busy ? 'busy' : x?.state ?? 'busy'] ?? 0) + 1; return n; }, /** @type {Record<string, number>} */ ({})));
	let only = $state('');
	const listed = $derived(only ? videos.filter((v) => verdicts[v.i]?.state === only) : videos);
	/** A film that is there goes in beside the old one, as another version. @param {any} v */
	function beside(v) {
		v.nice = asVersion(v.nice, facts[v.i] ?? null, (places[v.i]?.files ?? []).map((f) => f.version));
		v.on = true;
		touched.add(v.i);
	}

	// ---- episodes nobody has yet: only when TMDB (with a key) knows the series ----
	/** @type {Record<string, { season: number, episode: number, aired: string|null }[]>} */
	let episodes = $state.raw({});
	/** @type {Record<string, string>} */
	let missing = $state.raw({});
	$effect(() => {
		const today = new Date().toISOString().slice(0, 10);
		for (const v of videos) {
			const tag = idOf(v), p = places[v.i];
			if (keep || lead(v) !== v.i || !isEpisode(v.nice) || !tag || !p) continue;
			if (tag.startsWith('tmdbid-') && !asking.has(tag)) {
				asking.add(tag);
				fetch(`/maszyna/pliki/numer?episodes=${tag.slice(7)}`).then((x) => x.json()).then((x) => { if (x.episodes?.length) episodes = { ...episodes, [tag]: x.episodes }; }).catch(() => {});
			}
			const eps = episodes[tag];
			if (!eps) continue;
			const mine = videos.filter((x) => x.on && idOf(x) === tag).map((x) => ({ p: parseName(x.nice), sub: places[x.i]?.sub }));
			const seasons = [...new Set(mine.flatMap((x) => (x.p.type === 'episode' && x.sub ? [x.p.season] : [])))].sort((a, b) => a - b);
			Promise.all(seasons.map(async (s) => {
				const sub = mine.find((x) => x.p.type === 'episode' && x.p.season === s)?.sub, there = p.known && sub ? (await ls(`${root?.path}/${sub}`)).filter((e) => !e.dir).map((e) => parseName(e.name.replace(/\.[^.]+$/, ''))) : [];
				const have = new Set([...mine.map((x) => x.p), ...there].flatMap((e) => (e.type === 'episode' && e.season === s ? Array.from({ length: (e.last ?? e.episode) - e.episode + 1 }, (_, n) => e.episode + n) : [])));
				const gap = eps.filter((e) => e.season === s && e.aired && e.aired <= today && !have.has(e.episode)).map((e) => e.episode), later = eps.filter((e) => e.season === s && (!e.aired || e.aired > today)).length;
				return [gap.length ? `Sezon ${s}: nie masz odcinków ${runs(gap)}.` : `Sezon ${s}: masz wszystkie wydane odcinki.`, later ? `Jeszcze niewydane: ${later}.` : ''].filter(Boolean).join(' ');
			})).then((t) => { const text = t.join(' '); if (missing[tag] !== text) missing = { ...missing, [tag]: text }; });
		}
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
	/** Files of the machine already lie on some disk: moving them within it takes no room. */
	const full = $derived(!remote && free != null && size > free - 1073741824);
	const tooBig = $derived(goes.find((r) => r.size > max));
	const base = (/** @type {string} */ p) => p.split('/').pop() ?? p;

	let starting = $state(false);
	/** @param {boolean} [sureOnly] only the ones with nothing to decide */
	async function start(sureOnly = false) {
		if (!root || !goes.length || starting) return;
		starting = true;
		const go = sureOnly ? goes.filter((r) => { const v = r.kind === 'video' ? r.i : r.of; return v != null && verdicts[v]?.state === 'ready'; }) : goes;
		const WORD = { poster: 'Plakat', backdrop: 'Baner', logo: 'Logo' };
		/** @type {Map<number, File>} */
		const pics = new Map();
		for (const r of go) if (!remote && !keep && r.kind === 'pic' && r.role) {
			const f = await picture(/** @type {File} */ (files[r.i].file), r.role).catch(() => null); // a broken picture stays at home, the film goes
			if (f) pics.set(r.i, f);
		}
		// A picture on the machine cannot be converted here: only one that is right as it is goes along.
		const fits = (/** @type {any} */ r) => (remote ? ext(r.path) === ext(PICTURES[/** @type {'poster'} */ (r.role)]) : pics.has(r.i));
		const list = go.filter((r) => keep || r.kind !== 'pic' || fits(r)).map((r) => {
			const file = /** @type {File} */ (pics.get(r.i) ?? files[r.i].file), name = base(r.path), from = files[r.i].at;
			if (keep) {
				const under = [folder.slice(root.path.length), r.path.split('/').slice(0, -1).join('/')].join('/').split('/').filter(Boolean).join('/');
				return { title: name, library: root.kind === 'media' ? root.label : null, root: root.path, sub: under, name, file, from };
			}
			const v = r.kind === 'video' ? r : /** @type {any} */ (nice(r.of));
			const p = places[v.i] ?? { sub: '', base: safeName(v.nice) };
			if (r.kind === 'pic' && r.role) return { title: `${WORD[r.role]}: ${v.nice}`, library: root.label, root: root.path, sub: isEpisode(v.nice) ? p.sub.split('/').slice(0, -1).join('/') : p.sub, name: PICTURES[r.role], file, from };
			return { title: r.kind === 'subs' ? `Napisy: ${v.nice}` : v.nice, library: root.label, root: root.path, sub: p.sub, name: `${p.base}${r.tail}.${ext(name)}`, file, from, facts: facts[v.i] ?? null, film: r.kind === 'video' && root.type === 'movies' && !isEpisode(v.nice), show: r.kind === 'video' && root.type === 'tv_shows' && isEpisode(v.nice) && lead(r) === r.i };
		});
		if (remote) {
			const r = await fetch('/maszyna/pliki/skrzynka', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ place: list.map(({ title, library, root, sub, name, from }) => ({ title, library, root, sub, name, from })) }) }).then((x) => x.json()).catch(() => null);
			if (!r?.ok) { starting = false; return toast('bad', r?.message ?? 'Nie udało się. Sprawdź połączenie i spróbuj ponownie.'); }
			toast('ok', `Układam pliki w bibliotece: ${list.length}.`);
		} else enqueue(list);
		dlg?.close();
	}
	/** Its number is still being asked for. @param {{ i: number, nice: string }} r */
	const waiting = (r) => { const i = lead(r); return films.some((f) => f.i === i) && (!looked[i] || looked[i].busy); };
	const ready = $derived(goes.length && !full && !tooBig && root && (keep || goes.every((r) => r.kind !== 'video' || (places[r.i]?.for === placeKey(r) && !waiting(r)))));
	const verb = remote ? 'Ułóż' : 'Wgraj';
	const certain = $derived(goes.filter((r) => { const v = r.kind === 'video' ? r.i : r.of; return v != null && verdicts[v]?.state === 'ready'; }).length);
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
		{#if videos.length > 1}
			<div class="chips" role="group" aria-label={tr('Pokaż tylko')}>
				<button type="button" class:on={!only} aria-pressed={!only} onclick={() => (only = '')}>{tr('Wszystkie')} ({videos.length})</button>
				{#each Object.entries(STATES) as [id, x]}{#if count[id]}<button type="button" class:on={only === id} aria-pressed={only === id} class="lvl-{x.level}" onclick={() => (only = id)}><Icon name={x.icon} size={14} />{tr(x.text)} ({count[id]})</button>{/if}{/each}
				{#if count.busy}<span class="small mute meta" aria-live="polite"><Icon name="spinner" size={14} class="spin" />{tr(`Sprawdzam: ${count.busy}`)}</span>{/if}
			</div>
		{/if}
		<ul class="plan">
			{#each listed as r (r.i)}
				{@const show = isEpisode(r.nice)}
				<AddRow bind:row={rows[rows.indexOf(r)]} {adv} {show} place={places[r.i]} looked={looked[r.i]} id={ids[r.i] ?? ''} verdict={verdicts[r.i]} mine={details(r)} {theirs}
					chooses={r.on && films.includes(r) && !(show && places[r.i]?.known)} outer={r.on && films.includes(r) && (show || !places[r.i]?.there) && !!places[r.i]?.group} group={groups[r.i]}
					subs={rows.filter((s) => s.kind === 'subs' && s.of === r.i).map((s) => base(s.path))} pics={rows.filter((s) => s.kind === 'pic' && s.of === r.i && s.role && picsFit(s))}
					gaps={show && lead(r) === r.i ? missing[idOf(r)] : ''} touch={() => touched.add(r.i)} choose={(id) => choose(r, id)} setGroup={(g) => (groups[r.i] = g)} beside={() => beside(r)} />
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
		{:else if remote}{tr(`Do ułożenia: ${bytes(size)}`)}.
		{:else}{tr(`Potrzeba ${bytes(size)}`)}{#if free != null}{tr(`, wolne jest ${bytes(free)}`)}{/if}.{#if speed && size > 1e8}{' '}{tr(`Przy ostatniej prędkości: ${timeLeft(size / speed)}.`)}{/if}{#if up.items.some((i) => i.state === 'send')} {tr('Dołączy do kolejki.')}{/if}{/if}</p>
	<div class="row end">
		<button type="button" onclick={() => dlg?.close()}>{tr('Anuluj')}</button>
		{#if !keep && count.look}<button type="button" onclick={() => { only = only === 'look' ? '' : 'look'; }}><Icon name="warn" size={16} />{tr(only === 'look' ? 'Pokaż wszystkie' : 'Popraw wymagające uwagi')}</button>{/if}
		{#if !keep && certain && certain < goes.length}
			<button type="button" class="primary" disabled={!ready || !!count.busy || starting} onclick={() => start(true)}><Icon name="check" size={16} />{tr(`${verb} tylko gotowe (${certain})`)}</button>
			<button type="button" disabled={!ready || starting} onclick={() => start()}><Icon name={remote ? 'folder' : 'upload'} size={16} />{tr(`${verb} wszystko (${goes.length})`)}</button>
		{:else}<button type="button" class="primary" disabled={!ready || starting} onclick={() => start()}><Icon name={remote ? 'folder' : 'upload'} size={16} />{tr(goes.length ? `${verb} (${goes.length})` : verb)}</button>{/if}
	</div>
</dialog>

<style>
	dialog { width: min(820px, calc(100vw - 24px)); max-height: min(86vh, 900px); padding: 22px; border: 1px solid var(--line-strong); border-radius: var(--radius-lg); background: var(--surface); color: var(--ink); box-shadow: var(--shadow-pop); }
	dialog::backdrop { background: rgba(0, 0, 0, 0.55); }
	h2 { font-size: var(--t-lg); outline: none; }
	h3 { font-size: var(--t-md); margin: 16px 0 8px; }
	.lead { color: var(--ink-2); }
	.where { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
	.where button { min-height: 44px; }
	.where .on { border-color: var(--gold); background: var(--gold-soft); color: var(--gold-ink); }
	ul { list-style: none; margin: 0; padding: 0; }
	.chips { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; }
	.chips button { min-height: 36px; padding: 4px 12px; font-size: var(--t-sm); }
	.chips .on { border-color: var(--gold); background: var(--gold-soft); color: var(--gold-ink); }
	.chips button :global(.ico) { color: var(--ci); }
	.from { font: 12px/1.5 var(--mono); color: var(--ink-3); overflow-wrap: anywhere; }
	.meta { color: var(--ink-2); display: flex; gap: 4px; align-items: center; }
	.plain { margin-top: 12px; max-height: 180px; overflow-y: auto; }
	.plain li { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-top: 1px solid var(--line); }
	.note, .sum { display: flex; gap: 8px; align-items: flex-start; margin: 12px 0 0; font-size: var(--t-sm); color: var(--ink-2); }
	.sum.warn { color: var(--warn-ink); }
	.note :global(.ico), .sum :global(.ico) { flex: none; margin-top: 3px; }
	.end { justify-content: flex-end; flex-wrap: wrap; margin-top: 18px; }
	@media (max-width: 560px) { .end button { flex: 1 1 100%; justify-content: center; } }
	@media (pointer: coarse) { .where button { white-space: normal; } .chips button { min-height: 44px; } }
</style>
