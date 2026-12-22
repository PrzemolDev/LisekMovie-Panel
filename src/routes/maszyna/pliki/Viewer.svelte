<!-- A file opened in the browser: pictures, films, music, subtitles and text, with the next and previous one a key
     press away. Films the browser knows play as they are; others the machine converts while they are watched. -->
<script>
	import { onMount, untrack } from 'svelte';
	import { useTr } from '#lib/i18n.js';
	import { bytes } from '#lib/format.js';
	import { ext, kindOf, stem } from '#lib/file-kinds.js';
	import Icon from '#lib/components/Icon.svelte';

	/** @type {{ dir: string, files: { name: string, size: number }[], subs: string[], at: number, able: boolean, onclose: () => void }} */
	let { dir, files, subs, at = $bindable(), able, onclose } = $props();
	const tr = useTr();
	/** @type {HTMLDialogElement|undefined} */
	let dlg = $state();
	/** @type {HTMLVideoElement|undefined} */
	let video = $state();
	/** @type {HTMLDivElement|undefined} */
	let stage = $state();
	const f = $derived(files[at]);
	const kind = $derived(kindOf(f.name));
	const path = $derived(`${dir}/${f.name}`);
	const q = $derived(`p=${encodeURIComponent(path)}`);

	/** @type {any} */
	let info = $state(null);
	let mode = $state(/** @type {'direct'|'convert'|null} */ (null));
	let error = $state('');
	let text = $state(/** @type {string|null} */ (null));
	/** Converted film: where the stream was started, and the clock on top of it. */
	let from = $state(0), want = $state(0), now = $state(0), stream = $state('');
	let playing = $state(false), waiting = $state(false), jumping = $state(false), muted = $state(false), big = $state(false);
	/** Half to begin with, so that a film does not start loud. The choice stays for the next files. */
	let volume = $state(0.5);
	const silent = $derived(muted || !volume);
	const sound = () => { if (!volume) volume = 0.5; muted = !silent; };
	let drag = $state(/** @type {number|null} */ (null));
	let sub = $state('');
	const track = $derived(subs.filter((s) => ['srt', 'vtt'].includes(ext(s))).filter((s) => s.toLowerCase().startsWith(stem(f.name).toLowerCase()) || subs.length === 1));

	const answer = (/** @type {Response} */ r) => (r.ok ? r : r.json().catch(() => ({})).then((j) => { throw new Error(j.message || 'Nie udało się otworzyć pliku.'); }));
	let turn = 0;
	$effect(() => {
		q;
		untrack(() => open());
	});
	async function open() {
		const me = ++turn;
		info = null; mode = null; error = ''; text = null; stream = ''; from = 0; now = 0; sub = ''; big = false; drag = null;
		if (!able) return;
		try {
			if (kind === 'text') {
				const t = await fetch(`/maszyna/pliki/podglad?${q}`).then(answer).then((r) => r.text());
				if (me === turn) text = t;
			}
			if (kind === 'video') {
				const i = await fetch(`/maszyna/pliki/info?${q}`).then(answer).then((r) => r.json());
				if (me !== turn) return;
				if (i.error) return (error = i.error);
				info = i;
				sub = track.find((s) => s.toLowerCase().startsWith(stem(f.name).toLowerCase())) ?? '';
				if (i.direct) mode = 'direct';
				else await jump(0);
			}
		} catch (e) {
			if (me === turn) error = /** @type {Error} */ (e).message;
		}
	}
	/** Play a converted film from a moment: the machine starts converting there. @param {number} t */
	async function jump(t) {
		const me = turn, to = Math.max(0, Math.min(Math.floor(t), Math.max(0, Math.floor(info?.duration ?? t) - 2)));
		want = to;
		now = to;
		waiting = jumping = true;
		// Copied video starts at a key frame a little earlier; the clock and subtitles must know which.
		const real = to && info && !info.heavy ? await fetch(`/maszyna/pliki/info?${q}&t=${to}`).then((r) => r.json()).then((r) => Number(r.start) || 0).catch(() => to) : to;
		if (me !== turn || want !== to) return;
		from = real;
		jumping = false;
		mode = 'convert';
		stream = `/maszyna/pliki/odtworz?${q}&t=${to}&n=${Date.now()}`;
	}
	async function failed() {
		if (!video?.error) return;
		if (mode === 'direct') return jump(0); // the browser gave up on the file itself: convert it
		waiting = false;
		// Ask the panel why: a video element does not tell.
		const me = turn, r = await fetch(stream).then(async (x) => { const m = x.ok ? '' : ((await x.json().catch(() => null))?.message ?? ''); x.body?.cancel().catch(() => {}); return m; }).catch(() => 'Panel nie odpowiada.');
		if (me === turn) error = r || 'Ta przeglądarka nie umie odtworzyć filmu przerabianego na żywo (tak bywa na iPhonie). Pobierz plik albo otwórz panel w Chrome, Edge lub Firefoksie.';
	}
	const toggle = () => (video?.paused ? video.play().catch(() => {}) : video?.pause());
	const full = () => (document.fullscreenElement ? document.exitFullscreen() : stage?.requestFullscreen?.() ?? /** @type {any} */ (video)?.webkitEnterFullscreen?.());
	const clock = (/** @type {number} */ s) => { const n = Math.max(0, Math.floor(s)), h = Math.floor(n / 3600), m = String(Math.floor((n % 3600) / 60)).padStart(h ? 2 : 1, '0'); return `${h ? h + ':' : ''}${m}:${String(n % 60).padStart(2, '0')}`; };
	const go = (/** @type {number} */ d) => { if (files[at + d]) at += d; };
	/** @param {KeyboardEvent} e */
	function key(e) {
		const own = /** @type {HTMLElement} */ (e.target).closest('input, select, video, audio, pre');
		if (own || e.altKey || e.ctrlKey || e.metaKey) return;
		if (mode === 'convert' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); jump(now + (e.key === 'ArrowLeft' ? -10 : 10)); }
		else if (e.key === 'ArrowLeft') go(-1);
		else if (e.key === 'ArrowRight') go(1);
		else if (e.key === ' ' && mode === 'convert' && !/** @type {HTMLElement} */ (e.target).closest('button, a')) { e.preventDefault(); toggle(); }
	}
	onMount(() => {
		dlg?.showModal();
		return () => { turn++; };
	});
	// Show the chosen subtitles as soon as their track is there.
	const show = (/** @type {HTMLTrackElement} */ t) => { t.track.mode = 'showing'; };
