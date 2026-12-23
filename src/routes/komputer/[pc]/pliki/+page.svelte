<!-- Files of this computer: places on the left, the folder on the right. Drop files on it to send them. -->
<script>
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto, invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import { dateLocale, useTr } from '#lib/i18n.js';
	import { bytes, plural } from '#lib/format.js';
	import { kindOf } from '#lib/file-kinds.js';
	import { toast } from '#lib/toast.svelte.js';
	import { enqueue, findLeft, resumeKnown, up } from '#lib/uploads.svelte.js';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PcGate from '#lib/components/PcGate.svelte';
	import SecondCheck from '#lib/components/SecondCheck.svelte';
	import Uploads from '#lib/components/Uploads.svelte';
	import Viewer from './Viewer.svelte';
	/** @type {{ data: any }} */
	let { data } = $props();
	const tr = useTr();
	const base = $derived(`/komputer/${page.params.pc}/pliki`);
	const href = (/** @type {string} */ p) => `${base}?p=${encodeURIComponent(p)}`;
	const win = $derived(/^[A-Za-z]:/.test(data.dir));
	const sep = $derived(win ? '\\' : '/');
	const join = (/** @type {string} */ d, /** @type {string} */ n) => (d.endsWith(sep) ? d : d + sep) + n;
	const list = $derived(data.list);

	const crumbs = $derived.by(() => {
		const parts = data.dir.split(sep).filter(Boolean);
		let p = win ? '' : '/';
		const out = win ? [] : [{ label: '/', path: '/' }];
		for (const x of parts) {
			p = p ? join(p, x) : x + sep;
			out.push({ label: x, path: p });
		}
		return out;
	});

	const SORTS = /** @type {const} */ ([['name', 'Nazwa'], ['new', 'Najnowsze'], ['big', 'Największe']]);
	let sort = $state('name');
	let hidden = $state(false);
	let q = $state('');
	/** What was found below this folder; null = the folder itself is shown. */
	let hits = $state(/** @type {{ found: any[], cut: boolean }|null} */ (null));
	let looking = $state(false);
	let shown = $state(300);
	const rows = $derived.by(() => {
		const by = /** @type {Record<string, (a: any, b: any) => number>} */ ({ name: () => 0, new: (a, b) => b.mtime - a.mtime, big: (a, b) => b.size - a.size })[sort];
		const all = hits ? hits.found.map((f) => ({ ...f, path: join(f.in, f.name) })) : (list?.rows ?? []).filter((/** @type {any} */ r) => hidden || !r.hidden).map((/** @type {any} */ r) => ({ ...r, path: join(data.dir, r.name) }));
		return all.sort((/** @type {any} */ a, /** @type {any} */ b) => (sort === 'new' ? 0 : Number(b.dir) - Number(a.dir)) || by(a, b) || a.name.localeCompare(b.name, 'pl', { numeric: true }));
	});
	const secret = $derived((list?.rows ?? []).filter((/** @type {any} */ r) => r.hidden).length);
	const KIND = /** @type {Record<string, string>} */ ({ video: 'film', image: 'image', audio: 'music', text: 'text', other: 'file' });
	const date = (/** @type {number} */ t) => (t ? new Date(t).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

	/** @type {string[]} */
	let picked = $state([]);
	const chosen = $derived(rows.filter((/** @type {any} */ r) => picked.includes(r.path)));
	const all = $derived(rows.length > 0 && chosen.length === rows.length);
	const dir = $derived(data.dir);
	$effect(() => {
		dir;
		picked = []; hits = null; q = ''; shown = 300; at = null;
	});
	const files = $derived(rows.filter((/** @type {any} */ r) => !r.dir && !r.locked));
	let at = $state(/** @type {number|null} */ (null));

	async function find() {
		if (!q.trim()) return (hits = null);
		looking = true;
		const r = await fetch(`${base}/szukaj?dir=${encodeURIComponent(dir)}&q=${encodeURIComponent(q)}`).catch(() => null);
		looking = false;
		if (r?.status === 423) return again();
		const j = await r?.json().catch(() => null);
		if (!r?.ok) return toast('bad', j?.message ?? 'Szukanie się nie udało. Spróbuj jeszcze raz.');
		picked = [];
		hits = j;
	}
	const again = () => invalidate('app:pc');

	const zipUrl = (/** @type {any[]} */ l) => `${base}/pobierz?${l.length > 1 || l[0]?.dir ? 'z=1&' : ''}${l.map((r) => `p=${encodeURIComponent(r.path)}`).join('&')}`;
	/** Too many names for one address: take the folder instead. */
	const tooMany = $derived(zipUrl(chosen).length > 12000);

	// ---- sending ----
	/** @type {HTMLInputElement|undefined} */
	let pickFiles = $state();
	/** @type {HTMLInputElement|undefined} */
	let pickFolder = $state();
	let over = $state(false);
	/** Files whose names are taken: { files, taken }. */
	let clash = $state.raw(/** @type {{ files: { path: string, file: File }[], taken: Set<string> }|null} */ (null));
	/** @type {HTMLDialogElement|undefined} */
	let clashDlg = $state();
	let how = $state('both');
	/** @param {{ path: string, file: File }[]} l */
	async function offer(l) {
		const rest = resumeKnown(l, base);
		if (!rest.length) return l.length ? undefined : toast('info', 'Ten folder jest pusty.');
		const r = await fetch(`${base}/wyslij?dir=${encodeURIComponent(dir)}&taken=1`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rest.map((f) => f.path)) }).catch(() => null);
		if (r?.status === 423) return again();
		const j = await r?.json().catch(() => null);
		if (!j?.taken) return toast('bad', j?.message ?? 'Panel nie odpowiedział. Spróbuj jeszcze raz.');
		if (!j.taken.length) return start(rest, new Set(), 'both');
		clash = { files: rest, taken: new Set(j.taken) };
		how = 'both';
		await tick();
		clashDlg?.showModal();
	}
	/** @param {{ path: string, file: File }[]} l @param {Set<string>} taken @param {string} what */
	function start(l, taken, what) {
		enqueue(l.filter((f) => what !== 'skip' || !taken.has(f.path)).map((f) => {
			const parts = f.path.split('/'), name = /** @type {string} */ (parts.pop());
			return { title: f.path, library: null, root: dir, sub: parts.join('/'), name, file: f.file, base, over: what === 'over' && taken.has(f.path) };
		}));
	}
	/** @param {Event & { currentTarget: HTMLInputElement }} e */
	function picks(e) {
		const l = [...(e.currentTarget.files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
		e.currentTarget.value = '';
		if (l.length) offer(l);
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
	const withFiles = (/** @type {DragEvent} */ e) => !!list && !!e.dataTransfer?.types.includes('Files');
	/** @param {DragEvent} e */
	async function dropped(e) {
		if (!withFiles(e)) return;
		e.preventDefault();
		over = false;
		const entries = [...(e.dataTransfer?.items ?? [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
		const plain = [...(e.dataTransfer?.files ?? [])];
		offer(entries.length ? (await Promise.all(entries.map(walk))).flat() : plain.map((file) => ({ path: file.name, file })));
	}
	onMount(findLeft);
	let known = up.finished;
	$effect(() => {
		if (up.finished === known) return;
		known = up.finished;
		again();
	});

	// ---- changes ----
	let ask = $state(/** @type {{ what: 'mkdir'|'rename'|'move'|'trash'|'destroy', rows: any[] }|null} */ (null));
	/** @type {HTMLDialogElement|undefined} */
	let dlg = $state();
	let busy = $state(false), name = $state(''), code = $state(''), ready = $state(false), asking = $state(false);
	let to = $state(/** @type {{ path: string, parent: string|null, dirs: string[] }|null} */ (null));
	const ASK = /** @type {Record<string, { title: string, go: string, text?: string }>} */ ({
		mkdir: { title: 'Nowy folder', go: 'Utwórz' }, rename: { title: 'Zmień nazwę', go: 'Zmień nazwę' }, move: { title: 'Przenieś', go: 'Przenieś tutaj' },
		trash: { title: 'Przenieść do Kosza?', go: 'Do Kosza', text: 'Zniknie z tego folderu, ale możesz to przywrócić z Kosza na pulpicie komputera. Miejsce na dysku zwolni się dopiero po opróżnieniu Kosza.' },
		destroy: { title: 'Usunąć na zawsze?', go: 'Usuń na zawsze', text: 'Tego nie da się cofnąć. Pliki nie trafią do Kosza i panel ich nie odzyska.' }
	});
	const things = (/** @type {any[]} */ l) => (l.length === 1 ? `„${l[0].name}”` : `${l.length} ${plural(l.length, 'rzecz', 'rzeczy', 'rzeczy')}`);
	/** @param {'mkdir'|'rename'|'move'|'trash'|'destroy'} what @param {any[]} l */
	async function open(what, l) {
		ask = { what, rows: l };
		name = what === 'rename' ? l[0].name : '';
		code = '';
		if (what === 'move') await folder(dir);
		await tick();
		dlg?.showModal();
	}
	/** @param {string} p */
	async function folder(p) {
		const r = await fetch(`${base}/lista?p=${encodeURIComponent(p)}`).catch(() => null);
		const j = await r?.json().catch(() => null);
		if (r?.ok) to = j;
		else toast('bad', j?.message ?? 'Panel nie odpowiedział. Spróbuj jeszcze raz.');
	}
	const sent = () => {
		busy = true;
		return async (/** @type {{ result: any }} */ { result }) => {
			busy = false;
			code = '';
			const d = result.data ?? {};
			if (result.type === 'success') {
				dlg?.close();
				picked = [];
				if (hits) find();
				toast('ok', d.actOk ?? 'Gotowe');
			} else if (d.forever && ask?.what === 'trash') ask = { what: 'destroy', rows: ask.rows };
			else if (result.type === 'error' && result.status === 423) dlg?.close();
			if (result.type !== 'success') toast('bad', d.actError ?? result.error?.message ?? 'Nie udało się. Sprawdź połączenie i spróbuj ponownie.');
			await again();
		};
	};
</script>

<svelte:head><title>{tr(`Pliki · ${data.pc.name} · LisekMovie Panel`)}</title></svelte:head>
<svelte:window
	ondragover={(e) => { if (withFiles(e)) { e.preventDefault(); over = true; } }}
	ondragleave={(e) => { if (!e.relatedTarget) over = false; }}
	ondrop={dropped} />

<section class="section">
	<header><h1>{tr("Pliki")}</h1><Help text="Pliki tego komputera. Możesz je otwierać, pobierać, wysyłać i porządkować. Usuwanie idzie do Kosza. Folderów Windows panel nie zmienia." /></header>
	{#if !data.gate.open}
		<PcGate gate={data.gate} what="Otwórz pliki" icon="folder" />
	{:else}
		<div class="files">
			<nav class="card places" aria-label={tr('Miejsca')}>
				{#each data.places as p}<a href={href(p.path)} class:on={p.path === data.dir} aria-current={p.path === data.dir ? 'page' : undefined}><Icon name={p.icon} size={17} /><span>{tr(p.label)}{#if p.free != null}<small>{tr(`wolne ${bytes(p.free)}`)}</small>{/if}</span></a>{/each}
			</nav>
			<div class="card box" class:over>
				<div class="bar1">
					<ol class="crumbs">{#each crumbs as c, i}<li>{#if i === crumbs.length - 1}<b aria-current="page">{c.label}</b>{:else}<a href={href(c.path)}>{c.label}</a><Icon name="chevron" size={14} />{/if}</li>{/each}</ol>
					<span class="acts">
						<button disabled={!list} onclick={() => open('mkdir', [])}><Icon name="plus" size={16} />{tr('Nowy folder')}</button>
						<button disabled={!list} onclick={() => pickFolder?.click()}><Icon name="folder" size={16} />{tr('Wyślij folder')}</button>
						<button class="primary" disabled={!list} onclick={() => pickFiles?.click()}><Icon name="upload" size={16} />{tr('Wyślij pliki')}</button>
					</span>
				</div>
				<div class="bar2">
					<form class="find" role="search" onsubmit={(e) => { e.preventDefault(); find(); }}>
						<input type="search" bind:value={q} aria-label={tr('Szukaj w tym folderze i głębiej')} placeholder={tr('Szukaj w tym folderze i głębiej')} oninput={() => { if (!q) hits = null; }} />
						<button disabled={looking || !list}><Icon name={looking ? 'spinner' : 'search'} size={16} class={looking ? 'spin' : ''} />{tr('Szukaj')}</button>
					</form>
					<div class="seg" role="group" aria-label={tr('Sortuj')}>{#each SORTS as [k, l]}<button class:on={sort === k} aria-pressed={sort === k} onclick={() => (sort = k)}>{tr(l)}</button>{/each}</div>
				</div>
				{#if chosen.length}
					<div class="sel" role="toolbar" aria-label={tr('Zaznaczone')}>
						<b>{tr(`Zaznaczono: ${chosen.length}`)}</b><span class="mute small">{bytes(chosen.reduce((/** @type {number} */ n, /** @type {any} */ r) => n + r.size, 0))}</span><span class="grow"></span>
						{#if tooMany}<span class="small mute">{tr('Tylu rzeczy naraz nie da się pobrać. Pobierz cały folder.')}</span>{:else}<a class="btn" href={zipUrl(chosen)} download><Icon name="download" size={16} />{tr('Pobierz')}</a>{/if}
						{#if chosen.length === 1}<button onclick={() => open('rename', chosen)}><Icon name="pencil" size={16} />{tr('Zmień nazwę')}</button>{/if}
						<button onclick={() => open('move', chosen)}><Icon name="folder" size={16} />{tr('Przenieś')}</button>
						<button class="danger" onclick={() => open('trash', chosen)}><Icon name="trash" size={16} />{tr('Do Kosza')}</button>
						<button class="ghost icon" aria-label={tr('Odznacz')} onclick={() => (picked = [])}><Icon name="x" size={16} /></button>
					</div>
				{/if}
				{#if hits}<p class="small mute note">{tr(`Znaleziono: ${hits.found.length}`)}{#if hits.cut} · {tr('Pokazuję pierwsze wyniki. Wejdź głębiej albo wpisz dokładniejszą nazwę.')}{/if} <button class="ghost small" onclick={() => { hits = null; q = ''; }}>{tr('Wróć do folderu')}</button></p>{/if}
				{#if data.error}
					<div class="empty" role="alert"><Icon name="warn" size={26} /><p>{tr(data.error)}</p>{#if crumbs.length > 1}<a class="btn" href={href(crumbs[crumbs.length - 2].path)}>{tr('Folder wyżej')}</a>{/if}</div>
				{:else if !rows.length}
					<div class="empty"><Icon name="folder" size={26} /><p>{tr(hits ? 'Nic takiego tu nie ma.' : 'Ten folder jest pusty. Przeciągnij tu pliki, żeby je wysłać.')}</p></div>
				{:else}
					<table>
						<thead><tr><th class="c"><input type="checkbox" checked={all} indeterminate={chosen.length > 0 && !all} aria-label={tr('Zaznacz wszystko')} onchange={() => (picked = all ? [] : rows.map((/** @type {any} */ r) => r.path))} /></th><th>{tr('Nazwa')}</th><th class="r">{tr('Rozmiar')}</th><th class="d">{tr('Zmieniono')}</th></tr></thead>
						<tbody>
							{#each rows.slice(0, shown) as r (r.path)}
								<tr class:on={picked.includes(r.path)} class:dim={r.hidden}>
									<td class="c"><input type="checkbox" value={r.path} bind:group={picked} aria-label={tr(`Zaznacz: ${r.name}`)} /></td>
									<td class="n">
										{#if r.dir}<a href={href(r.path)}><Icon name="folder" size={18} class="fold" /><span>{r.name}{#if hits}<small>{r.in}</small>{/if}</span></a>
										{:else}<button class="link" disabled={r.locked} onclick={() => (at = files.findIndex((/** @type {any} */ f) => f.path === r.path))}><Icon name={r.locked ? 'lock' : KIND[kindOf(r.name)]} size={18} /><span>{r.name}{#if hits}<small>{r.in}</small>{/if}</span></button>{/if}
									</td>
									<td class="r num">{r.dir ? '' : bytes(r.size)}</td>
									<td class="d num">{date(r.mtime)}</td>
								</tr>
							{/each}
						</tbody>
					</table>
					{#if rows.length > shown}<button class="more" onclick={() => (shown += 500)}>{tr(`Pokaż więcej (${rows.length - shown})`)}</button>{/if}
				{/if}
				<footer class="small mute">
					{#if secret && !hits}<label><input type="checkbox" bind:checked={hidden} />{tr(`Pokaż ukryte (${secret})`)}</label>{/if}
					{#if list?.more}<span>{tr(`Folder jest ogromny, brakuje na liście: ${list.more}. Użyj szukania.`)}</span>{/if}
					<span class="grow"></span>
					{#if list?.free != null}<span>{tr(`Wolne na tym dysku: ${bytes(list.free)}`)}</span>{/if}
				</footer>
				{#if over}<div class="drop"><Icon name="upload" size={32} /><b>{tr('Upuść, żeby wysłać do tego folderu')}</b></div>{/if}
			</div>
		</div>
	{/if}
	<Uploads pick={() => pickFiles?.click()} />
</section>
<input bind:this={pickFiles} type="file" multiple hidden onchange={picks} />
<input bind:this={pickFolder} type="file" webkitdirectory hidden onchange={picks} />

{#if at != null && files[at]}
	<Viewer {base} file={files[at]} prev={at > 0 ? () => (at = Number(at) - 1) : undefined} next={at < files.length - 1 ? () => (at = Number(at) + 1) : undefined} onclose={() => (at = null)} />
{/if}

<dialog bind:this={dlg} aria-labelledby="ask-t" class:danger={ask?.what === 'trash' || ask?.what === 'destroy'} onclose={() => (ask = null)}>
	{#if ask}
		{@const a = ASK[ask.what]}
		<form method="POST" action="?/{ask.what}" use:enhance={sent}>
			<h2 id="ask-t">{tr(a.title)}</h2>
			<input type="hidden" name="dir" value={dir} />
			{#each ask.rows as r}<input type="hidden" name="path" value={r.path} /><input type="hidden" name="name" value={r.name} />{/each}
			{#if ask.rows.length && ask.what !== 'rename'}<p><b class="what">{tr(things(ask.rows))}</b></p>{/if}
			{#if a.text}<p>{tr(a.text)}</p>{/if}
			{#if ask.what === 'mkdir'}<label>{tr('Nazwa folderu')}<input name="name" bind:value={name} required maxlength="200" autocomplete="off" /></label>
			{:else if ask.what === 'rename'}<label>{tr('Nowa nazwa')}<input name="to" bind:value={name} required maxlength="200" autocomplete="off" spellcheck="false" /></label>
			{:else if ask.what === 'move' && to}
				<input type="hidden" name="to" value={to.path} />
				<p class="mono small where">{to.path}</p>
				<div class="tree">
					{#if to.parent}<button type="button" onclick={() => folder(to?.parent ?? '')}><Icon name="undo" size={16} />{tr('Folder wyżej')}</button>
					{:else}{#each data.places.filter((/** @type {any} */ p) => p.icon === 'disk' && p.path !== to?.path) as p}<button type="button" onclick={() => folder(p.path)}><Icon name="disk" size={16} />{tr(p.label)}</button>{/each}{/if}
					{#each to.dirs as d}<button type="button" onclick={() => folder(join(to?.path ?? '', d))}><Icon name="folder" size={16} />{d}</button>{/each}
				</div>
			{:else if ask.what === 'destroy'}<SecondCheck bind:code bind:ready bind:busy={asking} />{/if}
			<div class="row"><button type="button" onclick={() => dlg?.close()}>{tr('Anuluj')}</button><button class={ask.what === 'trash' || ask.what === 'destroy' ? 'danger' : 'primary'} disabled={busy || asking || (ask.what === 'destroy' && !ready) || (ask.what === 'move' && to?.path === dir && !hits) || (ask.what === 'rename' && name === ask.rows[0]?.name)}>{#if busy}<Icon name="spinner" size={16} class="spin" />{/if}{tr(a.go)}</button></div>
		</form>
	{/if}
</dialog>

<dialog bind:this={clashDlg} aria-labelledby="cl-t" onclose={() => (clash = null)}>
	{#if clash}
		<form method="dialog" onsubmit={() => { if (clash) start(clash.files, clash.taken, how); }}>
			<h2 id="cl-t">{tr('Te nazwy już tu są')}</h2>
			<ul class="names">{#each [...clash.taken].slice(0, 6) as n}<li>{n}</li>{/each}{#if clash.taken.size > 6}<li class="mute">{tr(`i jeszcze ${clash.taken.size - 6}`)}</li>{/if}</ul>
			<label class="opt"><input type="radio" bind:group={how} value="both" /><span><b>{tr('Zachowaj oba')}</b><small>{tr('Nowy plik dostanie dopisek (2). Nic nie zginie.')}</small></span></label>
			<label class="opt"><input type="radio" bind:group={how} value="skip" /><span><b>{tr('Pomiń je')}</b><small>{tr('Zostaną stare pliki, nowe się nie wyślą.')}</small></span></label>
			<label class="opt"><input type="radio" bind:group={how} value="over" /><span><b>{tr('Zastąp stare nowymi')}</b><small>{tr('Uwaga: starych plików nie da się odzyskać. Nie trafią do Kosza.')}</small></span></label>
			<div class="row"><button type="button" onclick={() => clashDlg?.close()}>{tr('Anuluj')}</button><button class={how === 'over' ? 'danger' : 'primary'}>{tr(how === 'over' ? 'Wyślij i zastąp' : 'Wyślij')}</button></div>
		</form>
	{/if}
</dialog>

<style>
	.files { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 14px; align-items: stretch; }
	.places { display: flex; flex-direction: column; gap: 2px; padding: 8px; }
	.places a { display: flex; gap: 10px; align-items: center; min-height: 44px; padding: 6px 10px; border-radius: var(--radius-sm); color: var(--ink-2); text-decoration: none; font-size: var(--t-sm); }
	.places a:hover { background: var(--surface-2); }
	.places a.on { background: var(--gold-soft); color: var(--gold-ink); font-weight: 600; }
	.places small { display: block; color: var(--ink-3); font-weight: 400; }
	.box { position: relative; display: flex; flex-direction: column; gap: 10px; min-width: 0; min-height: 460px; padding: 14px; }
	.box.over { border-color: var(--gold); }
	.bar1, .bar2 { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; justify-content: space-between; }
	.crumbs { list-style: none; display: flex; flex-wrap: wrap; gap: 4px; margin: 0; padding: 0; }
	.crumbs li { display: flex; gap: 4px; align-items: center; min-height: 32px; overflow-wrap: anywhere; }
	.crumbs :global(.ico) { color: var(--ink-3); }
	.acts { display: flex; flex-wrap: wrap; gap: 8px; }
	.find { display: flex; gap: 8px; flex: 1 1 260px; max-width: 480px; }
	.find input { flex: 1; min-width: 0; }
	.seg { display: inline-flex; gap: 2px; padding: 3px; border-radius: var(--radius-sm); background: var(--surface-2); border: 1px solid var(--line); }
	.seg button { min-height: 34px; padding: 0 12px; background: transparent; border-color: transparent; font-size: var(--t-xs); }
	.seg button.on { background: var(--surface); border-color: var(--line-strong); color: var(--gold-ink); }
	.sel { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 8px 12px; border-radius: var(--radius-sm); background: var(--gold-soft); }
	.grow { flex: 1; }
	.note { margin: 0; }
	table { width: 100%; border-collapse: collapse; table-layout: fixed; }
	th { text-align: left; font-size: var(--t-xs); color: var(--ink-3); font-weight: 600; padding: 6px 8px; }
	td { border-top: 1px solid var(--line); padding: 0 8px; font-size: var(--t-sm); height: 44px; }
	tr.on td { background: var(--gold-soft); }
	tr.dim { opacity: 0.65; }
	.c { width: 40px; }
	.c input { width: 18px; height: 18px; min-height: 0; margin: 0; vertical-align: middle; accent-color: var(--gold); }
	.r { width: 110px; text-align: right; white-space: nowrap; }
	.d { width: 190px; color: var(--ink-3); white-space: nowrap; padding-left: 20px; }
	.n a, .n .link { display: flex; gap: 10px; align-items: center; width: 100%; min-height: 44px; padding: 4px 0; background: none; border: 0; color: var(--ink); text-align: left; text-decoration: none; font-weight: 450; justify-content: flex-start; white-space: normal; }
	.n a:hover span, .n .link:hover:not(:disabled) span { text-decoration: underline; }
	.n span { min-width: 0; overflow-wrap: anywhere; }
	.n small { display: block; color: var(--ink-3); }
	.n :global(.ico) { color: var(--ink-3); }
	.n :global(.fold) { color: var(--gold-ink); }
	.more { align-self: center; }
	.empty { flex: 1; display: grid; gap: 10px; place-content: center; justify-items: center; text-align: center; color: var(--ink-3); padding: 40px 16px; }
	.empty p { margin: 0; max-width: 420px; }
	footer { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin-top: auto; }
	footer label { display: inline-flex; gap: 8px; align-items: center; margin: 0; font-weight: 400; }
	footer input { width: 16px; height: 16px; min-height: 0; }
	.drop { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 10px; border-radius: inherit; background: color-mix(in srgb, var(--surface) 90%, transparent); color: var(--gold-ink); pointer-events: none; }
	dialog { border: 1px solid var(--line-strong); border-radius: var(--radius-lg); background: var(--surface); color: var(--ink); padding: 22px; width: min(520px, calc(100vw - 24px)); box-shadow: var(--shadow-pop); }
	dialog.danger { border-color: var(--danger-line); }
	dialog::backdrop { background: rgba(0, 0, 0, 0.55); }
	dialog h2 { margin: 0 0 10px; }
	dialog label:not(.opt) { display: grid; gap: 6px; }
	.what { overflow-wrap: anywhere; }
	.where { padding: 8px 10px; background: var(--surface-2); border-radius: var(--radius-sm); overflow-wrap: anywhere; }
	.tree { display: grid; max-height: 280px; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius-sm); }
	.tree button { justify-content: flex-start; min-height: 42px; border: 0; border-radius: 0; background: none; font-weight: 450; }
	.tree button + button { border-top: 1px solid var(--line); }
	.names { max-height: 160px; overflow: auto; padding-left: 20px; overflow-wrap: anywhere; }
	.opt { display: flex; gap: 12px; align-items: flex-start; padding: 10px 0; }
	.opt input { width: 18px; height: 18px; min-height: 0; margin: 3px 0 0; flex: none; }
	.opt small { display: block; color: var(--ink-3); font-weight: 400; }
	dialog .row { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
	@media (max-width: 900px) { .files { grid-template-columns: minmax(0, 1fr); } .places { flex-direction: row; overflow-x: auto; } .places a { flex: none; } }
	@media (max-width: 640px) { .d { display: none; } .r { width: 84px; } .acts { width: 100%; } .acts button { flex: 1; } }
</style>
