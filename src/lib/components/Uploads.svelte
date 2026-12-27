<!-- The upload list on Pliki: one bar for all, then every file with what is happening to it in plain words. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { bytes, timeLeft } from '#lib/format.js';
	import { again, cancel, cancelAll, clearDone, dropLeft, findWishes, hold, isOpen, move, pause, resume, totals, up, wish } from '#lib/uploads.svelte.js';
	import { kindOf } from '#lib/file-kinds.js';
	import { onMount } from 'svelte';
	import Checks from '#lib/components/Checks.svelte';
	import Icon from '#lib/components/Icon.svelte';
	/** @type {{ pick: () => void, machine?: boolean }} machine: uploads to the server machine, which can give way to people watching */
	let { pick, machine = false } = $props();
	onMount(findWishes);
	const tr = useTr();
	const ICON = { video: 'film', image: 'image', audio: 'music', text: 'text', other: 'file' };
	const t = $derived(totals());
	const pct = (/** @type {any} */ i) => (i.size ? Math.min(100, Math.floor((i.sent / i.size) * 100)) : 0);
	let sure = $state(false), more = $state(false);
	const LIMITS = [0, 1, 2, 5, 10, 20, 50];
	const waiting = $derived(up.items.filter((i) => i.state === 'wait'));
</script>

