<script>
	// The second check before an important action: a 2FA code, or one of the person's passkeys. Used by every
	// form that asks for a code, so both ways always work the same. Sends the field "totp": the 6 digits, or
	// the one-time "pk:…" token the server gives after a passkey (see checkReauth).
	import { onMount, tick } from 'svelte';
	import { page } from '$app/state';
	import { useTr } from '#lib/i18n.js';
	import { passkeyConfirm, passkeySupport } from '#lib/passkey-client.js';
	import Icon from './Icon.svelte';

	/**
	 * `code`: the value to send; clear it after sending. `ready`: something to send is there (or is typed).
	 * `onconfirm`: what to do after a passkey instead of sending the surrounding form.
	 * @type {{ code?: string, ready?: boolean, busy?: boolean, label?: string, disabled?: boolean, onconfirm?: (token: string) => any }}
	 */
	let { code = $bindable(''), ready = $bindable(false), busy = $bindable(false), label = 'Kod z aplikacji 2FA (dodatkowe zabezpieczenie)', disabled = false, onconfirm } = $props();
	const withTotp = $derived(page.data.confirmWith?.totp ?? true);
	const hasKey = $derived(!!page.data.confirmWith?.passkey);
	let support = $state(/** @type {'ok' | 'insecure' | 'unsupported' | ''} */ (''));
	onMount(() => (support = passkeySupport()));
	const canPasskey = $derived(hasKey && support === 'ok');
	const confirmed = $derived(code.startsWith('pk:'));
	let error = $state('');
	/** @type {HTMLDivElement|undefined} */
	let root = $state();
	$effect(() => {
		ready = withTotp || confirmed;
	});

	async function withPasskey() {
		error = '';
		const form = root?.closest('form');
		// Other empty fields (e.g. the password) first: the confirmation is short-lived.
		const missing = [...(form?.elements ?? [])].find((e) => e instanceof HTMLInputElement && e.name !== 'totp' && !e.checkValidity());
		if (missing) return /** @type {HTMLInputElement} */ (missing).reportValidity();
		busy = true;
		const r = await passkeyConfirm();
		busy = false;
		if (!r.ok) return (error = r.error ?? '');
		if (onconfirm) return onconfirm(r.token);
		code = r.token;
		await tick(); // the field must hold the token before the form is read
		form?.requestSubmit();
	}
	const tr = useTr();
</script>

<div class="second" bind:this={root}>
	{#if confirmed}
		<input type="hidden" name="totp" value={code} />
		<p class="done"><Icon name="ok" size={16} />{tr('Potwierdzono kluczem dostępu')}</p>
	{:else}
		{#if withTotp}
			<label>{tr(label)}
				<input name="totp" bind:value={code} inputmode="numeric" autocomplete="one-time-code" required pattern={'[0-9 ]{6,7}'} placeholder="123456" />
			</label>
		{/if}
		{#if canPasskey}
			<button type="button" onclick={withPasskey} disabled={busy || disabled}><Icon name={busy ? 'spinner' : 'key'} size={16} class={busy ? 'spin' : ''} />{tr(busy ? 'Czekam na klucz…' : withTotp ? 'albo potwierdź kluczem dostępu' : 'Potwierdź kluczem dostępu')}</button>
		{:else if hasKey && support}
			<p class="hint">{tr(withTotp ? 'Klucz dostępu działa tylko przez http://localhost albo HTTPS i w przeglądarce, która go obsługuje. Tutaj wpisz kod.' : 'To konto potwierdza ważne akcje kluczem dostępu, a ta przeglądarka albo adres go nie obsługuje. Otwórz panel przez http://localhost albo HTTPS.')}</p>
		{/if}
	{/if}
	{#if error}<p class="fault" role="alert"><Icon name="bad" size={16} /><span>{tr(error)}</span></p>{/if}
</div>

<style>
	.second { display: grid; gap: 8px; justify-items: start; margin: 12px 0; max-width: 340px; }
	label { display: grid; gap: 6px; width: 100%; font-size: var(--t-sm); font-weight: 600; }
	button { min-height: 44px; }
	p { margin: 0; font-size: var(--t-sm); }
	.done, .fault { display: flex; gap: 6px; align-items: flex-start; }
	.done { color: var(--ok-ink); }
	.fault { color: var(--bad-ink); }
	.hint { color: var(--ink-3); }
	.done :global(.ico), .fault :global(.ico) { flex: none; margin-top: 2px; }
</style>
