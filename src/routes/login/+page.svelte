<script>
	import { enhance } from '$app/forms';
	/** @type {{ form: any, data: any }} */
	let { form, data } = $props();
	let busy = $state(false);
</script>

<div class="auth card">
	<img class="logo" src="/logo.svg" alt="" width="96" height="96" />
	<h1>LisekMovie <span>Panel</span></h1>
	<p class="mute">Wewnętrzny panel projektu. Zaloguj się, żeby zobaczyć stan aplikacji.</p>
	{#if data.ghMessage}<p class="err" role="alert">{data.ghMessage}</p>{/if}
	{#if data.github}<a class="btn gh" href="/login/github" data-sveltekit-reload>Zaloguj przez GitHub</a><p class="or small mute">albo nazwą i hasłem:</p>{/if}
	<form method="POST" use:enhance={() => { busy = true; return async ({ update }) => { await update(); busy = false; }; }}>
		<label for="name">Nazwa użytkownika</label>
		<input id="name" name="name" autocomplete="username" required value={form?.name ?? ''} />
		<label for="password">Hasło</label>
		<input id="password" name="password" type="password" autocomplete="current-password" required />
		<label for="code">Kod 2FA z telefonu</label>
		<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required placeholder="6 cyfr" />
		<p class="small mute">Kod z aplikacji (Google Authenticator, Microsoft Authenticator, Aegis…). Zgubiłeś telefon? Wpisz tu jeden z kodów odzyskiwania, np. <code>k3mf-9qtx-a7pe</code>.</p>
		{#if form?.error}<p class="err" role="alert">{form.error}</p>{/if}
		<button class="primary" disabled={busy}>{busy ? 'Sprawdzam…' : 'Zaloguj'}</button>
	</form>
</div>

<style>
	.auth { max-width: 440px; margin: 10vh auto; }
	.gh { display: flex; align-items: center; justify-content: center; min-height: 40px; margin: 12px 0 4px; }
	.or { text-align: center; margin: 6px 0; }
	.logo { display: block; width: 96px; height: 96px; margin: 0 auto 8px; filter: drop-shadow(0 0 14px rgba(189, 162, 77, 0.35)); }
	h1 { font-size: 30px; } h1 span { color: var(--gold); }
	button { margin-top: 16px; width: 100%; justify-content: center; }
</style>
