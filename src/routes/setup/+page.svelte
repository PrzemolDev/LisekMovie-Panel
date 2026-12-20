<script>
	import AuthCard from '#lib/components/AuthCard.svelte';
	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
</script>

<AuthCard wide title={data.step === 'totp' ? 'Połącz telefon' : data.invited ? 'Dołącz do panelu' : 'Załóż konto'} step={data.step === 'totp' ? 2 : 1} steps={['Konto', 'Telefon (2FA)', 'Kody odzyskiwania']}>
	{#if data.step === 'totp'}
		{#if data.role}<p class="sub">Twoja rola w panelu: <b>{data.role}</b>.</p>{/if}
		<p class="sub">Druga warstwa ochrony: oprócz hasła będziesz wpisywać 6-cyfrowy kod z telefonu.</p>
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
		{#if data.invited}
			<p class="sub">Administrator panelu zaprosił cię. Wpisz kod z zaproszenia i ustaw swoje hasło.</p>
		{:else}
			<p class="sub">Panel nie ma jeszcze żadnego konta ani domyślnego hasła. Załóż swoje.</p>
		{/if}
		<form method="POST" action={data.invited ? "?zaproszenie&/start" : "?/start"}>
			{#if data.invited}
				<label for="code">Kod zaproszenia</label>
				<input id="code" name="code" required autocomplete="off" value={data.code} placeholder="np. K7PQ-2M9X-4TRA" />
				<p class="small mute">Dostałeś go od administratora. Działa raz i tylko przez 48 godzin.</p>
			{:else}
				<label for="code">Kod pierwszego uruchomienia</label>
				<input id="code" name="code" required autocomplete="off" placeholder="np. 3F9A1C0B7E" />
				<p class="small mute">Widać go w czarnym oknie, w którym uruchomiłeś panel, oraz w pliku <code>data/KOD-PIERWSZEGO-URUCHOMIENIA.txt</code>. Dzięki niemu nikt inny nie założy konta przed tobą.</p>
			{/if}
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
</AuthCard>

<style>
	.sub { color: var(--ink-2); margin: 6px 0 0; }
	.qr { background: #fff; padding: 10px; border-radius: var(--radius); width: 220px; margin: 10px auto; }
	.qr :global(svg) { display: block; width: 200px; height: 200px; }
	ol { padding-left: 22px; }
</style>
