<script>
	import { useTr } from '#lib/i18n.js';
	import AuthCard from '#lib/components/AuthCard.svelte';
	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const tr = useTr();
</script>

<AuthCard wide title={data.step === 'totp' ? 'Połącz telefon' : data.invited ? 'Dołącz do panelu' : 'Załóż konto'} step={data.step === 'totp' ? 2 : 1} steps={['Konto', 'Telefon (2FA)', 'Kody odzyskiwania']}>
	{#if data.step === 'totp'}
		{#if data.role}<p class="sub">{tr("Twoja rola w panelu:")} <b>{tr(data.role)}</b>.</p>{/if}
		<p class="sub">{tr("Druga warstwa ochrony: oprócz hasła będziesz wpisywać 6-cyfrowy kod z telefonu.")}</p>
		<ol>
			<li>{tr("Zainstaluj na telefonie aplikację z kodami, np.")} <b>{tr("Google Authenticator")}</b>, <b>{tr("Microsoft Authenticator")}</b> {tr("albo")} <b>{tr("Aegis")}</b>.</li>
			<li>{tr("W aplikacji wybierz „Dodaj” i zeskanuj ten kod QR:")}</li>
		</ol>
		<div class="qr">{@html tr(data.qr)}</div>
		<p class="small mute">{tr("Nie da się zeskanować? Wpisz ręcznie klucz:")} <code>{tr(data.secret)}</code></p>
		<form method="POST" action="?/confirm">
			<label for="totp">{tr("3. Wpisz 6 cyfr, które pokazuje aplikacja")}</label>
			<input id="totp" name="totp" inputmode="numeric" autocomplete="one-time-code" required placeholder="123456" />
			{#if form?.error}<p class="err" role="alert">{tr(form.error)}</p>{/if}
			<button class="primary">{tr("Potwierdź")}</button>
		</form>
	{:else}
		{#if data.invited}
			<p class="sub">{tr("Administrator panelu zaprosił cię. Wpisz kod z zaproszenia i ustaw swoje hasło.")}</p>
		{:else}
			<p class="sub">{tr("Panel nie ma jeszcze żadnego konta ani domyślnego hasła. Załóż swoje.")}</p>
		{/if}
		<form method="POST" action={data.invited ? "?zaproszenie&/start" : "?/start"}>
			{#if data.invited}
				<label for="code">{tr("Kod zaproszenia")}</label>
				<input id="code" name="code" required autocomplete="off" value={data.code} placeholder={tr("np. K7PQ-2M9X-4TRA")} />
				<p class="small mute">{tr("Dostałeś go od administratora. Działa raz i tylko przez 48 godzin.")}</p>
			{:else}
				<label for="code">{tr("Kod pierwszego uruchomienia")}</label>
				<input id="code" name="code" required autocomplete="off" placeholder={tr("np. 3F9A1C0B7E")} />
				<p class="small mute">{tr("Widać go w czarnym oknie, w którym uruchomiłeś panel, oraz w pliku")} <code>{tr("data/KOD-PIERWSZEGO-URUCHOMIENIA.txt")}</code>{tr(". Dzięki niemu nikt inny nie założy konta przed tobą.")}</p>
			{/if}
			<label for="name">{tr("Nazwa użytkownika")}</label>
			<input id="name" name="name" required autocomplete="username" value={form?.name ?? ''} />
			<label for="password">{tr("Hasło (min. 12 znaków)")}</label>
			<input id="password" name="password" type="password" required minlength="12" autocomplete="new-password" />
			<label for="password2">{tr("Powtórz hasło")}</label>
			<input id="password2" name="password2" type="password" required minlength="12" autocomplete="new-password" />
			{#if form?.error}<p class="err" role="alert">{tr(form.error)}</p>{/if}
			<button class="primary">{tr("Dalej")}</button>
		</form>
	{/if}
</AuthCard>

<style>
	.sub { color: var(--ink-2); margin: 6px 0 0; }
	.qr { background: #fff; padding: 10px; border-radius: var(--radius); width: 220px; margin: 10px auto; }
	.qr :global(svg) { display: block; width: 200px; height: 200px; }
	ol { padding-left: 22px; }
</style>
