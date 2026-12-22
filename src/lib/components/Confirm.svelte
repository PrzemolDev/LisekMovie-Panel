<!-- An action button that asks first, in a modal: what will happen, whether watching is interrupted, then
     "Anuluj" or the action. While it runs the button shows a spinner and cannot be clicked twice; the result
     comes as a toast in plain words. A blocked action stays visible, greyed, with the reason under it. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import Icon from './Icon.svelte';
	import Watching from './Watching.svelte';
	import { toast } from '#lib/toast.svelte.js';
	import { page } from '$app/state';
	import { requiredRole, roleBlock } from '#lib/roles.js';
	import { passkeyConfirm, passkeySupport } from '#lib/passkey-client.js';
	import { onMount } from 'svelte';
	/**
	 * @type {{ action: string, label: string, text: string, fields?: Record<string, string>, danger?: boolean, primary?: boolean,
	 *   disabled?: boolean, blocked?: string|null, interrupts?: string|null, icon?: string, okText?: string,
	 *   onDone?: (r: any) => void, totp?: boolean, small?: boolean, extra?: import('svelte').Snippet }}
	 */
	let { action, label, text, fields = {}, danger = false, primary = false, disabled = false, blocked = null, interrupts = null, icon, okText, onDone, totp = false, small = false, extra } = $props();
	/** @type {HTMLDialogElement|undefined} */
	let dlg = $state();
	let busy = $state(false);
	/** While the dialog is open: ask who is watching only then. */
	let open = $state(false);
	/** The first text message in an action's answer whose key matches, e.g. repoOk or actError. @param {any} d @param {RegExp} re */
	const pick = (d, re) => Object.entries(d ?? {}).find(([k, v]) => re.test(k) && typeof v === 'string')?.[1];
	const id = 'c' + Math.random().toString(36).slice(2, 8);
	// The same rule the server checks: a role that can't do this sees the button grey, with the reason.
	const roleWhy = $derived(roleBlock(page.data.user?.role, requiredRole(page.route.id, action.replace(/^\?\/|&.*$/g, ''), (n) => (fields[n] != null ? [String(fields[n])] : []))));
	const why = $derived(roleWhy ?? blocked);
	/** @type {HTMLFormElement|undefined} */
	let formEl = $state();
	let code = $state('');
	let pkError = $state('');
	const withTotp = $derived(page.data.confirmWith?.totp ?? true);
	let supported = $state(false);
	onMount(() => (supported = passkeySupport() === 'ok'));
	const canPasskey = $derived(!!page.data.confirmWith?.passkey && supported);
	// Confirm with a passkey: the server answers a one-time "pk:…" token that goes in the 2FA field.
	async function withPasskey() {
		pkError = '';
		busy = true;
		const r = await passkeyConfirm();
		busy = false;
		if (!r.ok) return (pkError = r.error ?? '');
		code = r.token;
		formEl?.requestSubmit();
	}
	const tr = useTr();
</script>

