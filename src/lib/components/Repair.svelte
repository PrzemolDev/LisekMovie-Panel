<!-- "Napraw" next to a problem in Diagnostyka: asks the panel what it would do (nothing changes yet), shows it
     in plain words, and after consent does it and says whether it helped. -->
<script>
	import { deserialize, enhance } from '$app/forms';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { useTr } from '#lib/i18n.js';
	import { requiredRole, roleBlock } from '#lib/roles.js';
	import { passkeyConfirm, passkeySupport } from '#lib/passkey-client.js';
	import { toast } from '#lib/toast.svelte.js';
	import { bytes } from '#lib/format.js';
	import Icon from './Icon.svelte';
	import Watching from './Watching.svelte';
	/** @type {{ fix: string, info: { label: string, icon: string, interrupts: boolean }, primary?: boolean, disabled?: boolean }} */
	let { fix, info, primary = false, disabled = false } = $props();
	/** @type {HTMLDialogElement|undefined} */
	let dlg = $state();
	/** @type {HTMLFormElement|undefined} */
	let formEl = $state();
	/** @type {any} */
	let p = $state(null);
	let error = $state('');
	let busy = $state(false);
	let code = $state('');
	/** @type {string[]} */
	let picked = $state([]);
	let ask = 0;
	const id = $props.id();
	const why = $derived(page.data.actionsEnabled === false ? null : roleBlock(page.data.user?.role, requiredRole('/maszyna/diagnostyka', 'repair', (n) => (n === 'fix' ? [fix] : []))));
	const items = $derived(/** @type {any[]} */ (p?.items ?? []));
	const total = $derived(items.filter((i) => picked.includes(i.id)).reduce((s, i) => s + i.bytes, 0));
	const needCode = $derived(items.some((i) => i.code && picked.includes(i.id)));
	const withTotp = $derived(page.data.confirmWith?.totp ?? true);
	let supported = $state(false);
	onMount(() => (supported = passkeySupport() === 'ok'));
	const canPasskey = $derived(!!page.data.confirmWith?.passkey && supported);

	async function open() {
		const mine = ++ask;
		p = null;
		error = '';
		code = '';
		dlg?.showModal();
		try {
			const body = new FormData();
			body.set('fix', fix);
			const r = /** @type {any} */ (deserialize(await (await fetch('/maszyna/diagnostyka?/plan', { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } })).text()));
			if (mine !== ask) return;
			if (r.type !== 'success') error = r.data?.actError ?? 'Panel nie dostał odpowiedzi. Sprawdź połączenie i spróbuj ponownie.';
			else {
				p = r.data.plan;
				picked = p.items.filter((/** @type {any} */ i) => i.on).map((/** @type {any} */ i) => i.id);
			}
		} catch {
			if (mine === ask) error = 'Panel nie dostał odpowiedzi. Sprawdź połączenie i spróbuj ponownie.';
		}
	}
	async function withPasskey() {
		error = '';
		busy = true;
		const r = await passkeyConfirm();
		busy = false;
		if (!r.ok) return (error = r.error ?? '');
		code = r.token;
		// The hidden field takes the token on the next frame.
		requestAnimationFrame(() => formEl?.requestSubmit());
	}
	const tr = useTr();
</script>

