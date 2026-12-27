<!-- What happened to each notification: sent, waiting for another try, or not delivered and why. -->
<script>
	import { enhance } from '$app/forms';
	import { useTr } from '#lib/i18n.js';
	import { CHANNEL_TEXT, plural, when } from '#lib/format.js';
	import Help from '../Help.svelte';
	import Icon from '../Icon.svelte';
	/** @type {{ list: any[], form: any, at: string, blocked: string|null }} blocked: why this role cannot send again */
	let { list, form, at, blocked } = $props();
	const tr = useTr();
	const FEW = 8;
	let show = $state(/** @type {'all'|'left'} */ ('all'));
	let all = $state(false);
	let busy = $state(/** @type {number|'all'|null} */ (null));
	const iso = (/** @type {number} */ t) => new Date(t).toISOString();
	const STATUS = /** @type {Record<string, [string, string, string]>} */ ({ sent: ['ok', 'ok', 'Dostarczona'], wait: ['warn', 'clock', 'Czeka na wysłanie'], sending: ['run', 'run', 'Wysyłam'], failed: ['bad', 'bad', 'Niedostarczona'] });
	const failed = $derived(list.filter((m) => m.status === 'failed').length);
	const left = $derived(list.filter((m) => m.status !== 'sent'));
	const picked = $derived(show === 'left' ? left : list);
	const shown = $derived(all ? picked : picked.slice(0, FEW));
	const send = (/** @type {number|'all'} */ id) => () => {
		busy = id;
		return async (/** @type {{ update: (o?: { reset?: boolean }) => Promise<void> }} */ { update }) => {
			await update({ reset: false });
			busy = null;
		};
	};
</script>

<section class="section" id="historia">
	<header><h2>{tr('Historia wiadomości')}</h2><Help text="Każda wiadomość na każdym kanale osobno. „Dostarczona” znaczy, że przyjął ją Discord, serwer poczty albo inny program. Panel nie widzi, czy ktoś ją przeczytał. Gdy wysyłka się nie uda, panel próbuje sam przez dobę, także po ponownym uruchomieniu. Historia trzyma 30 dni, najwyżej 500 wiadomości." />
		<span class="small mute">{list.length} {tr(plural(list.length, 'wiadomość', 'wiadomości', 'wiadomości'))}</span>
	</header>
	{#if form?.retryOk}<p class="ok" role="status">{tr(form.retryOk)}</p>{/if}
	{#if form?.retryError}<p class="err" role="alert">{tr(form.retryError)}</p>{/if}
	{#if !list.length}
		<div class="card none"><Icon name="mail" size={22} /><div><strong>{tr('Nie ma jeszcze żadnej wiadomości')}</strong><p class="small">{tr('Pojawią się tutaj, gdy panel coś wyśle. Możesz zacząć od wiadomości testowej.')}</p></div></div>
	{:else}
		{#if left.length}
			<div class="tools">
				<div class="seg" role="group" aria-label={tr('Które wiadomości pokazać')}>
					<button type="button" aria-pressed={show === 'all'} class:on={show === 'all'} onclick={() => (show = 'all')}>{tr('Wszystkie')}</button>
					<button type="button" aria-pressed={show === 'left'} class:on={show === 'left'} onclick={() => (show = 'left')}>{tr('Niedostarczone')} ({left.length})</button>
				</div>
				{#if failed > 1}<form method="POST" action="?/notifyRetry{at}" use:enhance={send('all')}><input type="hidden" name="id" value="all" /><button disabled={!!blocked || busy != null} title={blocked ? tr(blocked) : undefined}><Icon name="refresh" size={16} />{tr('Ponów wszystkie nieudane')}</button></form>{/if}
			</div>
		{/if}
		<div class="card flat tbl">
			<table class="stack">
				<thead><tr><th>{tr('Kiedy')}</th><th>{tr('Wiadomość')}</th><th>{tr('Kanał')}</th><th>{tr('Stan')}</th><th>{tr('Próby')}</th><th><span class="sr">{tr('Ponów wysyłkę')}</span></th></tr></thead>
				<tbody>
					{#each shown as m (m.id)}
						{@const [level, icon, label] = STATUS[m.status]}
						<tr>
							<td data-l="Kiedy" class="num"><time datetime={iso(m.at)}>{when(iso(m.at))}</time></td>
							<td data-l="Wiadomość" class="msg"><b>{tr(m.title)}</b>{#if m.text}<details><summary>{tr('Treść')}</summary><p>{tr(m.text)}</p></details>{/if}</td>
							<td data-l="Kanał">{tr(CHANNEL_TEXT[m.channel])}</td>
							<td data-l="Stan" class="state"><span class="chip lvl-{level}"><Icon name={icon} size={14} />{tr(label)}</span>
								{#if m.error}<small>{tr(m.error)}</small>{/if}
								{#if m.status === 'wait'}<small>{#if m.afterQuiet}{tr('Panel wyśle ją po cichych godzinach')}{:else if m.nextAt > Date.now()}{tr('Następna próba:')} {when(iso(m.nextAt))}{:else}{tr('Następna próba za chwilę')}{/if}</small>{/if}
							</td>
							<td data-l="Próby" class="num"><span class="ph">{tr('Próby')}:{' '}</span>{m.attempts}</td>
							<td class="act">{#if m.status === 'failed' || m.status === 'wait'}<form method="POST" action="?/notifyRetry{at}" use:enhance={send(m.id)}><input type="hidden" name="id" value={m.id} /><button disabled={!!blocked || busy != null} title={blocked ? tr(blocked) : undefined} aria-label={tr(`Wyślij jeszcze raz: ${m.title}`)}>{#if busy === m.id}<Icon name="spinner" size={16} class="spin" />{:else}<Icon name="refresh" size={16} />{/if}{tr('Ponów')}</button></form>{/if}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if picked.length > FEW}<button type="button" class="ghost" aria-expanded={all} onclick={() => (all = !all)}><Icon name={all ? 'up' : 'chevronDown'} size={16} />{tr(all ? 'Pokaż mniej' : `Pokaż wszystkie (${picked.length})`)}</button>{/if}
	{/if}
</section>

<style>
	.none { display: flex; gap: 14px; align-items: center; }
	.none > :global(.ico) { color: var(--ink-3); flex: none; }
	.none p { margin: 2px 0 0; color: var(--ink-2); }
	.tools { display: flex; flex-wrap: wrap; gap: 8px 14px; justify-content: space-between; margin-bottom: 10px; }
	.seg { display: flex; gap: 6px; }
	.seg .on { border-color: var(--gold); background: var(--gold-soft); color: var(--ink); }
	.tbl { padding: 0; }
	.num { font-variant-numeric: tabular-nums; white-space: nowrap; }
	.msg { overflow-wrap: anywhere; }
	.msg details { font-size: var(--t-sm); color: var(--ink-2); }
	.msg summary { cursor: pointer; }
	.msg p { margin: 4px 0 0; white-space: pre-line; }
	.state .chip { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
	small { display: block; color: var(--ink-3); margin-top: 4px; }
	button { margin: 0; white-space: nowrap; }
	.ok { color: var(--ok-ink); }
	.ph { display: none; }
	@media (max-width: 700px) {
		.tbl td { padding-left: 14px; padding-right: 14px; }
		.ph { display: inline; color: var(--ink-3); }
		.act:not(:has(button)) { display: none; }
	}
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
