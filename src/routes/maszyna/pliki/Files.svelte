<!-- Pliki: drop films on top, watch them arrive, then browse, open and tidy up the folders. -->
<script>
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { dateLocale, useTr } from '#lib/i18n.js';
	import { later } from '#lib/later.svelte.js';
	import { ago, bytes, plural } from '#lib/format.js';
	import { canDo, roleBlock } from '#lib/roles.js';
	import { SUBS, ext, kindOf, stem } from '#lib/file-kinds.js';
	import { freeNumber, nameHint, niceName, parseName } from '#lib/media-names.js';
	import { toast } from '#lib/toast.svelte.js';
	import { findLeft, resumeKnown, up } from '#lib/uploads.svelte.js';
	import Confirm from '#lib/components/Confirm.svelte';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import SecondCheck from '#lib/components/SecondCheck.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import AddDialog from './AddDialog.svelte';
	import FolderPicker from './FolderPicker.svelte';
	import History from './History.svelte';
	import Inbox from './Inbox.svelte';
	import LibraryCheck from './LibraryCheck.svelte';
	import Uploads from '#lib/components/Uploads.svelte';
	import Viewer from './Viewer.svelte';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const tr = useTr();
	const adv = $derived(data.mode === 'advanced');
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const L = later(() => data.list);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const T = later(() => data.trash);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const S = later(() => data.scans);
	const list = $derived(L.value);
	const trash = $derived(T.value?.items ?? []);
	/** @type {any[]} */
	const roots = $derived(data.roots ?? []);
	const cur = $derived(roots.filter((r) => data.dir === r.path || String(data.dir ?? '').startsWith(r.path + '/')).sort((a, b) => b.path.length - a.path.length)[0] ?? null);
	const role = $derived(page.data.user?.role);
	const opWhy = $derived(roleBlock(role, 'operator'));
	const guarded = $derived(cur?.kind !== 'upload');
	const trashWhy = $derived(guarded ? roleBlock(role, 'admin') : opWhy);
	const canChange = $derived(data.actionsEnabled && cur && cur.kind !== 'backup');
	const rootIcon = (/** @type {any} */ r) => (r.kind === 'upload' ? 'upload' : r.kind === 'backup' ? 'database' : r.type === 'tv_shows' ? 'tv' : r.type === 'music' ? 'music' : r.kind === 'media' ? 'film' : 'folder');
	const href = (/** @type {string} */ p) => `/maszyna/pliki?p=${encodeURIComponent(p)}`;
	const crumbs = $derived.by(() => {
		if (!cur || !data.dir) return [];
		let p = cur.path;
		return [{ label: cur.label, path: p }, ...data.dir.slice(p.length).split('/').filter(Boolean).map((/** @type {string} */ x) => ({ label: x, path: (p += '/' + x) }))];
	});
	const parent = $derived(crumbs.length > 1 ? crumbs[crumbs.length - 2] : null);
	const free = $derived(roots.filter((r) => r.kind !== 'backup' && r.free != null).map((r) => r.free).sort((a, b) => b - a)[0] ?? null);

	// ---- the list ----
	const SORTS = /** @type {const} */ ([['name', 'Nazwa A-Z'], ['new', 'Najnowsze'], ['old', 'Najstarsze'], ['big', 'Największe']]);
	let sort = $state('name');
	let search = $state('');
	let inTrash = $state(false), inCheck = $state(false);
	let shown = $state(200);
	const all = $derived((list?.entries ?? []).map((/** @type {string} */ l) => {
		const [t, size, mtime, owner, mode, ...n] = l.split('\t');
		return { dir: t === 'd', link: t === 'l', size: Number(size), mtime: Number(mtime) * 1000, owner, mode, name: n.join('\t') };
	}));
	const rows = $derived.by(() => {
		const q = search.trim().toLowerCase();
		const by = /** @type {Record<string, (a: any, b: any) => number>} */ ({ name: () => 0, new: (a, b) => b.mtime - a.mtime, old: (a, b) => a.mtime - b.mtime, big: (a, b) => b.size - a.size })[sort];
		return all.filter((/** @type {any} */ e) => !q || e.name.toLowerCase().includes(q)).sort((/** @type {any} */ a, /** @type {any} */ b) => (sort === 'name' || sort === 'big' ? Number(b.dir) - Number(a.dir) : 0) || by(a, b) || a.name.localeCompare(b.name, 'pl', { numeric: true }));
	});
	const files = $derived(rows.filter((/** @type {any} */ e) => !e.dir && !e.link && kindOf(e.name) !== 'other'));
	const subs = $derived(all.filter((/** @type {any} */ e) => !e.dir && SUBS.has(ext(e.name))).map((/** @type {any} */ e) => e.name));
	const KIND = /** @type {Record<string, [string, string]>} */ ({ video: ['film', 'Film'], image: ['image', 'Obrazek'], audio: ['music', 'Muzyka'], text: ['text', 'Tekst'], other: ['file', 'Plik'] });
	const about = (/** @type {any} */ e) => (e.dir ? 'Folder' : SUBS.has(ext(e.name)) ? 'Napisy' : KIND[kindOf(e.name)][1]);
	const canOpen = $derived(!opWhy && cur?.kind !== 'backup');
	const hint = (/** @type {any} */ e) => (e.dir || cur?.kind !== 'media' ? null : nameHint(e.name, cur.type, data.dir === cur.path ? '' : data.dir.split('/').pop()));
	const full = (/** @type {number} */ t) => new Date(t).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });

	/** @type {string[]} */
	let picked = $state([]);
	const pickedSize = $derived(all.filter((/** @type {any} */ e) => !e.dir && picked.includes(e.name)).reduce((/** @type {number} */ n, /** @type {any} */ e) => n + e.size, 0));
	let at = $state(/** @type {number|null} */ (null));
	/** The open "⋯" menu: a file name, or "" for the folder's own menu. */
	let menu = $state(/** @type {string|null} */ (null));
	let menuUp = $state(false);
	// Derived: a background refresh brings new data with the same folder and must not close or untick anything.
	const dir = $derived(data.dir);
	$effect(() => {
		dir;
		search = ''; picked = []; at = null; menu = null; shown = 200; inTrash = false; inCheck = false;
	});
	/** @param {string} id @param {MouseEvent} ev */
	function openMenu(id, ev) {
		menuUp = /** @type {HTMLElement} */ (ev.currentTarget).getBoundingClientRect().bottom > innerHeight - 330;
		menu = menu === id ? null : id;
	}

	// ---- scans and uploads change the folder: look again ----
	const scans = $derived(cur?.kind === 'media' ? (S.value?.jobs ?? []).filter((/** @type {any} */ j) => j.library === cur.label) : []);
	const scanning = $derived(scans.some((/** @type {any} */ j) => j.status === 'queued' || j.status === 'running'));
	$effect(() => {
		if (!scanning) return;
		const t = setInterval(() => invalidateAll(), 4000);
		return () => clearInterval(t);
	});
	let known = up.finished;
	$effect(() => {
		if (up.finished === known) return;
		known = up.finished;
		invalidateAll();
	});
	onMount(findLeft);

	// ---- adding ----
	/** @type {HTMLInputElement|undefined} */
	let pickFiles = $state();
	/** @type {HTMLInputElement|undefined} */
	let pickFolder = $state();
	let over = $state(false), reading = $state(false);
	/** @type {{ path: string, file?: File, size?: number, at?: string }[]|null} */
	let adding = $state.raw(null);
	const addWhy = $derived(!data.actionsEnabled ? (page.data.locked ? 'Wszystkie akcje są zablokowane. Odblokuje je administrator w Ustawieniach.' : 'Zmiany są wyłączone w ustawieniach panelu (PANEL_ACTIONS).') : opWhy);
	/** @param {{ path: string, file: File }[]} f */
	function offer(f) {
		const rest = resumeKnown(f);
		if (rest.length) adding = rest;
		else if (!f.length) toast('info', 'Ten folder jest pusty.');
	}
	/** @param {Event & { currentTarget: HTMLInputElement }} e */
	function chosen(e) {
		const f = [...(e.currentTarget.files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
		e.currentTarget.value = '';
		if (f.length) offer(f);
	}
	/** Every file under a dropped folder. @param {any} entry @returns {Promise<{ path: string, file: File }[]>} */
	async function walk(entry) {
		if (entry.isFile) return new Promise((ok) => entry.file((/** @type {File} */ file) => ok([{ path: entry.fullPath.replace(/^\//, ''), file }]), () => ok([])));
		const r = entry.createReader(), out = [];
		for (;;) {
			const part = await new Promise((ok) => r.readEntries(ok, () => ok([])));
			if (!part.length) return out;
			for (const e of part) out.push(...(await walk(e)));
		}
	}
	const withFiles = (/** @type {DragEvent} */ e) => !!e.dataTransfer?.types.includes('Files');
	/** @param {DragEvent} e */
	async function dropped(e) {
		if (!withFiles(e)) return;
		e.preventDefault();
		over = false;
		if (addWhy) return toast('bad', addWhy);
		const entries = [...(e.dataTransfer?.items ?? [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
		const plain = [...(e.dataTransfer?.files ?? [])];
		reading = true;
		const f = entries.length ? (await Promise.all(entries.map(walk))).flat() : plain.map((file) => ({ path: file.name, file }));
		reading = false;
		offer(f);
	}

	// ---- one dialog for every change ----
	/** What is being asked: { what: 'mkdir'|'rename'|'move'|'trash', names: string[] }. */
	let ask = $state(/** @type {any} */ (null));
	/** @type {HTMLDialogElement|undefined} */
	let dlg = $state();
	let busy = $state(false), checking = $state(false), code = $state(''), codeReady = $state(false), newName = $state(''), to = $state('');
	const ASK = /** @type {Record<string, string[]>} */ ({ mkdir: ['Nowy folder', 'Utwórz'], rename: ['Zmień nazwę', 'Zmień nazwę'], move: ['Przenieś', 'Przenieś tutaj'], trash: ['Przenieś do kosza', 'Do kosza'] });
	/** @param {'mkdir'|'rename'|'move'|'trash'} what @param {string[]} names @param {string} [name] */
	async function open(what, names, name) {
		menu = null;
		ask = { what, names };
		code = '';
		newName = name ?? (what === 'rename' ? names[0] : '');
		to = data.dir;
		await tick();
		dlg?.showModal();
	}
	const things = (/** @type {string[]} */ n) => (n.length === 1 ? `„${n[0]}”` : `${n.length} ${plural(n.length, 'rzecz', 'rzeczy', 'rzeczy')}`);
	const suggestion = (/** @type {string} */ name) => niceName(parseName(freeNumber(stem(name))));
	const needsCode = $derived(ask?.what === 'trash' && guarded);
	const blocked = $derived(ask?.what === 'move' && to === data.dir ? 'Wybierz inny folder niż ten, w którym to teraz jest.' : null);
	const sent = () => {
		busy = true;
		return async (/** @type {{ result: any, update: (o?: { reset?: boolean }) => Promise<void> }} */ { result, update }) => {
			busy = false;
			code = '';
			dlg?.close();
			await update({ reset: false });
			const d = /** @type {any} */ (result).data ?? {};
			if (result.type === 'success') {
				picked = [];
				toast('ok', d.actOk ?? 'Gotowe');
			} else toast('bad', d.actError ?? 'Nie udało się. Sprawdź połączenie i spróbuj ponownie.');
		};
	};
</script>

<svelte:head><title>{tr('Pliki · Maszyna · LisekMovie Panel')}</title></svelte:head>
<svelte:window
	onclick={(e) => { if (menu != null && !(/** @type {HTMLElement} */ (e.target).closest?.('.mw'))) menu = null; }}
	onkeydown={(e) => { if (e.key === 'Escape') menu = null; }}
	ondragover={(e) => { if (data.root && withFiles(e)) { e.preventDefault(); over = true; } }}
	ondragleave={(e) => { if (!e.relatedTarget) over = false; }}
	ondrop={(e) => { if (data.root) dropped(e); }} />

{#if !data.configured}
	<p class="mute section">{tr('Maszyna nie jest podłączona. Zobacz zakładkę Przegląd.')}</p>
{:else if !data.root}
	<section class="section"><p class="small notice"><Icon name="lock" size={14} /> {tr('Pliki wymagają pomocnika administratora na maszynie. Zainstaluj go raz: w folderze panelu')} <code>npm run host-setup -- --root</code>.</p></section>
{:else}
	<section class="section">
		<header><div><h1>{tr('Pliki')}</h1><p class="mute">{tr('Dodawaj filmy, oglądaj i porządkuj foldery na maszynie.')}{#if free != null}{' '}{tr('Wolne miejsce:')} <b>{bytes(free)}</b>{tr(`, czyli około ${Math.floor(free / 8e9)} filmów w Full HD.`)}{/if}</p></div>
			<Help text="Panel widzi tylko dozwolone foldery: biblioteki serwera, folder na wgrane pliki i kopie bazy. „Do kosza” niczego nie kasuje, wszystko możesz przywrócić. Panel sam nigdy nie usuwa filmów." /></header>
		{#if data.error}<Verdict compact v={{ level: 'bad', title: 'Nie udało się odczytać folderów', text: data.error }} />{/if}

		<div class="dropzone" class:over>
			<span class="big"><Icon name={reading ? 'spinner' : 'upload'} size={26} class={reading ? 'spin' : ''} /></span>
			<h2 class="desk">{tr(over ? 'Upuść, a panel zajmie się resztą' : 'Przeciągnij tu filmy albo całe foldery')}</h2>
			<h2 class="phone">{tr('Dodaj filmy z telefonu')}</h2>
			<p class="small mute">{tr('Panel sam zaproponuje bibliotekę i nazwę. Nic się nie wyśle, zanim tego nie potwierdzisz.')}</p>
			<div class="row mid">
				<input bind:this={pickFiles} type="file" multiple hidden onchange={chosen} />
				<input bind:this={pickFolder} type="file" webkitdirectory hidden onchange={chosen} />
				<button class="primary" disabled={!!addWhy} onclick={() => pickFiles?.click()}><Icon name="film" size={16} />{tr('Wybierz filmy')}</button>
				<button class="desk" disabled={!!addWhy} onclick={() => pickFolder?.click()}><Icon name="folder" size={16} />{tr('Wybierz cały folder')}</button>
			</div>
			{#if addWhy}<p class="small mute why"><Icon name="lock" size={14} />{tr(addWhy)}</p>{/if}
		</div>

		<Uploads pick={() => pickFiles?.click()} machine />
		{#if data.agent >= 13}<Inbox actions={data.actionsEnabled} review={(files) => (adding = files)} />{/if}
		<History />

		<article class="card">
			<nav class="places" aria-label={tr('Miejsca na maszynie')}>
				{#each roots as r}<a class="btn" class:on={!inTrash && cur?.path === r.path} aria-current={!inTrash && cur?.path === r.path ? 'true' : undefined} href={href(r.path)} onclick={() => { inTrash = false; inCheck = false; }}><Icon name={rootIcon(r)} size={16} />{tr(r.label)}{#if roots.some((x) => x !== r && x.label === r.label)}<span class="small mute">{r.path}</span>{/if}</a>{/each}
				<button class:on={inTrash} aria-pressed={inTrash} onclick={() => (inTrash = !inTrash)}><Icon name="trash" size={16} />{tr('Kosz')}{#if trash.length}{' '}({trash.length}){/if}</button>
			</nav>

			{#if inTrash}
				<p class="small mute">{tr('Tu leżą rzeczy usunięte w panelu. Serwer ich nie widzi. Panel nigdy sam nie opróżnia kosza.')}</p>
				{#if !T.ready}<p class="mute wait"><Icon name="spinner" size={16} class="spin" />{tr('Czytam kosz…')}</p>
				{:else if T.value?.error}<Verdict compact v={{ level: 'bad', title: 'Nie udało się odczytać kosza', text: T.value.error }} />
				{:else if !trash.length}<p class="empty"><Icon name="trash" size={24} />{tr('Kosz jest pusty.')}</p>
				{:else}
					<ul class="list">
						{#each trash as t (t.root + t.id)}
							<li>
								<span class="ic"><Icon name="trash" size={18} /></span>
								<span class="main"><b>{String(t.path).split('/').pop()}</b><span class="small mute">{t.path} · {bytes(t.size ?? 0)} · {tr(ago(t.when * 1000))}{#if t.by}{' · '}{t.by}{/if}</span></span>
								{#if data.actionsEnabled}<span class="row">
									<Confirm action="?/untrash" icon="undo" label="Przywróć" fields={{ root: t.root, id: t.id }} text={`Wróci na stare miejsce: ${t.path}`} />
									<Confirm action="?/purge" icon="trash" label="Usuń na zawsze" danger totp fields={{ root: t.root, id: t.id }} text={`${t.path} zostanie usunięty na zawsze. Tego nie da się cofnąć.`}>
										{#snippet extra()}<label class="chk"><input type="checkbox" name="confirm" value="tak" required />{tr('Rozumiem, że tego nie da się cofnąć.')}</label>{/snippet}
									</Confirm></span>{/if}
							</li>
						{/each}
					</ul>
				{/if}
			{:else if inCheck && cur}
				{#key cur.path}<LibraryCheck root={cur} {href} back={() => (inCheck = false)} />{/key}
			{:else if data.dir}
				<div class="tools">
					<input type="search" aria-label={tr('Szukaj w folderze')} placeholder={tr('Szukaj w folderze')} bind:value={search} />
					<label class="sort"><Icon name="sort" size={16} /><span class="sr">{tr('Sortowanie')}</span><select bind:value={sort}>{#each SORTS as [id, label]}<option value={id}>{tr(label)}</option>{/each}</select></label>
					{#if cur?.kind === 'media' && ['movies', 'tv_shows'].includes(cur.type)}<button onclick={() => (inCheck = true)}><Icon name="search" size={16} />{tr(cur.type === 'movies' ? 'Sprawdź filmy' : 'Sprawdź seriale')}</button>{/if}
					{#if canChange}<button disabled={!!opWhy} title={opWhy ? tr(opWhy) : undefined} onclick={() => open('mkdir', [])}><Icon name="plus" size={16} />{tr('Nowy folder')}</button>
						<span class="mw"><button class="icon" aria-label={tr('Więcej dla tego folderu')} aria-expanded={menu === ''} onclick={(e) => openMenu('', e)}><Icon name="more" size={18} /></button>
							{#if menu === ''}<div class="menu">
								{#if cur?.kind === 'media'}<form method="POST" action="?/scan" use:enhance={() => async ({ result, update }) => { menu = null; await update({ reset: false }); const d = /** @type {any} */ (result).data; toast(result.type === 'success' ? 'ok' : 'bad', d?.actOk ?? d?.actError ?? 'Nie udało się'); }}><input type="hidden" name="dir" value={data.dir} /><button class="ghost" disabled={!!opWhy || scanning}><Icon name="refresh" size={16} />{tr('Odśwież bibliotekę')}</button></form>{/if}
								<form method="POST" action="?/permCheck" use:enhance={() => async ({ update }) => { menu = null; await update({ reset: false, invalidateAll: false }); }}><input type="hidden" name="dir" value={data.dir} /><button class="ghost"><Icon name="lock" size={16} />{tr('Sprawdź uprawnienia')}</button></form>
							</div>{/if}</span>{/if}
				</div>
				<nav class="crumbs" aria-label={tr('Ścieżka')}>
					{#if parent}<a class="btn icon" href={href(parent.path)} aria-label={tr('Folder wyżej')} title={tr('Folder wyżej')}><Icon name="up" size={16} /></a>{/if}
					{#each crumbs as c, i}{#if i}<Icon name="chevron" size={14} />{/if}<a href={href(c.path)} aria-current={i === crumbs.length - 1 ? 'page' : undefined}>{i ? c.label : tr(c.label)}</a>{/each}
					{#if adv}<span class="mono small mute path">{data.dir}</span>{/if}
				</nav>

				{#if scanning}<p class="small wait" aria-live="polite"><Icon name="spinner" size={16} class="spin" />{tr('Serwer przegląda tę bibliotekę i dodaje nowe filmy.')}</p>
				{:else if scans[0]?.status === 'failed'}<Verdict compact v={{ level: 'warn', title: 'Ostatnie odświeżanie biblioteki nie udało się', text: scans[0].error ?? 'Spróbuj jeszcze raz z menu obok „Nowy folder”.' }} />{/if}
				{#if form?.perm && form.perm.dir === data.dir}
					{#if form.perm.unreadable}<Verdict compact v={{ level: 'warn', title: `Serwer nie może odczytać ${form.perm.unreadable} plików lub folderów`, text: `Program serwera działa jako użytkownik „${form.perm.user}”. Naprawa da mu prawo czytania w tym folderze. Pliki się nie zmienią.` }}>
						{#if data.actionsEnabled}<Confirm action="?/permFix" icon="wrench" label="Napraw uprawnienia" fields={{ dir: data.dir }} text="Serwer dostanie prawo czytania plików w tym folderze i podfolderach. Zawartość plików i ich właściciel się nie zmieniają." />{/if}</Verdict>
					{:else}<Verdict compact v={{ level: 'ok', title: 'Serwer może czytać wszystkie pliki tutaj' }} />{/if}
				{:else if list && !list.error && cur?.kind === 'media' && list.serverRead === false}
					<Verdict compact v={{ level: 'warn', title: 'Serwer nie widzi tego folderu', text: 'Nie ma prawa go czytać, więc filmy stąd nie pokażą się w aplikacjach. Wybierz „Sprawdź uprawnienia” w menu obok „Nowy folder”.' }} />
				{/if}

				{#if picked.length}
					<div class="bulk">
						<b>{tr(`Zaznaczono ${picked.length}`)}</b>{#if pickedSize}<span class="small mute">{bytes(pickedSize)}</span>{/if}
						<span class="row">
							<button disabled={!!opWhy} onclick={() => open('move', [...picked])}><Icon name="folder" size={16} />{tr('Przenieś')}</button>
							<button disabled={!!trashWhy} title={trashWhy ? tr(trashWhy) : undefined} onclick={() => open('trash', [...picked])}><Icon name="trash" size={16} />{tr('Do kosza')}</button>
							<button class="ghost" onclick={() => (picked = [])}>{tr('Odznacz')}</button>
						</span>
					</div>
				{/if}

				{#if !L.ready}<p class="mute wait"><Icon name="spinner" size={16} class="spin" />{tr('Czytam folder…')}</p>
				{:else if list?.error}<Verdict compact v={{ level: 'bad', title: 'Nie udało się otworzyć folderu', text: list.error }} />
				{:else if !all.length}<p class="empty"><Icon name="folder" size={24} />{tr('Folder jest pusty.')}</p>
				{:else if !rows.length}<p class="empty"><Icon name="search" size={24} />{tr('Nic nie pasuje do wyszukiwania.')}</p>
				{:else}
					<ul class="list">
						{#each rows.slice(0, shown) as e (e.name)}
							{@const p = `${data.dir}/${e.name}`}
							{@const h = hint(e)}
							{@const n = files.indexOf(e)}
							<li class:sel={picked.includes(e.name)}>
								{#if canChange}<label class="tick"><input type="checkbox" value={e.name} bind:group={picked} disabled={!!opWhy} /><span class="sr">{tr(`Zaznacz: ${e.name}`)}</span></label>{/if}
								{#snippet body()}
									<span class="ic" class:gold={e.dir}><Icon name={e.dir ? 'folder' : e.link ? 'link' : KIND[kindOf(e.name)][0]} size={18} /></span>
									<span class="main"><b>{e.name}</b><span class="small mute">{tr(about(e))}<span class="onphone">{#if !e.dir}{' · '}{bytes(e.size)}{/if} · {tr(ago(e.mtime))}</span>{#if adv}{' · '}<span class="mono">{e.owner} {e.mode}</span>{/if}</span></span>
								{/snippet}
								{#if e.dir}<a class="open" href={href(p)}>{@render body()}</a>
								{:else if n >= 0 && canOpen}<button class="open" title={tr('Otwórz')} onclick={() => (at = n)}>{@render body()}</button>
								{:else}<span class="open">{@render body()}</span>{/if}
								<span class="col small tnum">{e.dir ? '' : bytes(e.size)}</span>
								<span class="col small mute" title={full(e.mtime)}>{tr(ago(e.mtime))}</span>
								<span class="mw"><button class="ghost icon" aria-label={tr(`Co zrobić z: ${e.name}`)} aria-expanded={menu === e.name} onclick={(ev) => openMenu(e.name, ev)}><Icon name="more" size={18} /></button>
									{#if menu === e.name}
										<div class="menu" class:up={menuUp}>
											{#if e.dir}<a class="btn ghost" href={href(p)}><Icon name="folder" size={16} />{tr('Otwórz folder')}</a>
											{:else}
												{#if n >= 0 && canOpen}<button class="ghost" onclick={() => { menu = null; at = n; }}><Icon name={['video', 'audio'].includes(kindOf(e.name)) ? 'play' : 'eye'} size={16} />{tr(['video', 'audio'].includes(kindOf(e.name)) ? 'Odtwórz' : 'Otwórz')}</button>{/if}
												{#if opWhy || (cur?.kind === 'backup' && !canDo(role, 'admin'))}<button class="ghost" disabled title={tr(opWhy ?? 'Kopie bazy pobiera tylko administrator.')}><Icon name="download" size={16} />{tr('Pobierz')}</button>
												{:else}<a class="btn ghost" href={`/maszyna/pliki/pobierz?p=${encodeURIComponent(p)}`} download onclick={() => (menu = null)}><Icon name="download" size={16} />{tr('Pobierz')}</a>{/if}
											{/if}
											{#if canChange}
												<button class="ghost" disabled={!!opWhy} onclick={() => open('rename', [e.name])}><Icon name="pencil" size={16} />{tr('Zmień nazwę')}</button>
												<button class="ghost" disabled={!!opWhy} onclick={() => open('move', [e.name])}><Icon name="chevron" size={16} />{tr('Przenieś')}</button>
												<button class="ghost red" disabled={!!trashWhy} onclick={() => open('trash', [e.name])}><Icon name="trash" size={16} />{tr('Do kosza')}</button>
												{#if opWhy ?? trashWhy}<p class="xs mute">{tr(opWhy ?? trashWhy)}</p>{/if}
											{/if}
										</div>
									{/if}</span>
								{#if h}<p class="hint small"><Icon name="warn" size={14} /><span>{tr(h)}</span>{#if canChange && !opWhy}<button class="ghost" onclick={() => open('rename', [e.name], `${suggestion(e.name)}.${ext(e.name)}`)}>{tr('Popraw nazwę')}</button>{/if}</p>{/if}
							</li>
						{/each}
					</ul>
					{#if rows.length > shown}<div class="row mid"><button onclick={() => (shown += 300)}>{tr(`Pokaż więcej (zostało ${rows.length - shown})`)}</button></div>{/if}
					{#if list.truncated}<p class="small mute">{tr('Pokazano pierwsze 3000 pozycji.')}</p>{/if}
				{/if}
			{/if}
		</article>
	</section>
{/if}

{#if adding}<AddDialog files={adding} {roots} dir={data.dir ?? ''} max={data.uploadMax ?? Infinity} {adv} onclose={() => (adding = null)} />{/if}
{#if at != null && files[at]}<Viewer dir={data.dir} {files} {subs} bind:at able={data.canView} onclose={() => (at = null)} />{/if}

{#snippet progress()}
	{#if cur?.kind === 'media'}<p class="small notice"><Icon name="warn" size={14} /><span>{tr('Jeśli serwer już zna ten plik, potraktuje go jak nowy. Postęp oglądania zostanie przy starej nazwie, dopóki administrator nie połączy ich na stronie serwera.')}</span></p>{/if}
{/snippet}
{#if ask}
	<dialog class="ask" bind:this={dlg} aria-labelledby="ask-t" onclose={() => (ask = null)} onclick={(e) => { if (e.target === dlg && !busy) dlg?.close(); }}>
		<form method="POST" action="?/{ask.what}" use:enhance={sent}>
			<h2 id="ask-t">{tr(`${ASK[ask.what][0]}?`)}</h2>
			{#if ask.what === 'mkdir'}
				<input type="hidden" name="dir" value={data.dir} />
				<label>{tr('Nazwa folderu')}<input name="name" bind:value={newName} required maxlength="200" /></label>
			{:else}
				{#each ask.names as n}<input type="hidden" name="path" value={`${data.dir}/${n}`} />{/each}
				{#if ask.what === 'rename'}
					<p>{tr(`Nowa nazwa dla ${things(ask.names)}.`)}</p>
					<label>{tr('Nowa nazwa')}<input name="name" bind:value={newName} required maxlength="250" /></label>
					{@render progress()}
				{:else if ask.what === 'move'}
					<p>{tr(`Dokąd przenieść ${things(ask.names)}?`)}</p>
					<input type="hidden" name="to" value={to} />
					<FolderPicker roots={roots.filter((r) => r.exists && r.kind !== 'backup')} bind:value={to} hide={ask.names.map((/** @type {string} */ n) => `${data.dir}/${n}`)} />
					{#if blocked}<p class="small mute">{tr(blocked)}</p>{/if}
					{@render progress()}
				{:else}
					<input type="hidden" name="kind" value={cur?.kind ?? ''} />
					<p>{tr(`${things(ask.names)}: trafi do kosza. Niczego nie kasuję, możesz to przywrócić w zakładce Kosz.`)}</p>
					{#if guarded}
						<p>{tr('Serwer przestanie to pokazywać w aplikacjach.')}</p>
						<label class="chk"><input type="checkbox" name="confirm" value="tak" required />{tr('Tak, chcę przenieść to z biblioteki do kosza.')}</label>
					{/if}
				{/if}
			{/if}
			{#if needsCode}<SecondCheck bind:code bind:ready={codeReady} bind:busy={checking} disabled={busy} />{/if}
			<div class="row end">
				<button type="button" onclick={() => dlg?.close()} disabled={busy}>{tr('Anuluj')}</button>
				<button class={ask.what === 'trash' ? 'danger' : 'primary'} disabled={busy || checking || !!blocked || (needsCode && !codeReady)}>{#if busy}<Icon name="spinner" size={16} class="spin" />{/if}{tr(ASK[ask.what][1])}</button>
			</div>
		</form>
	</dialog>
{/if}

<style>
	.section > header { justify-content: space-between; flex-wrap: nowrap; }
	.card { margin-top: 14px; }
	.notice, .wait, .why { display: flex; gap: 8px; align-items: center; }
	.dropzone { display: grid; justify-items: center; gap: 6px; padding: 26px 16px; text-align: center; border: 2px dashed var(--gold-dim); border-radius: var(--radius-lg); background: var(--surface); transition: background 0.15s, border-color 0.15s; }
	.dropzone.over { border-color: var(--gold); background: var(--gold-soft); }
	.dropzone h2 { font-size: var(--t-lg); }
	.big { width: 54px; height: 54px; display: grid; place-items: center; border-radius: var(--radius-lg); background: var(--gold-soft); color: var(--gold-ink); }
	.mid { justify-content: center; margin-top: 8px; }
	.phone { display: none; }
	.places { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
	.places .btn, .places button { background: transparent; border-color: var(--line); min-height: 44px; }
	.places .on { border-color: var(--gold); background: var(--gold-soft); color: var(--gold-ink); }
	.tools { display: flex; gap: 8px; align-items: center; }
	.tools input { flex: 1; margin: 0; }
	.sort { display: flex; gap: 6px; align-items: center; margin: 0; }
	.sort select { width: auto; }
	.crumbs { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 12px 0 8px; font-size: var(--t-sm); }
	.crumbs a:not(.btn) { padding: 10px 2px; }
	.crumbs a[aria-current] { color: var(--ink); font-weight: 600; text-decoration: none; }
	.path { margin-left: auto; }
	.bulk { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; padding: 10px 14px; margin-bottom: 8px; border-radius: var(--radius); background: var(--gold-soft); position: sticky; top: 70px; z-index: 5; backdrop-filter: blur(12px); }
	.bulk .row { margin-left: auto; gap: 8px; }
	.list { list-style: none; margin: 0; padding: 0; }
	.list li { display: flex; flex-wrap: wrap; align-items: center; gap: 0 10px; border-top: 1px solid var(--line); padding: 2px 0; }
	.list li:hover { background: color-mix(in srgb, var(--surface-2) 60%, transparent); }
	.list li.sel { background: var(--gold-soft); }
	.tick { margin: 0; width: 44px; height: 44px; display: grid; place-items: center; cursor: pointer; flex: none; }
	.open { all: unset; box-sizing: border-box; flex: 1 1 0; min-width: 0; display: flex; gap: 12px; align-items: center; padding: 8px 4px; color: var(--ink); }
	a.open, button.open { cursor: pointer; }
	.open:focus-visible { outline: 2px solid var(--gold); outline-offset: -2px; border-radius: 4px; }
	a.open:hover b, button.open:hover b { color: var(--gold-ink); }
	.ic { flex: none; width: 40px; height: 40px; border-radius: var(--radius); display: grid; place-items: center; background: var(--surface-3); color: var(--ink-2); }
	.ic.gold { background: var(--gold-soft); color: var(--gold-ink); }
	.main { display: grid; min-width: 0; flex: 1; }
	.main b { font-weight: 600; font-size: var(--t-sm); overflow-wrap: anywhere; }
	.main span { overflow-wrap: anywhere; }
	.onphone { display: none; }
	.col { flex: 0 0 110px; text-align: right; }
	.mw { position: relative; flex: none; }
	.menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 15; min-width: 220px; padding: 6px; display: grid; border: 1px solid var(--line-strong); border-radius: var(--radius); background: var(--surface-2); box-shadow: var(--shadow-pop); }
	.menu.up { top: auto; bottom: calc(100% + 4px); }
	.menu .btn, .menu button { width: 100%; min-height: 44px; justify-content: flex-start; }
	.menu .red { color: var(--bad-ink); }
	.menu p { padding: 4px 10px; max-width: 220px; }
	.hint { flex: 1 0 100%; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 0; padding: 0 0 6px 106px; color: var(--warn-ink); }
	.empty { display: grid; justify-items: center; gap: 8px; padding: 32px; color: var(--ink-3); }
	.ask { width: min(560px, calc(100vw - 24px)); padding: 22px; border: 1px solid var(--line-strong); border-radius: var(--radius-lg); background: var(--surface); color: var(--ink); box-shadow: var(--shadow-pop); }
	.ask::backdrop { background: rgba(0, 0, 0, 0.55); }
	.ask h2 { font-size: var(--t-lg); margin-bottom: 8px; }
	.chk { display: flex; gap: 8px; align-items: center; }
	.end { justify-content: flex-end; margin-top: 18px; gap: 8px; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
	@media (max-width: 900px) {
		.col { display: none; }
		.onphone { display: inline; }
		.tools { flex-wrap: wrap; }
		.tools input { flex: 1 0 100%; }
		.sort { flex: 1; }
		.sort select { width: 100%; }
		.hint { padding-left: 54px; }
		.list li { gap: 0 4px; }
		.bulk { top: 62px; }
	}
	@media (max-width: 700px) { .desk { display: none; } .phone { display: block; } }
</style>
