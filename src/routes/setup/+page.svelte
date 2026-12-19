<script>
	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
</script>

<div class="auth card">
	<img src="/logo.svg" alt="" width="72" height="72" style="display:block;margin:0 auto 8px" />
	<h1>Pierwsze uruchomienie</h1>
	{#if data.step === 'totp'}
		<h2>Krok 2 z 3: telefon (2FA)</h2>
		<p>Druga warstwa ochrony: oprócz hasła będziesz wpisywać 6-cyfrowy kod z telefonu.</p>
		<ol>
			<li>Zainstaluj na telefonie aplikację z kodami, np. <b>Google Authenticator</b>, <b>Microsoft Authenticator</b> albo <b>Aegis</b>.</li>
			<li>W aplikacji wybierz „Dodaj” i zeskanuj ten kod QR:</li>
		</ol>
		<div class="qr">{@html data.qr}</div>
		<p class="small mute">Nie da się zeskanować? Wpisz ręcznie klucz: <code>{data.secret}</code></p>
		<form method="POST" action="?/confirm">
			<label for="totp">3. Wpisz 6 cyfr, które pokazuje aplikacja</label>
			<input id="totp" name="totp" inputmode="numeric" autocomplete="one-time-code" required placeholder="123456" />
			{#if form?.error}<p class="err" role="alert">{form.error}</p>{/if}
			<button class="primary">Potwierdź</button>
		</form>
	{:else}
		<h2>Krok 1 z 3: konto</h2>
		<p>Panel nie ma jeszcze żadnego konta ani domyślnego hasła. Załóż swoje.</p>
		<form method="POST" action="?/start">
			<label for="code">Kod pierwszego uruchomienia</label>
			<input id="code" name="code" required autocomplete="off" placeholder="np. 3F9A1C0B7E" />
			<p class="small mute">Widać go w czarnym oknie, w którym uruchomiłeś panel, oraz w pliku <code>data/KOD-PIERWSZEGO-URUCHOMIENIA.txt</code>. Dzięki niemu nikt inny nie założy konta przed tobą.</p>
			<label for="name">Nazwa użytkownika</label>
			<input id="name" name="name" required autocomplete="username" value={form?.name ?? ''} />
			<label for="password">Hasło (min. 12 znaków)</label>
			<input id="password" name="password" type="password" required minlength="12" autocomplete="new-password" />
			<label for="password2">Powtórz hasło</label>
			<input id="password2" name="password2" type="password" required minlength="12" autocomplete="new-password" />
			{#if form?.error}<p class="err" role="alert">{form.error}</p>{/if}
			<button class="primary">Dalej</button>
		</form>
	{/if}
</div>

<style>
	.auth { max-width: 520px; margin: 6vh auto; }
	h2 { margin: 14px 0 6px; color: var(--gold-ink); }
	button { margin-top: 16px; }
	.qr { background: #fff; padding: 10px; border-radius: 12px; width: 220px; margin: 10px 0; }
	.qr :global(svg) { display: block; width: 200px; height: 200px; }
	ol { padding-left: 22px; }
</style>
