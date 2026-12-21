<script>
	import MachineFacts from '#lib/components/MachineFacts.svelte';
	import { getContext } from 'svelte';
	const modern = /** @type {() => boolean} */ (getContext('machineLayout'));

	import { useTr, dateLocale } from '#lib/i18n.js';
	import { invalidateAll } from '$app/navigation';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import Status from '#lib/components/Status.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { later } from '#lib/later.svelte.js';
	import { bytes } from '#lib/format.js';
	import { canDo, roleBlock } from '#lib/roles.js';
	import { toast } from '#lib/toast.svelte.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const adv = $derived(data.mode === 'advanced');
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const L = later(() => data.list);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const T = later(() => data.trash);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const S = later(() => data.scans);
	/** Library scans of the folder's library (or all, outside libraries). */
	const scans = $derived((/** @type {any} */ (S.value)?.jobs ?? []).filter((/** @type {any} */ j) => cur?.kind !== 'media' || j.library === cur.label).slice(0, 3));
	const scanning = $derived(scans.some((/** @type {any} */ j) => j.status === 'queued' || j.status === 'running'));
	// While the server scans, look again every 3 seconds.
	$effect(() => {
		if (!scanning) return;
		const t = setInterval(() => invalidateAll(), 3000);
		return () => clearInterval(t);
	});
	const PHASE = /** @type {Record<string, string>} */ ({ queued: 'czeka w kolejce (do minuty)', walking: 'szuka plików', saving: 'zapisuje listę', probing: 'sprawdza pliki wideo', enriching: 'pobiera opisy i plakaty', done: 'gotowe' });
	const scanLine = (/** @type {any} */ j) =>
		j.status === 'completed'
			? `gotowe: ${j.files_found} plików${j.movies_found ? `, filmów ${j.movies_found}` : ''}${j.episodes_found ? `, odcinków ${j.episodes_found}` : ''}${j.unrecognized ? `, nierozpoznanych ${j.unrecognized}` : ''}`
			: j.status === 'failed'
				? `nie udało się: ${j.error ?? 'nieznany błąd'}`
				: `${PHASE[j.phase] ?? j.phase}${j.phase_total ? ` (${j.phase_done} z ${j.phase_total})` : ''}`;
	/** @type {any} */
	const list = $derived(/** @type {any} */ (L.value));
	/** @type {any} */
	const trash = $derived(/** @type {any} */ (T.value));
	const role = $derived(page.data.user?.role);
	const opWhy = $derived(roleBlock(role, 'operator'));
	/** @type {any[]} */
	const roots = $derived(data.roots ?? []);
	const cur = $derived(roots.filter((r) => data.dir === r.path || String(data.dir ?? '').startsWith(r.path + '/')).sort((a, b) => b.path.length - a.path.length)[0] ?? null);
	const KIND = /** @type {Record<string, [string, string]>} */ ({ media: ['biblioteka', 'film'], upload: ['wgrane', 'upload'], backup: ['kopie', 'database'], extra: ['inne', 'box'] });
	let search = $state('');
	const entries = $derived(
		(list?.entries ?? [])
			.map((/** @type {string} */ l) => {
				const [t, size, mtime, owner, mode, ...n] = l.split('\t');
				return { dir: t === 'd', link: t === 'l', size: Number(size), mtime: Number(mtime) * 1000, owner, mode, name: n.join('\t') };
			})
			.sort((/** @type {any} */ a, /** @type {any} */ b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, 'pl'))
	);
	const crumbs = $derived.by(() => {
		if (!cur || !data.dir) return [];
		const rel = data.dir.slice(cur.path.length).split('/').filter(Boolean);
		/** @type {{ label: string, path: string }[]} */
		const out = [{ label: cur.label, path: cur.path }];
		let p = cur.path;
		for (const part of rel) out.push({ label: part, path: (p = `${p}/${part}`) });
		return out;
	});
	const href = (/** @type {string} */ p) => `/maszyna/pliki?p=${encodeURIComponent(p)}`;
	const when = (/** @type {number} */ t) => new Date(t).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
	const guarded = $derived(cur?.kind !== 'upload');
	const trashWhy = $derived(guarded ? roleBlock(role, 'admin') : opWhy);
	const canWriteHere = $derived(cur && cur.kind !== 'backup');

	// ---- uploads: 32 MB chunks, one file after another, with progress ----
	const CHUNK = 32 * 1024 * 1024;
	/** @type {{ name: string, size: number, sent: number, state: 'wait'|'send'|'ok'|'bad', msg?: string }[]} */
	let queue = $state([]);
	let dragging = $state(false);
	let busy = $state(false);
	/** @param {FileList|File[]} files */
	async function upload(files) {
		if (!data.dir || !canWriteHere) return;
		const dir = data.dir;
		const list = [...files];
		const max = data.uploadMax ?? Infinity;
		queue = [...queue.filter((q) => q.state !== 'ok'), ...list.map((f) => ({ name: f.name, size: f.size, sent: 0, state: /** @type {const} */ ('wait') }))];
		if (busy) return;
		busy = true;
		for (const f of list) {
			const q = queue.find((x) => x.name === f.name && x.state === 'wait');
			if (!q) continue;
			if (f.size > max) { q.state = 'bad'; q.msg = `za duży (limit ${bytes(max)})`; continue; }
			if (cur?.free != null && f.size > cur.free - 1073741824) { q.state = 'bad'; q.msg = 'za mało miejsca na dysku'; continue; }
			q.state = 'send';
			const base = `/maszyna/pliki/wyslij?dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(f.name)}`;
			try {
				for (let off = 0; off < f.size || off === 0; off += CHUNK) {
					const r = await fetch(`${base}&offset=${off}`, { method: 'POST', body: f.slice(off, off + CHUNK), headers: { 'Content-Type': 'application/octet-stream' } }).then((x) => x.json());
					if (!r.ok) throw new Error(r.message || 'nie udało się');
					q.sent = Math.min(f.size, off + CHUNK);
					if (f.size === 0) break;
				}
				const d = await fetch(`${base}&done=${f.size}${cur?.kind === 'media' ? '&scan=1' : ''}`, { method: 'POST' }).then((x) => x.json());
				if (!d.ok) throw new Error(d.message || 'nie udało się');
				q.state = 'ok';
				q.msg = [d.message !== f.name ? `zapisany jako „${d.message}” (taka nazwa już była)` : '', d.scan ? `serwer odświeży bibliotekę „${d.scan}”` : ''].filter(Boolean).join(', ') || undefined;
			} catch (e) {
				q.state = 'bad';
				q.msg = /** @type {Error} */ (e).message;
				fetch(`${base}&abort=1`, { method: 'POST' }).catch(() => {});
			}
		}
		busy = false;
		const ok = queue.filter((q) => q.state === 'ok').length, bad = queue.filter((q) => q.state === 'bad').length;
		toast(bad ? 'bad' : 'ok', bad ? `Wgrano ${ok}, nie udało się: ${bad}` : `Wgrano: ${ok}`);
		invalidateAll();
	}
	/** @type {HTMLInputElement|undefined} */
	let picker = $state();
	let newName = $state('');
	/** @type {Record<string, string>} */
	const renames = $state({});
	/** @type {Record<string, string>} */
	const moves = $state({});
	const days = (/** @type {number} */ t) => Math.floor((Date.now() / 1000 - t) / 86400);
	const tr = useTr();
	const visibleEntries = $derived(!modern() || !search.trim() ? entries : entries.filter((/** @type {any} */ e) => e.name.toLowerCase().includes(search.trim().toLowerCase())));
	$effect(() => { data.dir; search = ''; });
