<script>
	import { useTr } from '#lib/i18n.js';
	import AuthCard from '#lib/components/AuthCard.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { onMount } from 'svelte';
	import { passkeySignup, passkeySupport } from '#lib/passkey-client.js';
	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	let pk = $state(/** @type {'ok' | 'insecure' | 'unsupported' | ''} */ (''));
	/** How the new account will sign in: a passkey (when the browser can) or a password + 2FA code. */
	let how = $state(/** @type {'passkey' | 'password'} */ ('password'));
	// Filled in already by the server, so an invite link shows its code before the scripts load.
	// svelte-ignore state_referenced_locally
	let code = $state(form?.code ?? data.code ?? '');
	// svelte-ignore state_referenced_locally
	let name = $state(form?.name ?? '');
	let pkBusy = $state(false);
	let pkError = $state('');
	onMount(() => {
		pk = passkeySupport();
		// After a failed password form, stay on the password way with what was typed.
		if (pk === 'ok' && !form?.error) how = 'passkey';
	});
	/** @param {SubmitEvent} e */
	async function createWithPasskey(e) {
		if (how !== 'passkey') return;
		e.preventDefault();
		pkBusy = true;
		pkError = '';
		const r = await passkeySignup(code, name.trim());
		pkBusy = false;
		if (r.ok) location.assign(r.next ?? '/');
		else pkError = r.error ?? '';
	}
	let importing = $state(false);
	/** The panel starts again with the old computer's data: go to its sign-in page as soon as it answers. */
	onMount(() => {
		if (form?.imported !== 'restarting') return;
		const t = setInterval(async () => {
			const r = await fetch('/login', { cache: 'no-store', redirect: 'manual' }).catch(() => null);
			if (r?.status === 200) location.assign('/login');
		}, 2000);
		return () => clearInterval(t);
	});
	const tr = useTr();
</script>

