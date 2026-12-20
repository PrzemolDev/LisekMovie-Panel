<script>
	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import AuthCard from '#lib/components/AuthCard.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { passkeyLogin, passkeySupport } from '#lib/passkey-client.js';
	/** @type {{ form: any, data: any }} */
	let { form, data } = $props();
	let busy = $state(false);
	let pk = $state(/** @type {'ok' | 'insecure' | 'unsupported' | ''} */ (''));
	let pkBusy = $state(false);
	let pkError = $state('');
	let name = $state('');
	onMount(() => {
		pk = passkeySupport();
		name = form?.name ?? data.trustedName ?? '';
	});
	// On a remembered computer the 2FA code is not needed for that person.
	const remembered = $derived(!!data.trustedName && name.trim() === data.trustedName);
	async function withPasskey() {
		pkBusy = true;
		pkError = '';
		const r = await passkeyLogin(page.url.searchParams.get('next') ?? '/');
		pkBusy = false;
		if (r.ok) location.assign(r.next ?? '/');
		else pkError = r.error ?? '';
	}
	const tr = useTr();
</script>

<AuthCard title="Zaloguj się" sub="Wewnętrzny panel projektu LisekMovie: stan aplikacji, testów i serwera.">
	{#if data.ghMessage}<p class="err" role="alert">{tr(data.ghMessage)}</p>{/if}
	{#if pk === 'ok'}
		<button type="button" class="primary pkb" onclick={withPasskey} disabled={pkBusy}>{#if pkBusy}<Icon name="spinner" size={16} class="spin" />{tr("Czekam na klucz…")}{:else}<Icon name="key" size={16} />{tr("Zaloguj kluczem dostępu")}{/if}</button>
		<p class="xs mute center">{tr("Windows Hello, odcisk palca albo telefon. Bez hasła i bez kodu.")}</p>
		{#if pkError}<p class="err small" role="alert"><Icon name="bad" size={14} />{tr(pkError)}</p>{/if}
	{/if}
	{#if data.github}<a class="btn gh" href="/login/github" data-sveltekit-reload><Icon name="user" size={16} />{tr("Zaloguj przez GitHub")}</a>{/if}
	{#if pk === 'ok' || data.github}<p class="or xs mute"><span>{tr("albo nazwą i hasłem")}</span></p>{/if}
	<form method="POST" use:enhance={() => { busy = true; return async ({ update }) => { await update(); busy = false; }; }}>
		<label for="name">{tr("Nazwa użytkownika")}</label>
		<input id="name" name="name" autocomplete="username" required bind:value={name} />
		<label for="password">{tr("Hasło")}</label>
		<input id="password" name="password" type="password" autocomplete="current-password" required />
		{#if remembered}
			<p class="small mute hint rem"><Icon name="ok" size={14} />{tr("Ten komputer jest zapamiętany: kod 2FA nie jest potrzebny.")}</p>
		{:else}
			<label for="code">{tr("Kod 2FA z telefonu")}</label>
			<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required placeholder={tr("6 cyfr")} />
			<p class="xs mute hint">{tr("Kod z aplikacji (Google Authenticator, Microsoft Authenticator, Aegis…). Zgubiony telefon? Wpisz tu jeden z kodów odzyskiwania, np.")} <code>{tr("k3mf-9qtx-a7pe")}</code>.</p>
			<label class="check"><input type="checkbox" name="remember" value="1" />{tr("Zapamiętaj ten komputer na 30 dni (bez kodu 2FA)")}</label>
		{/if}
		{#if form?.error}<p class="err small" role="alert"><Icon name="bad" size={14} />{tr(form.error)}</p>{/if}
		<button class="primary" disabled={busy}>{#if busy}<Icon name="spinner" size={16} class="spin" />{tr("Sprawdzam…")}{:else}{tr("Zaloguj")}<Icon name="chevron" size={16} />{/if}</button>
	</form>
	{#if pk === 'insecure'}<p class="xs mute center pkn">{tr("Logowanie kluczem dostępu działa tylko pod adresem http://localhost albo przez HTTPS.")}</p>{/if}
	<p class="xs mute invite">{tr("Masz kod zaproszenia?")} <a href="/setup?zaproszenie">{tr("Dołącz do panelu")}</a></p>
</AuthCard>

<style>
	.invite { margin-top: 14px; text-align: center; }
	.gh { display: flex; width: 100%; min-height: 44px; margin: 16px 0 4px; }
	.or { display: flex; align-items: center; gap: 10px; margin: 14px 0 0; }
	.or::before, .or::after { content: ''; flex: 1; border-top: 1px solid var(--line); }
	.hint { margin-top: 8px; }
	.rem { display: flex; gap: 6px; align-items: center; }
	.pkb { display: flex; width: 100%; min-height: 48px; margin: 16px 0 6px; justify-content: center; }
	.center { text-align: center; margin: 0; }
	.pkn { margin-top: 14px; }
	.check { display: flex; gap: 8px; align-items: center; margin-top: 12px; font-weight: 400; }
	.check input { width: auto; min-height: 0; }
	.err { display: flex; gap: 6px; align-items: center; margin-top: 12px; }
</style>