</script>

<svelte:head><title>{tr("Pliki · Maszyna · LisekMovie Panel")}</title></svelte:head>

{#if !data.configured}
	<p class="mute section">{tr("Maszyna nie jest podłączona. Zobacz zakładkę Przegląd.")}</p>
{:else if !data.root}
	<section class="section"><p class="small notice"><Icon name="lock" size={14} /> {tr("Pliki wymagają pomocnika administratora na maszynie. Zainstaluj go raz: w folderze panelu")} <code>{tr("npm run host-setup -- --root")}</code>.</p></section>
{:else}
	<section class="section">
		<header><h1>{tr("Pliki")}</h1><Help text="Przeglądanie i porządkowanie plików na maszynie, tylko w dozwolonych folderach: foldery bibliotek (z ustawień serwera), folder na wgrane pliki i kopie bazy. „Usuń” przenosi do kosza w tym samym folderze; panel sam nigdy nic nie kasuje." /></header>
	{#if modern() && data.configured && data.root}
		<MachineFacts items={[
			['folder','Foldery',list?.entries ? entries.filter((/** @type {any} */ e)=>e.dir).length : null],
			['file','Pliki',list?.entries ? entries.filter((/** @type {any} */ e)=>!e.dir).length : null],
			['trash','Kosz',trash?.items?.length]
		]}/>
	{/if}
		{#if data.error}<Verdict compact v={{ level: 'bad', title: 'Nie udało się odczytać folderów', text: data.error }} />{/if}

		<div class="roots">
			{#each roots as r}
				<a class="rootc" class:on={cur?.path === r.path} href={href(r.path)}>
					<span class="rl"><Icon name={KIND[r.kind]?.[1] ?? 'box'} size={16} /><b>{tr(r.label)}</b><span class="small mute">{tr(KIND[r.kind]?.[0])}</span></span>
					{#if !r.exists}<span class="small badc">{tr("folder nie istnieje")}</span>
					{:else}
						<span class="small">{tr("Serwer czyta:")} {#if r.serverRead}<span class="okc">{tr("tak")}</span>{:else}<span class={r.kind === 'backup' ? '' : 'badc'}>{tr("nie")}</span>{/if}{#if r.kind === 'upload'}{tr(' · zapisuje: ')}{#if r.serverWrite}<span class="okc">{tr("tak")}</span>{:else}<span class="badc">{tr("nie")}</span>{/if}{/if}</span>
						{#if r.free != null}<span class="small mute">{tr("wolne")} {tr(bytes(r.free))}</span>{/if}
					{/if}
					{#if adv}<span class="mono small mute">{tr(r.path)}</span>{/if}
				</a>
			{/each}
		</div>

		{#if data.dir}
			<article class="card" ondragover={(e) => { if (canWriteHere && !opWhy) { e.preventDefault(); dragging = true; } }} ondragleave={() => (dragging = false)} ondrop={(e) => { e.preventDefault(); dragging = false; if (e.dataTransfer?.files?.length) upload(e.dataTransfer.files); }} class:drop={dragging}>
				<nav class="crumbs small" aria-label={tr("Ścieżka")}>
					{#each crumbs as c, i}{#if i}<Icon name="chevron" size={14} />{/if}<a href={href(c.path)} aria-current={i === crumbs.length - 1 ? 'page' : undefined}>{tr(c.label)}</a>{/each}
				</nav>
				{#if L.ready && list && !list.error}
					<p class="small">{tr("Serwer może tu czytać:")} {#if list.serverRead}<b class="okc">{tr("tak")}</b>{:else}<b class="badc">{tr("nie")}</b>{/if} {tr("· zapisywać:")} {#if list.serverWrite}<b class="okc">{tr("tak")}</b>{:else}<b>{tr("nie")}</b>{/if}
						<Help text={cur?.kind === 'media' ? 'Serwerowi wystarczy czytanie: wtedy widzi filmy. „Nie” znaczy, że serwer nie zobaczy plików z tego folderu; napraw to przyciskiem „Sprawdź uprawnienia”.' : 'W folderze na wgrane pliki serwer powinien móc czytać i zapisywać.'} /></p>
				{/if}
				{#if data.actionsEnabled && canWriteHere}
					<div class="acts">
						<input bind:this={picker} type="file" multiple hidden onchange={(e) => { const f = /** @type {HTMLInputElement} */ (e.currentTarget).files; if (f?.length) upload(f); }} />
						<button class="primary" disabled={!!opWhy || busy} onclick={() => picker?.click()}><Icon name={busy ? 'spinner' : 'upload'} size={16} class={busy ? 'spin' : ''} />{tr("Wgraj pliki")}</button>
						<Confirm action="?/mkdir" icon="plus" label="Nowy folder" fields={{ dir: data.dir }} text="Utworzy pusty folder w tym miejscu.">
							{#snippet extra()}<label class="row">{tr("Nazwa")}<input name="name" bind:value={newName} required maxlength="200" /></label>{/snippet}
						</Confirm>
						<form method="POST" action="?/permCheck" use:enhance={() => async ({ update }) => update({ reset: false, invalidateAll: false })}><input type="hidden" name="dir" value={data.dir} /><button class="ghost"><Icon name="lock" size={16} />{tr("Sprawdź uprawnienia")}</button></form>
						{#if cur?.kind === 'media'}<form method="POST" action="?/scan" use:enhance={() => async ({ update }) => update({ reset: false })}><input type="hidden" name="dir" value={data.dir} /><button class="ghost" disabled={!!opWhy || scanning} title={tr(opWhy ?? (scanning ? 'Serwer już przegląda tę bibliotekę.' : 'Serwer przejrzy bibliotekę i doda nowe pliki, tak jak przycisk „Skanuj” w panelu administratora serwera.'))}><Icon name={scanning ? 'spinner' : 'refresh'} size={16} class={scanning ? 'spin' : ''} />{tr("Odśwież bibliotekę")}</button></form>{/if}
					</div>
					<p class="small mute">{tr("Możesz też przeciągnąć pliki z komputera tutaj. Limit jednego pliku:")} {tr(bytes(data.uploadMax ?? 0))}.</p>
				{/if}
				{#if scans.length && cur?.kind === 'media'}
					<ul class="scans small" aria-live="polite">
						{#each scans as j, i}
							<li class:mute={i > 0}><Icon name={j.status === 'completed' ? 'ok' : j.status === 'failed' ? 'bad' : 'spinner'} size={14} class={j.status === 'queued' || j.status === 'running' ? 'spin' : ''} /> {tr("Odświeżanie „")}{tr(j.library)}”, {tr(new Date(j.created * 1000).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}: {tr(scanLine(j))}{#if j.status === 'running' && j.phase_total}<progress max={j.phase_total} value={j.phase_done}></progress>{/if}</li>
						{/each}
					</ul>
				{/if}
				{#if form?.perm && form.perm.dir === data.dir}
					{#if form.perm.unreadable}
						<Verdict compact v={{ level: 'warn', title: `Serwer nie może odczytać ${form.perm.unreadable} plików lub folderów`, text: `Program serwera działa jako użytkownik „${form.perm.user}”. Naprawa da mu prawo czytania${cur?.kind === 'upload' ? ' i zapisu' : ''} w tym folderze (${form.perm.acl ? 'przez listy dostępu ACL' : 'przez grupę'}). Pliki się nie zmienią.` }}>
							{#if data.actionsEnabled}<Confirm action="?/permFix" icon="wrench" label="Napraw uprawnienia" fields={{ dir: data.dir }} text="Serwer dostanie prawo czytania plików w tym folderze i podfolderach. Zawartość plików i ich właściciel się nie zmieniają." />{/if}
						</Verdict>
					{:else}
						<Verdict compact v={{ level: 'ok', title: 'Serwer może czytać wszystkie pliki tutaj' }} />
					{/if}
				{/if}
				{#if queue.length}
					<ul class="queue">
						{#each queue as q}
							<li><span class="nm">{tr(q.name)}</span><span class="small mute">{tr(bytes(q.size))}</span>
								{#if q.state === 'send'}<progress max={q.size || 1} value={q.sent}></progress><span class="small">{tr(Math.round((q.sent / (q.size || 1)) * 100))}%</span>
								{:else if q.state === 'ok'}<Status s="ok" text="wgrany" />{#if q.msg}<span class="small mute">{tr(q.msg)}</span>{/if}
								{:else if q.state === 'bad'}<Status s="bad" text={q.msg ?? 'nie udało się'} />
								{:else}<span class="small mute">{tr("czeka")}</span>{/if}
							</li>
						{/each}
					</ul>
				{/if}

				 {#if modern() && entries.length}
					<input type="search" aria-label={tr('Szukaj w folderze')} placeholder={tr('Szukaj w folderze')} bind:value={search}/>
				{/if}
				{#if !L.ready}
					<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Czytam folder…")}</p>
				{:else if list?.error}
					<Verdict compact v={{ level: 'bad', title: 'Nie udało się otworzyć folderu', text: list.error }} />
				{:else if entries.length && !visibleEntries.length}
					<p>{tr('Brak wyników')}</p>
				{:else if !entries.length}
					<p class="mute">{tr("Folder jest pusty.")}</p>
				{:else}
					<div class="card flat tbl">
						<table class="stack">
							<thead><tr><th>{tr("Nazwa")}</th><th class="num">{tr("Rozmiar")}</th><th>{tr("Zmieniony")}</th>{#if adv}<th>{tr("Właściciel")}</th>{/if}<th><span class="sr">{tr("Akcje")}</span></th></tr></thead>
							<tbody>
								{#each visibleEntries as e (e.name)}
									{@const p = `${data.dir}/${e.name}`}
									<tr>
										<td data-l="Nazwa">{#if e.dir}<a class="nm" href={href(p)}><Icon name="folder" size={15} />{tr(e.name)}</a>{:else}<span class="nm"><Icon name={e.link ? 'link' : /\.(mkv|mp4|avi|m4v|webm|mov|ts)$/i.test(e.name) ? 'film' : 'file'} size={15} />{tr(e.name)}</span>{/if}</td>
										<td data-l="Rozmiar" class="num small">{tr(e.dir ? '' : bytes(e.size))}</td>
										<td data-l="Zmieniony" class="small">{tr(when(e.mtime))}</td>
										{#if adv}<td data-l="Właściciel" class="mono small mute">{tr(e.owner)} {tr(e.mode)}</td>{/if}
										<td data-l="Akcje"><div class="acts tight">
											{#if !e.dir}{#if opWhy || (cur?.kind === 'backup' && !canDo(role, 'admin'))}<button class="ghost small" disabled title={tr(opWhy ?? 'Kopie bazy pobiera tylko administrator.')}><Icon name="download" size={14} />{tr("Pobierz")}</button>{:else}<a class="btn ghost small" href={`/maszyna/pliki/pobierz?p=${encodeURIComponent(p)}`} download><Icon name="download" size={14} />{tr("Pobierz")}</a>{/if}{/if}
											{#if data.actionsEnabled && canWriteHere}
												<Confirm small action="?/rename" icon="wrench" label="Zmień nazwę" fields={{ path: p }} text={`Nowa nazwa dla „${e.name}”.${cur?.kind === 'media' ? ' Serwer zobaczy to przy następnym skanowaniu biblioteki jako nowy plik (postęp oglądania może się zgubić).' : ''}`}>
													{#snippet extra()}<label class="row">{tr("Nowa nazwa")}<input name="name" value={renames[p] ?? e.name} oninput={(ev) => (renames[p] = /** @type {HTMLInputElement} */ (ev.currentTarget).value)} required maxlength="250" /></label>{/snippet}
												</Confirm>
												<Confirm small action="?/move" icon="chevron" label="Przenieś" fields={{ path: p }} text={`Przeniesie „${e.name}” do innego folderu (tylko w dozwolonych folderach).`}>
													{#snippet extra()}<label class="row">{tr("Do folderu")}<input name="to" list="dirs" value={moves[p] ?? data.dir} oninput={(ev) => (moves[p] = /** @type {HTMLInputElement} */ (ev.currentTarget).value)} required class="mono" /></label>
														<datalist id="dirs">{#each roots as r}<option value={r.path}>{tr(r.label)}</option>{/each}{#each entries.filter((/** @type {any} */ x) => x.dir && x.name !== e.name) as d}<option value={`${data.dir}/${d.name}`}>{tr(d.name)}</option>{/each}</datalist>{/snippet}
												</Confirm>
												<Confirm small action="?/trash" icon="trash" label="Do kosza" danger={guarded} totp={guarded} fields={{ path: p, kind: cur?.kind ?? '' }} blocked={trashWhy}
													text={guarded ? `„${e.name}” trafi do kosza w tym folderze. Serwer przestanie to widzieć. Możesz to przywrócić niżej; panel nigdy sam nie opróżnia kosza biblioteki.` : `„${e.name}” trafi do kosza. Możesz to przywrócić niżej.`}>
													{#snippet extra()}{#if guarded}<label class="chk"><input type="checkbox" name="confirm" value="tak" required />{tr("Tak, chcę przenieść")} {tr(cur?.kind === 'media' ? 'plik z biblioteki' : 'tę kopię')} {tr("do kosza.")}</label>{/if}{/snippet}
												</Confirm>
											{/if}
										</div></td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					{#if list.truncated}<p class="small mute">{tr("Pokazano pierwsze 3000 pozycji.")}</p>{/if}
				{/if}
				{#if form?.actError}<p class="err small">{tr(form.actError)}</p>{/if}
			</article>
		{/if}

		<article class="card">
			<div class="hd"><h2><Icon name="trash" size={18} />{tr("Kosz")}</h2><Help text="Pliki „usunięte” w panelu leżą w ukrytym folderze .lisek-trash obok, dopóki ktoś nie usunie ich na zawsze. Serwer ich nie widzi. Panel nigdy sam nie opróżnia kosza." /></div>
			{#if !T.ready}
				<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Czytam kosz…")}</p>
			{:else if !trash?.items?.length}
				<p class="small mute">{tr("Kosz jest pusty.")}</p>
			{:else}
				<div class="card flat tbl">
					<table class="stack">
						<thead><tr><th>{tr("Co")}</th><th>{tr("Kiedy")}</th><th class="num">{tr("Rozmiar")}</th><th><span class="sr">{tr("Akcje")}</span></th></tr></thead>
						<tbody>
							{#each trash.items as t}
								<tr>
									<td data-l="Co" class="mono small">{tr(t.path)}</td>
									<td data-l="Kiedy" class="small">{tr(days(t.when) === 0 ? 'dziś' : `${days(t.when)} dni temu`)}{#if t.by} · {tr(t.by)}{/if}</td>
									<td data-l="Rozmiar" class="num small">{tr(bytes(t.size ?? 0))}</td>
									<td data-l="Akcje"><div class="acts tight">
										{#if data.actionsEnabled}
											<Confirm small action="?/untrash" icon="undo" label="Przywróć" fields={{ root: t.root, id: t.id }} text={`Wróci na stare miejsce: ${t.path}`} />
											<Confirm small action="?/purge" icon="trash" label="Usuń na zawsze" danger totp fields={{ root: t.root, id: t.id }} text={`${t.path} zostanie usunięty na zawsze. Tego nie da się cofnąć.`}>
												{#snippet extra()}<label class="chk"><input type="checkbox" name="confirm" value="tak" required />{tr("Rozumiem, że tego nie da się cofnąć.")}</label>{/snippet}
											</Confirm>
										{/if}
									</div></td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</article>
	</section>
{/if}

<style>
	.scans { list-style: none; padding: 0; margin: 10px 0 0; display: grid; gap: 4px; }
	.scans li { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
	.scans progress { width: 140px; height: 6px; }
	.loading { display: flex; gap: 8px; align-items: center; margin: 10px 0; }
	.notice { display: flex; gap: 8px; align-items: center; }
	.card { margin-top: 14px; }
	.card.drop { outline: 2px dashed var(--gold); outline-offset: 4px; }
	.hd { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-bottom: 8px; }
	.hd h2 { margin: 0; display: inline-flex; gap: 8px; align-items: center; font-size: var(--t-lg); }
	.roots { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; margin-top: 14px; }
	.rootc { display: flex; flex-direction: column; gap: 4px; padding: 12px 14px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); color: var(--ink); text-decoration: none; }
	.rootc:hover { border-color: var(--gold); }
	.rootc.on { border-color: var(--gold); box-shadow: inset 0 0 0 1px var(--gold); }
	.rl { display: flex; gap: 8px; align-items: center; }
	.crumbs { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; margin-bottom: 6px; }
	.crumbs a[aria-current] { color: var(--ink); font-weight: 600; text-decoration: none; }
	.acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-start; margin: 10px 0; }
	.acts.tight { gap: 6px; margin: 0; }
	.nm { display: inline-flex; gap: 8px; align-items: center; overflow-wrap: anywhere; }
	.row { display: flex; gap: 10px; align-items: center; margin: 8px 0; flex-wrap: wrap; }
	.row input { flex: 1 1 260px; }
	.chk { display: flex; gap: 8px; align-items: center; margin: 10px 0; }
	.queue { list-style: none; padding: 0; margin: 10px 0; display: grid; gap: 6px; }
	.queue li { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
	.queue progress { flex: 1 1 160px; accent-color: var(--gold); }
	.okc { color: var(--ok-ink); }
	.badc { color: var(--bad-ink); }
</style>