<AuthCard wide title={data.step === 'totp' ? 'Połącz telefon' : data.invited ? 'Dołącz do panelu' : 'Załóż konto'} step={data.step === 'totp' ? 2 : 1} steps={['Konto', 'Telefon (2FA)', 'Kody odzyskiwania']}>
	{#if form?.imported}
		<p class="sub" role="status">{tr(form.imported === 'restarting' ? 'Dane wczytane. Panel uruchamia się ponownie, za chwilę zobaczysz stronę logowania.' : 'Dane wczytane. Zamknij panel i uruchom go jeszcze raz.')}</p>
		<p class="sub">{tr('Zaloguj się tak samo jak na starym komputerze.')}</p>
		{#if form.byHand?.length}<p class="err">{tr('Tych ustawień panel nie mógł zapisać sam, dopisz je w pliku .env:')} <code>{form.byHand.join(', ')}</code></p>{/if}
	{:else if data.step === 'totp'}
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
			<p class="sub">{tr("Administrator panelu zaprosił cię. Wpisz kod z zaproszenia i wybierz, jak chcesz się logować.")}</p>
		{:else}
			<p class="sub">{tr("Panel nie ma jeszcze żadnego konta ani domyślnego hasła. Załóż swoje.")}</p>
		{/if}
		<form method="POST" action={data.invited ? "?zaproszenie&/start" : "?/start"} onsubmit={createWithPasskey}>
			{#if data.invited}
				<label for="code">{tr("Kod zaproszenia")}</label>
				<input id="code" name="code" required autocomplete="off" bind:value={code} placeholder={tr("np. K7PQ-2M9X-4TRA")} />
				<p class="small mute">{tr("Działa tylko raz. Kod od administratora jest ważny 48 godzin, a kod z odzyskiwania dostępu godzinę.")}</p>
			{:else}
				<label for="code">{tr("Kod pierwszego uruchomienia")}</label>
				<input id="code" name="code" required autocomplete="off" bind:value={code} placeholder={tr("np. 3F9A1C0B7E")} />
				<p class="small mute">{tr("Widać go w czarnym oknie, w którym uruchomiłeś panel, oraz w pliku")} <code>{tr("data/KOD-PIERWSZEGO-URUCHOMIENIA.txt")}</code>{tr(". Dzięki niemu nikt inny nie założy konta przed tobą.")}</p>
			{/if}
			<label for="name">{tr("Nazwa użytkownika")}</label>
			<input id="name" name="name" required autocomplete="username" bind:value={name} />
			<fieldset class="how">
				<legend>{tr("Jak chcesz się logować?")}</legend>
				<label class="opt" class:on={how === 'passkey'} class:off={pk !== 'ok'}>
					<input type="radio" name="how" value="passkey" bind:group={how} disabled={pk !== 'ok'} />
					<span><b><Icon name="key" size={15} />{tr("Klucz dostępu (passkey)")}</b>{#if pk === 'ok'}<span class="xs">{tr("Polecane. Windows Hello, odcisk palca albo telefon. Bez hasła i bez kodu z telefonu.")}</span>{:else if pk === 'insecure'}<span class="xs">{tr("Niedostępne pod tym adresem: działa tylko przez http://localhost albo HTTPS.")}</span>{:else}<span class="xs">{tr("Ta przeglądarka nie obsługuje kluczy dostępu.")}</span>{/if}</span>
				</label>
				<label class="opt" class:on={how === 'password'}>
					<input type="radio" name="how" value="password" bind:group={how} />
					<span><b><Icon name="lock" size={15} />{tr("Hasło + kod z telefonu")}</b><span class="xs">{tr("Działa wszędzie, także z telefonu w sieci domowej. Potrzebna aplikacja z kodami 2FA.")}</span></span>
				</label>
			</fieldset>
			{#if how === 'password'}
				<label for="password">{tr("Hasło (min. 12 znaków)")}</label>
				<input id="password" name="password" type="password" required minlength="12" autocomplete="new-password" />
				<label for="password2">{tr("Powtórz hasło")}</label>
				<input id="password2" name="password2" type="password" required minlength="12" autocomplete="new-password" />
			{/if}
			{#if form?.error}<p class="err" role="alert">{tr(form.error)}</p>{/if}
			{#if pkError}<p class="err" role="alert">{tr(pkError)}</p>{/if}
			{#if how === 'passkey'}
				<button class="primary" disabled={pkBusy}>{#if pkBusy}<Icon name="spinner" size={16} class="spin" />{tr("Czekam na klucz…")}{:else}<Icon name="key" size={16} />{tr("Utwórz konto z kluczem")}{/if}</button>
				<p class="xs mute">{tr("Przeglądarka zapyta o Windows Hello, odcisk palca albo telefon. Klucz dostępu działa tylko pod tym adresem panelu. Warto potem dodać drugi klucz, np. na telefonie (Ustawienia → Konto).")}</p>
			{:else}
				<button class="primary">{tr("Dalej")}</button>
			{/if}
		</form>
		{#if !data.invited}
			<details class="move" open={!!form?.importError}>
				<summary>{tr("Mam plik z panelu na innym komputerze")}</summary>
				<p class="small mute">{tr("Nie zakładaj wtedy nowego konta. Panel przejmie konta, ustawienia, historię i połączenie z maszyną.")}</p>
				<form method="POST" action="?/importFile" enctype="multipart/form-data" onsubmit={() => (importing = true)}>
					<label for="icode">{tr("Kod pierwszego uruchomienia")}</label>
					<input id="icode" name="code" required autocomplete="off" />
					<label for="ifile">{tr("Plik z końcówką .lmpanel")}</label>
					<input id="ifile" name="file" type="file" accept=".lmpanel" required />
					<label for="ipw">{tr("Hasło do pliku")}</label>
					<input id="ipw" name="filePassword" type="password" autocomplete="off" required />
					{#if form?.importError}<p class="err" role="alert">{tr(form.importError)}</p>{/if}
					<button disabled={importing}>{#if importing}<Icon name="spinner" size={16} class="spin" />{/if}{tr("Wczytaj dane")}</button>
				</form>
			</details>
		{/if}
	{/if}
</AuthCard>

<style>
	.sub { color: var(--ink-2); margin: 6px 0 0; }
	.qr { background: #fff; padding: 10px; border-radius: var(--radius); width: 220px; margin: 10px auto; }
	.qr :global(svg) { display: block; width: 200px; height: 200px; }
	ol { padding-left: 22px; }
	.move { margin-top: 18px; border-top: 1px solid var(--line); padding-top: 14px; }
	.move button { margin-top: 14px; }
	.move summary { cursor: pointer; font-weight: 600; min-height: 32px; }
	.how { border: 0; padding: 0; margin: 14px 0 0; display: grid; gap: 8px; }
	.how legend { font-weight: 600; font-size: var(--t-sm); margin-bottom: 6px; }
	.opt { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border: 1px solid var(--line); border-radius: var(--radius); cursor: pointer; font-weight: 400; margin: 0; }
	.opt.on { border-color: var(--gold); background: var(--gold-soft, rgba(189, 162, 77, 0.08)); }
	.opt.off { opacity: 0.6; cursor: default; }
	.opt input { width: auto; min-height: 0; margin-top: 3px; }
	.opt > span { display: flex; flex-direction: column; gap: 2px; }
	.opt b { display: inline-flex; gap: 6px; align-items: center; }
	.opt .xs { color: var(--ink-2); }
</style>
