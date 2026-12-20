<script>
	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import AuthCard from '#lib/components/AuthCard.svelte';
	import Icon from '#lib/components/Icon.svelte';
	/** @type {{ form: any, data: any }} */
	let { form, data } = $props();
	let busy = $state(false);
	const tr = useTr();
</script>

<AuthCard title="Zaloguj się" sub="Wewnętrzny panel projektu LisekMovie: stan aplikacji, testów i serwera.">
	{#if data.ghMessage}<p class="err" role="alert">{tr(data.ghMessage)}</p>{/if}
	{#if data.github}<a class="btn gh" href="/login/github" data-sveltekit-reload><Icon name="user" size={16} />{tr("Zaloguj przez GitHub")}</a><p class="or xs mute"><span>{tr("albo nazwą i hasłem")}</span></p>{/if}
	<form method="POST" use:enhance={() => { busy = true; return async ({ update }) => { await update(); busy = false; }; }}>
		<label for="name">{tr("Nazwa użytkownika")}</label>
		<input id="name" name="name" autocomplete="username" required value={form?.name ?? ''} />
		<label for="password">{tr("Hasło")}</label>
		<input id="password" name="password" type="password" autocomplete="current-password" required />
		<label for="code">{tr("Kod 2FA z telefonu")}</label>
		<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required placeholder={tr("6 cyfr")} />
		<p class="xs mute hint">{tr("Kod z aplikacji (Google Authenticator, Microsoft Authenticator, Aegis…). Zgubiony telefon? Wpisz tu jeden z kodów odzyskiwania, np.")} <code>{tr("k3mf-9qtx-a7pe")}</code>.</p>
		{#if form?.error}<p class="err small" role="alert"><Icon name="bad" size={14} />{tr(form.error)}</p>{/if}
		<button class="primary" disabled={busy}>{#if busy}<Icon name="spinner" size={16} class="spin" />{tr("Sprawdzam…")}{:else}{tr("Zaloguj")}<Icon name="chevron" size={16} />{/if}</button>
	</form>
	<p class="xs mute invite">{tr("Masz kod zaproszenia?")} <a href="/setup?zaproszenie">{tr("Dołącz do panelu")}</a></p>
</AuthCard>

<style>
	.invite { margin-top: 14px; text-align: center; }
	.gh { display: flex; width: 100%; min-height: 44px; margin: 16px 0 4px; }
	.or { display: flex; align-items: center; gap: 10px; margin: 14px 0 0; }
	.or::before, .or::after { content: ''; flex: 1; border-top: 1px solid var(--line); }
	.hint { margin-top: 8px; }
	.err { display: flex; gap: 6px; align-items: center; margin-top: 12px; }
</style>