<span class="cf">
	<button type="button" class:danger class:primary class:small disabled={disabled || !!why || busy} aria-describedby={why ? id + 'b' : undefined} onclick={() => { open = true; dlg?.showModal(); }}>
		{#if busy}<Icon name="spinner" size={16} class="spin" />{:else if icon}<Icon name={icon} size={16} />{/if}{tr(label)}{#if interrupts}<span class="int" title={tr("Przerywa oglądanie")}><Icon name="pause" size={14} /></span>{/if}
	</button>
	{#if why}<span class="why" id="{id}b"><Icon name="lock" size={13} />{tr(why)}</span>{/if}
</span>

<dialog bind:this={dlg} aria-labelledby="{id}t" class:danger onclose={() => (open = false)} onclick={(e) => e.target === dlg && !busy && dlg?.close()}>
	<form
		bind:this={formEl}
		method="POST"
		{action}
		use:enhance={() => {
			busy = true;
			return async ({ result, update }) => {
				busy = false;
				code = '';
				dlg?.close();
				await update({ reset: false });
				if (result.type === 'success') toast('ok', pick(/** @type {any} */ (result).data, /^(actOk|ok|\w+Ok)$/) ?? okText ?? `${label}: gotowe`);
				else if (result.type === 'failure') toast('bad', pick(/** @type {any} */ (result).data, /^(actError|error|err|\w+Error)$/) ?? `${label}: nie udało się`, 'Szczegóły są na stronie. Możesz spróbować jeszcze raz.');
				else if (result.type === 'error') toast('bad', `${label}: nie udało się`, 'Panel nie dostał odpowiedzi. Sprawdź połączenie i spróbuj ponownie.');
				onDone?.(result);
			};
		}}
	>
		{#each Object.entries(fields) as [k, v]}<input type="hidden" name={k} value={v} />{/each}
		<h2 id="{id}t">{tr(label)}?</h2>
		<p>{tr(text)}</p>
		{@render extra?.()}
		{#if interrupts}<p class="warnline"><Icon name="pause" size={16} /><span><b>{tr("Przerwa w oglądaniu.")}</b> {tr(interrupts)}</span></p>{#if open}<Watching />{/if}{/if}
		{#if totp}
			{#if withTotp}
				<label>{tr("Kod z aplikacji 2FA (dodatkowe zabezpieczenie)")}
					<input name="totp" bind:value={code} inputmode="numeric" autocomplete="one-time-code" required={!code.startsWith('pk:')} pattern={code.startsWith('pk:') ? undefined : '[0-9 ]{6,7}'} placeholder="123456" />
				</label>
			{:else}
				<input type="hidden" name="totp" value={code} />
			{/if}
			{#if canPasskey}
				<button type="button" class="pkc" onclick={withPasskey} disabled={busy}><Icon name="key" size={16} />{tr(withTotp ? 'albo potwierdź kluczem dostępu' : 'Potwierdź kluczem dostępu')}</button>
			{:else if !withTotp}
				<p class="warnline">{tr("To konto potwierdza ważne akcje kluczem dostępu, a ta przeglądarka albo adres go nie obsługuje. Otwórz panel przez http://localhost albo HTTPS.")}</p>
			{/if}
			{#if pkError}<p class="warnline" role="alert">{tr(pkError)}</p>{/if}
		{/if}
		<p class="audit"><Icon name="log" size={14} />{tr("Zapisze się w dzienniku zdarzeń: kto, co i kiedy.")}</p>
		<div class="row">
			<button type="button" onclick={() => dlg?.close()} disabled={busy}>{tr("Anuluj")}</button>
			<button class={danger ? 'danger' : 'primary'} disabled={busy || (totp && !withTotp && !code)}>{#if busy}<Icon name="spinner" size={16} class="spin" />{tr("Wysyłam…")}{:else}{tr(label)}{/if}</button>
		</div>
	</form>
</dialog>

<style>
	.cf { display: inline-flex; flex-direction: column; gap: 4px; max-width: 100%; }
	.why { display: inline-flex; align-items: flex-start; gap: 5px; font-size: var(--t-xs); color: var(--ink-3); max-width: 280px; line-height: 1.35; }
	.why :global(.ico) { margin-top: 2px; }
	.int { display: inline-flex; color: var(--warn-ink); }
	.pkc { margin-top: 8px; }
	button.small { min-height: 32px; padding: 0 12px; font-size: var(--t-xs); }
	dialog { border: 1px solid var(--line-strong); border-radius: var(--radius-lg); background: var(--surface); color: var(--ink); padding: 22px; width: min(480px, calc(100vw - 24px)); box-shadow: var(--shadow-pop); }
	dialog.danger { border-color: var(--danger-line); }
	dialog::backdrop { background: rgba(0, 0, 0, 0.55); }
	dialog[open] { animation: rise 0.2s var(--ease); }
	h2 { font-size: var(--t-lg); margin-bottom: 8px; }
	p { margin: 6px 0; color: var(--ink-2); }
	.warnline { display: flex; gap: 8px; padding: 10px 12px; border-radius: var(--radius-sm); background: var(--warn-soft); color: var(--ink); }
	.warnline :global(.ico) { color: var(--warn-ink); margin-top: 2px; }
	.audit { display: flex; gap: 6px; align-items: center; font-size: var(--t-xs); color: var(--ink-3); }
	label { margin-top: 12px; max-width: 260px; }
	.row { display: flex; gap: 8px; justify-content: flex-end; margin-top: 16px; flex-wrap: wrap; }
</style>