</script>

<dialog bind:this={dlg} aria-labelledby="view-t" {onclose} onkeydown={key}>
	<header>
		<div class="ttl"><h2 id="view-t">{f.name}</h2><span class="small mute">{bytes(f.size)}{#if info?.video}{' · '}{info.video}{/if}{#if info?.audio}{' · '}{info.audio}{/if}{#if files.length > 1}{' · '}{tr(`${at + 1} z ${files.length}`)}{/if}</span></div>
		<a class="btn" href={`/maszyna/pliki/pobierz?${q}`} download><Icon name="download" size={16} /><span class="wide">{tr('Pobierz')}</span></a>
		<button class="icon" aria-label={tr('Zamknij')} title={tr('Zamknij')} onclick={() => dlg?.close()}><Icon name="x" size={18} /></button>
	</header>

	<div class="mid">
		{#if files.length > 1}<button class="icon nav" disabled={!at} aria-label={tr('Poprzedni plik')} title={tr('Poprzedni')} onclick={() => go(-1)}><span class="flip"><Icon name="chevron" size={22} /></span></button>{/if}
		<div class="stage" bind:this={stage}>
			{#if !able}
				<div class="msg"><Icon name="info" size={28} /><b>{tr('Podgląd trzeba raz włączyć na maszynie')}</b><p>{tr('W folderze panelu uruchom po kolei:')}</p><code>npm run host-setup</code><code>npm run host-setup -- --root</code></div>
			{:else if error}
				<div class="msg" role="alert"><Icon name="warn" size={28} /><b>{tr('Nie udało się otworzyć')}</b><p>{tr(error)}</p><button onclick={open}><Icon name="refresh" size={16} />{tr('Spróbuj ponownie')}</button></div>
			{:else if kind === 'image'}
				{#key q}<button class="pic" class:big aria-label={tr(big ? 'Zmniejsz obrazek' : 'Powiększ obrazek')} onclick={() => (big = !big)}><img src={`/maszyna/pliki/podglad?${q}`} alt={f.name} onerror={() => (error = 'Przeglądarka nie umie pokazać tego obrazka. Może być uszkodzony.')} /></button>{/key}
			{:else if kind === 'audio'}
				<div class="msg"><Icon name="music" size={40} />{#key q}<!-- svelte-ignore a11y_media_has_caption --><audio src={`/maszyna/pliki/podglad?${q}`} bind:muted bind:volume controls autoplay onended={() => go(1)} onerror={() => (error = 'Przeglądarka nie umie odtworzyć tego pliku.')}></audio>{/key}</div>
			{:else if kind === 'text'}
				{#if text == null}<div class="msg"><Icon name="spinner" size={24} class="spin" /></div>{:else}<!-- svelte-ignore a11y_no_noninteractive_tabindex --><pre tabindex="0">{text}</pre>{/if}
			{:else if !mode}
				<div class="msg"><Icon name="spinner" size={28} class="spin" /><p>{tr('Sprawdzam film…')}</p></div>
			{:else}
				{#key mode + (mode === 'convert' ? stream : q)}
					<!-- svelte-ignore a11y_media_has_caption -->
					<video bind:this={video} bind:muted bind:volume src={mode === 'direct' ? `/maszyna/pliki/podglad?${q}` : stream} controls={mode === 'direct'} autoplay playsinline onerror={failed}
						onclick={() => mode === 'convert' && toggle()} ondblclick={() => mode === 'convert' && full()}
						onplay={() => (playing = true)} onpause={() => (playing = false)} onwaiting={() => (waiting = true)} onplaying={() => (waiting = false)}
						ontimeupdate={(e) => { if (mode === 'convert' && !jumping) now = from + e.currentTarget.currentTime; }}>
						{#if sub}<track kind="subtitles" label={sub} src={`/maszyna/pliki/podglad?p=${encodeURIComponent(`${dir}/${sub}`)}&vtt=1${mode === 'convert' ? `&t=${from}` : ''}`} default {@attach show} />{/if}
					</video>
				{/key}
				{#if waiting && mode === 'convert'}<span class="wait"><Icon name="spinner" size={34} class="spin" /></span>{/if}
				{#if mode === 'convert'}
					<div class="ctl">
						<button class="icon" aria-label={tr(playing ? 'Pauza' : 'Odtwarzaj')} onclick={toggle}><Icon name={playing ? 'pause' : 'play'} size={18} /></button>
						<span class="small tnum">{clock(drag ?? now)}</span>
						{#if info?.duration}<input type="range" min="0" max={Math.floor(info.duration)} value={drag ?? now} aria-label={tr('Przewiń film')} aria-valuetext={clock(drag ?? now)} oninput={(e) => (drag = Number(e.currentTarget.value))} onchange={(e) => { const t = Number(e.currentTarget.value); drag = null; jump(t); }} />
							<span class="small tnum">{clock(info.duration)}</span>{:else}<span class="grow"></span>{/if}
						<button class="icon" aria-label={tr(silent ? 'Włącz dźwięk' : 'Wycisz')} onclick={sound}><Icon name={silent ? 'muted' : 'sound'} size={18} /></button>
						<input class="vol" type="range" min="0" max="100" value={silent ? 0 : Math.round(volume * 100)} aria-label={tr('Głośność')} aria-valuetext={`${silent ? 0 : Math.round(volume * 100)}%`} oninput={(e) => { volume = Number(e.currentTarget.value) / 100; muted = false; }} />
						<button class="icon" aria-label={tr('Pełny ekran')} onclick={full}><Icon name="fullscreen" size={18} /></button>
					</div>
				{/if}
			{/if}
		</div>
		{#if files.length > 1}<button class="icon nav" disabled={at === files.length - 1} aria-label={tr('Następny plik')} title={tr('Następny')} onclick={() => go(1)}><Icon name="chevron" size={22} /></button>{/if}
	</div>

	{#if kind === 'video' && mode && !error}
		<footer class="small">
			{#if track.length}<label>{tr('Napisy')}<select bind:value={sub}><option value="">{tr('bez napisów')}</option>{#each track as s}<option value={s}>{s}</option>{/each}</select></label>{/if}
			{#if mode === 'convert'}<p class="mute"><Icon name="info" size={14} />{tr(info?.heavy ? 'Przeglądarka nie zna tego formatu, więc maszyna przerabia film na żywo do 720p. Mocno ją to obciąża, dlatego to tylko podgląd. Do oglądania użyj aplikacji LisekMovie.' : 'Maszyna przepakowuje film na żywo, obraz zostaje w oryginalnej jakości. Po przewinięciu poczekaj chwilę.')}</p>{/if}
		</footer>
	{/if}
</dialog>

<style>
	dialog { width: min(1200px, calc(100vw - 24px)); height: min(860px, calc(100dvh - 24px)); max-width: none; max-height: none; padding: 0; border: 1px solid var(--line-strong); border-radius: var(--radius-lg); background: var(--surface); color: var(--ink); box-shadow: var(--shadow-pop); overflow: hidden; }
	dialog[open] { display: flex; flex-direction: column; }
	dialog::backdrop { background: rgba(0, 0, 0, 0.75); }
	header { display: flex; gap: 10px; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--line); }
	.ttl { flex: 1; }
	h2 { font-size: var(--t-md); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	.mid { flex: 1; min-height: 0; display: flex; align-items: stretch; }
	.nav { align-self: center; flex: none; margin: 0 8px; min-height: 44px; }
	.flip { display: grid; transform: rotate(180deg); }
	.stage { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--bg-bar); }
	video { flex: 1; min-height: 0; width: 100%; background: #000; }
	audio { width: min(480px, 100%); }
	.pic { all: unset; flex: 1; min-height: 0; display: grid; place-items: center; overflow: hidden; cursor: zoom-in; }
	.pic:focus-visible { outline: 2px solid var(--gold); outline-offset: -4px; }
	.pic img { max-width: 100%; max-height: 100%; object-fit: contain; }
	.pic.big { overflow: auto; cursor: zoom-out; place-items: start; }
	.pic.big img { max-width: none; max-height: none; }
	pre { flex: 1; margin: 0; padding: 16px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: 13px/1.6 var(--mono); }
	.msg { margin: auto; padding: 24px; display: grid; gap: 10px; justify-items: center; text-align: center; max-width: 520px; width: 100%; color: var(--ink-2); }
	.msg b { color: var(--ink); }
	.wait { position: absolute; inset: 0 0 60px; display: grid; place-items: center; color: #fff; pointer-events: none; }
	.ctl { display: flex; gap: 10px; align-items: center; padding: 8px 12px; background: var(--surface); }
	.ctl input { flex: 1; min-height: 32px; padding: 0; border: 0; background: none; accent-color: var(--gold); }
	.ctl .vol { flex: 0 1 100px; min-width: 60px; }
	.grow { flex: 1; }
	footer { display: flex; flex-wrap: wrap; gap: 8px 20px; align-items: center; padding: 10px 16px; border-top: 1px solid var(--line); }
	footer p { display: flex; gap: 6px; flex: 1 1 260px; margin: 0; }
	footer p :global(.ico) { flex: none; margin-top: 3px; }
	footer label { display: flex; gap: 8px; align-items: center; margin: 0; }
	footer select { width: auto; max-width: 260px; }
	@media (max-width: 700px) {
		dialog { width: 100vw; height: 100dvh; border: 0; border-radius: 0; }
		.wide { display: none; }
		.mid { flex-wrap: wrap; align-content: stretch; }
		.stage { order: -1; flex: 1 0 100%; height: calc(100% - 60px); }
		.nav { margin: 8px auto; }
		.ctl { flex-wrap: wrap; }
		.ctl input:not(.vol) { order: -1; flex: 1 0 100%; }
	}
</style>
