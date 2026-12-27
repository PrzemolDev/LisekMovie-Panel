<!-- A report to paste into Claude or another assistant: the person sees the whole text before it goes anywhere. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import CopyText from '#lib/components/CopyText.svelte';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	/** @type {{ why: string|null }} why: the role may not take it */
	let { why } = $props();
	const tr = useTr();
	let format = $state('md'), titles = $state(false), log = $state(false), text = $state(''), err = $state(''), busy = $state(false);
	const q = $derived(`format=${format}${titles ? '&tytuly=1' : ''}${log ? '&dziennik=1' : ''}`);
	/** What the shown text was made from; other choices need a new look. */
	let made = $state('');
	async function look() {
		busy = true;
		err = '';
		const mine = q, r = await fetch(`/maszyna/diagnostyka/ai?${mine}`).catch(() => null);
		if (r?.ok) { text = await r.text(); made = mine; }
		else err = 'Nie udało się przygotować raportu. Spróbuj jeszcze raz.';
		busy = false;
	}
</script>

<section class="section" id="raport-ai">
	<header><h2>{tr('Raport dla Claude’a')}</h2><Help text="Krótki opis stanu panelu, maszyny, biblioteki i ostatnich zdarzeń, gotowy do wklejenia w rozmowę z asystentem AI. Panel nigdzie go nie wysyła." /></header>
	<div class="card">
		<p class="small">{tr('Hasła, klucze, adresy, e-maile i nazwy osób oraz komputerów są usuwane. Mimo to przeczytaj tekst, zanim go wkleisz.')}</p>
		<div class="opts">
			<label>{tr('Format')} <select bind:value={format}><option value="md">Markdown</option><option value="json">JSON</option></select></label>
			<label class="chk"><input type="checkbox" bind:checked={titles} />{tr('Dołącz tytuły filmów')}</label>
			<label class="chk"><input type="checkbox" bind:checked={log} />{tr('Dołącz koniec dziennika serwera (mogą w nim być tytuły i nazwy kont)')}</label>
		</div>
		<button class="primary" disabled={busy || !!why} onclick={look}><Icon name={busy ? 'spinner' : 'eye'} size={16} class={busy ? 'spin' : ''} />{tr(busy ? 'Przygotowuję…' : text ? 'Przygotuj jeszcze raz' : 'Przygotuj i pokaż')}</button>
		{#if why}<p class="small mute"><Icon name="lock" size={13} /> {tr(why)}</p>{/if}
		{#if err}<p class="err" role="alert">{tr(err)}</p>{/if}
		{#if text}
			{#if made !== q}<p class="small mute">{tr('Wybór się zmienił. Kliknij „Przygotuj jeszcze raz”, żeby go zastosować.')}</p>{/if}
			<textarea readonly rows="14" aria-label={tr('Treść raportu')} value={text}></textarea>
			<div class="opts"><CopyText {text} /><a class="btn" href="/maszyna/diagnostyka/ai?{made}&pobierz=1" download><Icon name="download" size={16} />{tr('Pobierz plik')}</a></div>
		{/if}
	</div>
</section>

<style>
	.opts { display: flex; flex-wrap: wrap; gap: 8px 18px; align-items: center; margin: 10px 0; }
	.chk { display: flex; gap: 8px; align-items: center; min-height: 44px; }
	textarea { width: 100%; margin-top: 12px; font-family: var(--mono, monospace); font-size: 12.5px; resize: vertical; }
</style>
