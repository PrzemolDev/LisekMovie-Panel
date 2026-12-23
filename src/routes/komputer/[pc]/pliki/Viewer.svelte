<!-- A file opened in the browser: pictures, sound, films the browser knows, and any text. -->
<script>
	import { onMount } from 'svelte';
	import { useTr } from '#lib/i18n.js';
	import { bytes } from '#lib/format.js';
	import { kindOf } from '#lib/file-kinds.js';
	import Icon from '#lib/components/Icon.svelte';
	/** @type {{ base: string, file: { name: string, path: string, size: number }, prev?: () => void, next?: () => void, onclose: () => void }} */
	let { base, file, prev, next, onclose } = $props();
	const tr = useTr();
	/** @type {HTMLDialogElement|undefined} */
	let dlg = $state();
	const kind = $derived(kindOf(file.name));
	const src = $derived(`${base}/podglad?p=${encodeURIComponent(file.path)}`);
	let text = $state(/** @type {string|null} */ (null));
	let cut = $state(false);
	let error = $state('');
	/** @type {HTMLPreElement|undefined} */
	let pre = $state();
	onMount(() => dlg?.showModal());
	$effect(() => {
		const url = src, k = kind;
		text = null; error = ''; cut = false;
		if (k === 'image' || k === 'audio' || k === 'video') return;
		const stop = new AbortController();
		fetch(url, { signal: stop.signal }).then(async (r) => {
			if (!r.ok) error = (await r.json().catch(() => null))?.message ?? 'Nie udało się otworzyć pliku.';
			else {
				cut = r.headers.get('x-cut') === '1';
				text = await r.text();
			}
		}).catch((e) => { if (e.name !== 'AbortError') error = 'Panel nie odpowiedział.'; });
		return () => stop.abort();
	});
	// The newest lines are at the end of a log.
	$effect(() => { if (text != null && cut && pre) pre.scrollTop = pre.scrollHeight; });
</script>

<dialog bind:this={dlg} aria-labelledby="pv-t" {onclose} onclick={(e) => e.target === dlg && dlg?.close()} onkeydown={(e) => {
	if (/** @type {HTMLElement} */ (e.target).closest('audio, video, pre')) return;
	if (e.key === 'ArrowLeft') prev?.();
	if (e.key === 'ArrowRight') next?.();
}}>
	<header>
		<div class="ttl"><h2 id="pv-t">{file.name}</h2><span class="small mute">{bytes(file.size)}{#if cut}{' · '}{tr('widać koniec pliku, bo jest bardzo długi')}{/if}</span></div>
		<button class="icon" disabled={!prev} aria-label={tr('Poprzedni plik')} onclick={prev}><Icon name="up" size={18} /></button>
		<button class="icon" disabled={!next} aria-label={tr('Następny plik')} onclick={next}><Icon name="down" size={18} /></button>
		<a class="btn" href={`${base}/pobierz?p=${encodeURIComponent(file.path)}`} download><Icon name="download" size={16} />{tr('Pobierz')}</a>
		<button class="icon" aria-label={tr('Zamknij')} onclick={() => dlg?.close()}><Icon name="x" size={18} /></button>
	</header>
	<div class="stage">
		{#if error}<div class="msg" role="alert"><Icon name="info" size={28} /><p>{tr(error)}</p></div>
		{:else if kind === 'image'}<img {src} alt={file.name} onerror={() => (error = 'Przeglądarka nie umie pokazać tego obrazka. Może być uszkodzony.')} />
		{:else if kind === 'audio'}<div class="msg"><Icon name="music" size={36} /><audio {src} controls></audio></div>
		{:else if kind === 'video'}<!-- svelte-ignore a11y_media_has_caption --><video {src} controls playsinline onerror={() => (error = 'Przeglądarka nie zna tego rodzaju filmu. Pobierz go albo otwórz na komputerze.')}></video>
		{:else if text == null}<div class="msg"><Icon name="spinner" size={24} class="spin" /></div>
		{:else}<!-- svelte-ignore a11y_no_noninteractive_tabindex --><pre bind:this={pre} tabindex="0">{text || tr('(pusty plik)')}</pre>{/if}
	</div>
</dialog>

<style>
	dialog { width: min(1100px, calc(100vw - 24px)); height: min(820px, calc(100dvh - 24px)); max-width: none; max-height: none; padding: 0; border: 1px solid var(--line-strong); border-radius: var(--radius-lg); background: var(--surface); color: var(--ink); box-shadow: var(--shadow-pop); overflow: hidden; }
	dialog[open] { display: flex; flex-direction: column; }
	dialog::backdrop { background: rgba(0, 0, 0, 0.75); }
	header { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--line); }
	.ttl { flex: 1 1 200px; min-width: 0; }
	h2 { margin: 0; font-size: var(--t-md); overflow-wrap: anywhere; }
	.stage { flex: 1; min-height: 0; display: flex; background: var(--bg-bar); }
	img, video { flex: 1; min-width: 0; width: 100%; height: 100%; object-fit: contain; }
	pre { flex: 1; min-width: 0; margin: 0; padding: 16px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: 13px/1.6 var(--mono); }
	.msg { margin: auto; padding: 24px; display: grid; gap: 12px; justify-items: center; text-align: center; color: var(--ink-2); }
</style>