{#if up.left.length}
	<article class="card left">
		<h2><Icon name="clock" size={18} />{tr('Niedokończone wgrywanie')}</h2>
		<p class="mute">{tr('Strona została zamknięta w trakcie. Wybierz te same pliki jeszcze raz, a panel dokończy je od miejsca przerwania.')}</p>
		<ul>
			{#each up.left as r (r.key)}<li><span class="ic"><Icon name="film" size={18} /></span><span class="nm"><b>{r.title}</b><span class="small mute">{r.key.split('|')[0]}</span></span><button class="ghost" onclick={() => dropLeft(r)}><Icon name="x" size={16} />{tr('Zapomnij')}</button></li>{/each}
		</ul>
		<button onclick={pick}><Icon name="upload" size={16} />{tr('Wybierz te pliki')}</button>
	</article>
{/if}
{#if up.items.length}
	<article class="card">
		<header>
			<h2>{tr('Wgrywanie')}</h2>
			<span class="small mute tnum">{tr(`${t.done} z ${t.all}`)}{#if up.speed && t.open && !up.paused}{' · '}{bytes(up.speed)}/s{/if}{#if t.seconds != null && !up.paused}{' · '}{tr(timeLeft(t.seconds))}{/if}{#if up.paused && t.open}{' · '}{tr('wstrzymane')}{/if}</span>
			<span class="btns">
				{#if t.open}
					<button onclick={() => (up.paused ? resume() : pause())}><Icon name={up.paused ? 'play' : 'pause'} size={16} />{tr(up.paused ? 'Wznów' : 'Wstrzymaj')}</button>
					{#if sure}<button class="danger" onclick={() => { cancelAll(); sure = false; }}>{tr('Na pewno przerwij')}</button><button onclick={() => (sure = false)}>{tr('Wróć')}</button>
					{:else}<button onclick={() => (sure = true)}><Icon name="x" size={16} />{tr('Anuluj')}</button>{/if}
					<button class="ghost" aria-expanded={more} onclick={() => (more = !more)}><Icon name="settings" size={16} />{tr('Opcje')}</button>
				{:else if t.done}<button class="ghost" onclick={clearDone}><Icon name="check" size={16} />{tr('Ukryj gotowe')}</button>{/if}
			</span>
		</header>
		{#if more && t.open}
			<div class="wishes">
				<label>{tr('Limit prędkości')}<select value={up.limit} onchange={(e) => wish({ limit: Number(e.currentTarget.value) })}>{#each LIMITS as l}<option value={l}>{l ? `${l} MB/s` : tr('bez limitu')}</option>{/each}</select></label>
				<label>{tr('Plików naraz')}<select value={up.many} onchange={(e) => wish({ many: Number(e.currentTarget.value) })}><option value={1}>1</option><option value={2}>2</option></select></label>
				{#if machine}<label class="tick"><input type="checkbox" checked={up.calm} onchange={(e) => wish({ calm: e.currentTarget.checked })} /><span>{tr('Czekaj, gdy ktoś ogląda')}<span class="small mute">{tr('Wysyłanie ruszy samo, gdy nikt nie będzie oglądał.')}</span></span></label>{/if}
			</div>
		{/if}
		{#if up.waiting && t.open && !up.paused}<p class="note"><Icon name="clock" size={16} />{tr('Ktoś teraz ogląda, więc wysyłanie czeka. Ruszy samo, gdy skończy.')}</p>{/if}
		{#if t.open}
			<span class="bar" role="progressbar" aria-label={tr('Postęp wgrywania')} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(t.part * 100)}><span style:width="{t.part * 100}%"></span></span>
			<p class="small mute">{tr('Możesz chodzić po innych zakładkach panelu. Tylko nie zamykaj tej karty przeglądarki.')}</p>
		{/if}
		<ul>
			{#each up.items as i (i.id)}
				<li>
					<span class="ic"><Icon name={ICON[kindOf(i.name)]} size={18} /></span>
					<span class="nm"><b>{tr(i.title)}</b>
						<span class="small mute">{#if i.msg}{tr(i.msg)}{:else if i.state === 'send' || (i.state === 'wait' && i.sent)}{tr(`${bytes(i.sent)} z ${bytes(i.size)}`)}{:else}{bytes(i.size)}{#if i.library}{' · '}{tr(i.library)}{/if}{/if}</span>
						{#if i.state === 'ok' || i.state === 'check'}<Checks checks={i.checks} />{/if}
						{#if i.state === 'send'}<span class="bar thin"><span style:width="{pct(i)}%"></span></span>{/if}
					</span>
					<span class="st small lvl-{i.state === 'bad' ? 'bad' : i.state === 'retry' ? 'warn' : i.state === 'ok' ? 'ok' : 'info'}">
						{#if i.state === 'ok'}<Icon name="ok" size={16} />{tr(i.seen ? 'Widać na serwerze' : 'Wgrany')}
						{:else if i.state === 'check'}<Icon name="spinner" size={16} class="spin" />{tr('Serwer dodaje')}
						{:else if i.state === 'send'}<b class="tnum">{pct(i)}%</b>
						{:else if i.state === 'retry'}<Icon name="refresh" size={16} />{tr('Ponawiam')}
						{:else if i.state === 'bad'}<Icon name="bad" size={16} />{tr('Nie udało się')}
						{:else if i.held}<Icon name="pause" size={16} />{tr('Wstrzymany')}
						{:else}<Icon name="clock" size={16} />{tr('Czeka')}{/if}
					</span>
					{#if i.state === 'bad'}<button onclick={() => again(i)}><Icon name="refresh" size={16} />{tr('Wznów')}</button>{/if}
					{#if i.state === 'wait' && !i.held && waiting.length > 1}
						<button class="ghost icon" aria-label={tr(`Wcześniej: ${i.title}`)} title={tr('Wcześniej')} disabled={waiting[0] === i} onclick={() => move(i, -1)}><Icon name="up" size={16} /></button>
						<button class="ghost icon" aria-label={tr(`Później: ${i.title}`)} title={tr('Później')} disabled={waiting.at(-1) === i} onclick={() => move(i, 1)}><Icon name="down" size={16} /></button>
					{/if}
					{#if isOpen(i) && t.open > 1 && !up.paused}<button class="ghost icon" aria-label={tr(i.held ? `Wznów: ${i.title}` : `Wstrzymaj: ${i.title}`)} title={tr(i.held ? 'Wznów ten plik' : 'Wstrzymaj ten plik')} onclick={() => hold(i)}><Icon name={i.held ? 'play' : 'pause'} size={16} /></button>{/if}
					{#if isOpen(i) || i.state === 'bad'}<button class="ghost icon" aria-label={tr(`Usuń z kolejki: ${i.title}`)} title={tr('Usuń z kolejki')} onclick={() => cancel(i)}><Icon name="x" size={16} /></button>{/if}
				</li>
			{/each}
		</ul>
	</article>
{/if}

<style>
	.card { margin-top: 14px; }
	header { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin-bottom: 12px; }
	h2 { display: flex; gap: 8px; align-items: center; font-size: var(--t-lg); }
	.btns { margin-left: auto; display: flex; flex-wrap: wrap; gap: 8px; }
	ul { list-style: none; margin: 10px 0 0; padding: 0; }
	li { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; padding: 10px 0; border-top: 1px solid var(--line); }
	.ic { flex: none; width: 40px; height: 40px; border-radius: var(--radius); display: grid; place-items: center; background: var(--surface-3); color: var(--ink-2); }
	.nm { flex: 1 1 160px; display: grid; gap: 2px; overflow-wrap: anywhere; }
	.bar.thin { height: 6px; margin-top: 4px; }
	.st { display: inline-flex; gap: 6px; align-items: center; font-weight: 600; color: var(--ci); }
	.wishes { display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: end; padding: 12px; margin-bottom: 12px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface-2); }
	.wishes label { margin: 0; }
	.wishes select { width: auto; display: block; }
	.wishes .tick { display: flex; gap: 10px; align-items: center; min-height: 44px; }
	.wishes .tick input { width: auto; margin: 0; }
	.wishes .tick > span { display: grid; }
	.note { display: flex; gap: 8px; align-items: center; margin: 0 0 10px; color: var(--ink-2); font-size: var(--t-sm); }
	.left ul { margin-bottom: 12px; }
</style>