<span class="rp">
	<button type="button" class:primary disabled={disabled || !!why || busy} aria-describedby={why ? id + 'w' : undefined} onclick={open}><Icon name={busy ? 'spinner' : info.icon} size={16} class={busy ? 'spin' : ''} />{tr(info.label)}{#if info.interrupts}<span class="int" title={tr('Przerywa oglądanie')}><Icon name="pause" size={14} /></span>{/if}</button>
	{#if why}<span class="why" id="{id}w"><Icon name="lock" size={13} />{tr(why)}</span>{/if}
</span>

<dialog bind:this={dlg} aria-labelledby="{id}t" oncancel={(e) => busy && e.preventDefault()} onclose={() => ask++} onclick={(e) => e.target === dlg && !busy && dlg?.close()}>
	<form
		bind:this={formEl}
		method="POST"
		action="/maszyna/diagnostyka?/repair"
		use:enhance={() => {
			busy = true;
			return async ({ result, update }) => {
				busy = false;
				code = '';
				if (result.type === 'failure') {
					error = String(/** @type {any} */ (result.data)?.actError ?? 'Naprawa się nie udała.');
					return;
				}
				dlg?.close();
				if (result.type !== 'success') return toast('bad', 'Naprawa: brak odpowiedzi', 'Panel nie dostał odpowiedzi. Sprawdź maszynę jeszcze raz.');
				const r = /** @type {any} */ (result.data)?.repair;
				await update({ reset: false });
				toast(r.level === 'ok' ? 'ok' : r.level === 'info' ? 'info' : 'bad', r.title, r.text);
				window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
			};
		}}
	>
		<input type="hidden" name="fix" value={fix} />
		<header><span class="tile" aria-hidden="true"><Icon name={info.icon} size={20} /></span><h2 id="{id}t">{tr(info.label)}</h2></header>
		{#if p?.blocked}
			<p class="note"><Icon name="info" size={16} /><span>{tr(p.blocked)}</span></p>
		{:else if p}
			<h3>{tr('Co zrobi panel')}</h3>
			<ol>{#each p.steps as s}<li>{tr(s)}</li>{/each}</ol>
			{#if p.names.length}<ul class="names">{#each p.names as n}<li><Icon name="layers" size={14} />{n}</li>{/each}</ul>{/if}
			{#if items.length}
				<div class="items">
					{#each items as i (i.id)}
						<label class="item"><input type="checkbox" name="id" value={i.id} bind:group={picked} disabled={busy} />
							<span><b>{tr(i.label)}</b><small>{tr(i.text)}</small></span><span class="num">{bytes(i.bytes)}</span></label>
					{/each}
				</div>
				<p class="sum">{tr('Zwolni się ok.')} <b>{picked.length ? bytes(total) : '0 B'}</b></p>
			{/if}
			<p class="time"><Icon name="clock" size={15} />{tr('Potrwa:')} {tr(p.time)}</p>
			{#if p.interrupts}
				<p class="note warn"><Icon name="pause" size={16} /><span><b>{tr('Przerwa w oglądaniu.')}</b> {tr(p.interrupts)}</span></p>
				<Watching />
			{:else}
				<p class="time"><Icon name="ok" size={15} />{tr('Oglądanie nie zostanie przerwane.')}</p>
			{/if}
			{#if needCode}
				{#if withTotp}
					<label class="code">{tr('Kod z aplikacji 2FA (dodatkowe zabezpieczenie)')}
						<input name="totp" bind:value={code} inputmode="numeric" autocomplete="one-time-code" required={!code.startsWith('pk:')} pattern={code.startsWith('pk:') ? undefined : '[0-9 ]{6,7}'} placeholder="123456" /></label>
				{:else}<input type="hidden" name="totp" value={code} />{/if}
				{#if canPasskey}<button type="button" onclick={withPasskey} disabled={busy}><Icon name="key" size={16} />{tr(withTotp ? 'albo potwierdź kluczem dostępu' : 'Potwierdź kluczem dostępu')}</button>
				{:else if !withTotp}<p class="note warn">{tr('To konto potwierdza ważne akcje kluczem dostępu, a ta przeglądarka albo adres go nie obsługuje. Otwórz panel przez http://localhost albo HTTPS.')}</p>{/if}
			{/if}
			<p class="audit"><Icon name="log" size={14} />{tr('Zapisze się w dzienniku zdarzeń: kto, co i kiedy.')}</p>
		{:else if !error}
			<p class="load" role="status"><Icon name="spinner" size={16} class="spin" />{tr(fix === 'disk' || fix === 'boot' ? 'Sprawdzam, co można bezpiecznie usunąć (do kilku minut)…' : 'Sprawdzam, co trzeba zrobić…')}</p>
		{/if}
		{#if error}<p class="note bad" role="alert"><Icon name="bad" size={16} /><span>{tr(error)}</span></p>{/if}
		{#if busy}<p class="load" role="status"><Icon name="spinner" size={16} class="spin" />{tr('Naprawiam i sprawdzam, czy pomogło. Nie zamykaj tej strony…')}</p>{/if}
		<div class="btns">
			<button type="button" onclick={() => dlg?.close()} disabled={busy}>{tr(p && !p.blocked ? 'Anuluj' : 'Zamknij')}</button>
			{#if p && !p.blocked}<button class="primary" disabled={busy || (items.length > 0 && !picked.length) || (needCode && !withTotp && !code)}><Icon name={busy ? 'spinner' : 'check'} size={16} class={busy ? 'spin' : ''} />{tr(busy ? 'Naprawiam…' : 'Zgadzam się, napraw')}</button>{/if}
		</div>
	</form>
</dialog>

<style>
	.rp { display: inline-flex; flex-direction: column; gap: 4px; align-self: center; max-width: 100%; }
	.why { display: inline-flex; align-items: flex-start; gap: 5px; font-size: var(--t-xs); color: var(--ink-3); max-width: 280px; line-height: 1.35; }
	.int { display: inline-flex; }
	dialog { border: 1px solid var(--line-strong); border-radius: var(--radius-lg); background: var(--surface); color: var(--ink); padding: 22px; width: min(560px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); overflow: auto; box-shadow: var(--shadow-pop); }
	dialog::backdrop { background: rgba(0, 0, 0, 0.55); }
	dialog[open] { animation: rise 0.2s var(--ease); }
	header { display: flex; gap: 12px; align-items: center; margin-bottom: 14px; }
	.tile { flex: none; width: 40px; height: 40px; border-radius: var(--radius-sm); display: grid; place-items: center; background: var(--gold-soft); color: var(--gold-ink); }
	h2 { font-size: var(--t-lg); margin: 0; }
	h3 { font-size: var(--t-xs); margin: 0 0 6px; color: var(--ink-3); text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; }
	ol { margin: 0 0 10px; padding-left: 20px; color: var(--ink-2); display: grid; gap: 4px; }
	p { margin: 8px 0; color: var(--ink-2); }
	.names { list-style: none; margin: 0 0 10px; padding: 0; display: grid; gap: 6px; font-size: var(--t-sm); }
	.names li { display: flex; gap: 8px; align-items: center; overflow-wrap: anywhere; }
	.items { display: grid; border: 1px solid var(--line); border-radius: var(--radius-sm); }
	.item { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 12px; align-items: start; padding: 10px 12px; margin: 0; cursor: pointer; font-size: var(--t-sm); }
	.item + .item { border-top: 1px solid var(--line); }
	.item input { width: 18px; height: 18px; margin-top: 2px; }
	.item b, .item small { display: block; }
	.item small { color: var(--ink-3); font-weight: 400; }
	.num { font-variant-numeric: tabular-nums; white-space: nowrap; font-weight: 600; }
	.sum { text-align: right; font-size: var(--t-sm); }
	.time, .load, .audit { display: flex; gap: 8px; align-items: center; font-size: var(--t-sm); }
	.audit { font-size: var(--t-xs); color: var(--ink-3); }
	.note { display: flex; gap: 8px; padding: 10px 12px; border-radius: var(--radius-sm); background: var(--info-soft); color: var(--ink); }
	.note.warn { background: var(--warn-soft); }
	.note.bad { background: var(--bad-soft); }
	.note :global(.ico) { flex: none; margin-top: 2px; }
	.code { margin-top: 12px; max-width: 280px; }
	.btns { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; margin-top: 16px; }
</style>
