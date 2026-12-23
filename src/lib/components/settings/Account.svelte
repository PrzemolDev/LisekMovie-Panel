<!-- "Konto i bezpieczeństwo": everything about the signed-in person's own account. -->
<script>
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { useTr } from '#lib/i18n.js';
	import { ago, when } from '#lib/format.js';
	import { passkeyAdd, passkeySupport } from '#lib/passkey-client.js';
	import { toast } from '#lib/toast.svelte.js';
	import Confirm from '../Confirm.svelte';
	import Help from '../Help.svelte';
	import Icon from '../Icon.svelte';
	import SecondCheck from '../SecondCheck.svelte';
	import Line from './Line.svelte';
	/** @type {{ data: any, form: any, at: string }} */
	let { data, form, at } = $props();
	const tr = useTr();
	const a = $derived(data.account);
	const iso = (/** @type {number} */ t) => new Date(t).toISOString();
	let pk = $state(/** @type {'ok' | 'insecure' | 'unsupported' | ''} */ (''));
	onMount(() => (pk = passkeySupport()));

	/** The one form that is open now. @type {'' | 'key' | 'password' | 'totp' | 'codes'} */
	let open = $state('');
	const toggle = (/** @type {typeof open} */ x) => (open = open === x ? '' : x);

	let code = $state('');
	let asking = $state(false);
	let busy = $state(false);
	let keyError = $state('');
	// Adding a passkey is confirmed with a 2FA code or with a passkey the account already has.
	/** @param {string} c */
	async function addPasskey(c) {
		busy = true;
		keyError = '';
		const r = await passkeyAdd(c);
		busy = false;
		if (!r.ok) return (keyError = r.error ?? '');
		code = '';
		open = '';
		toast('ok', tr('Klucz dostępu dodany. Możesz nim logować się bez hasła.'));
		await invalidateAll();
	}
	let moveCode = $state('');
	let moveAsking = $state(false);
	const fresh = $derived(form?.totpNew);
	/** The new secret stays on the page while its first code is being typed. @type {{ secret: string, qr: string }|null} */
	let moving = $state(null);
	$effect(() => {
		if (fresh) moving = fresh;
		if (form?.totpOk || form?.totpGone) moving = null;
	});
	const phone = (/** @type {string} */ label) => (/android|iphone|ipad|telefon/i.test(label) ? 'phone' : 'desktop');
	const others = $derived(a.sessions.filter((/** @type {any} */ s) => !s.here).length);
	const EVENT_ICON = /** @type {[RegExp, string, string][]} */ ([[/odrzuc|błąd|odmow/i, 'warn', 'warn'], [/klucz|hasł|2FA|kody/i, 'key', ''], [/./, 'ok', 'ok']]);
	const look = (/** @type {any} */ e) => EVENT_ICON.find(([re]) => re.test(e.result ?? '') || re.test(e.action)) ?? EVENT_ICON[2];
	const cap = (/** @type {string} */ s) => s.charAt(0).toUpperCase() + s.slice(1);
</script>

<div class="pair" id="konto">
	<section class="card">
		<header><h2>{tr('Klucze dostępu')} <Help text="Logowanie jednym dotknięciem: Windows Hello, odcisk palca, telefon albo klucz USB. Bez hasła i bez kodu 2FA, a nie da się go wyłudzić. Działa tylko pod adresem, pod którym go dodasz (http://localhost albo HTTPS)." /></h2><span class="note">{tr('logowanie jednym dotknięciem')}</span></header>
		<ul class="keys">
			{#each a.passkeys as k (k.id)}
				<li><Line icon={phone(k.name)} title={k.name} text={`dodany ${ago(iso(k.created_at))}${k.last_used_at ? `, użyty ${ago(iso(k.last_used_at))}` : ''}`}>
					<Confirm action="?/passkeyRemove{at}" totp label="Usuń" fields={{ id: k.id }} effects={[['lock', `Klucz „${k.name}” przestanie otwierać panel.`], ['info', 'Zostanie jeszcze na urządzeniu. Tam możesz go usunąć osobno.']]} title="Usuń klucz" />
				</Line></li>
			{/each}
		</ul>
		{#if !a.passkeys.length}<p class="mute">{tr('Nie masz jeszcze klucza. Dodaj go, a następnym razem zalogujesz się jednym dotknięciem.')}</p>{/if}
		{#if pk === 'ok'}
			{#if open === 'key'}
				<form class="addkey inner" onsubmit={(e) => { e.preventDefault(); addPasskey(code); }}>
					<SecondCheck bind:code bind:busy={asking} disabled={busy} label="Kod 2FA z telefonu (potwierdzenie)" onconfirm={addPasskey} />
					<p class="small mute">{tr(a.hasTotp ? 'Po potwierdzeniu przeglądarka zapyta, gdzie zapisać nowy klucz.' : 'Najpierw potwierdź kluczem, który już masz. Potem przeglądarka zapyta, gdzie zapisać nowy.')}</p>
					<div class="row">
						{#if a.hasTotp || busy}<button class="primary" disabled={busy || asking || code.replace(/\s/g, '').length < 6}>{#if busy}<Icon name="spinner" size={16} class="spin" />{tr('Czekam na klucz…')}{:else}{tr('Dodaj klucz dostępu')}{/if}</button>{/if}
						<button type="button" onclick={() => toggle('key')} disabled={busy}>{tr('Anuluj')}</button>
					</div>
				</form>
			{:else}<button class="primary start" onclick={() => toggle('key')}>{tr('Dodaj klucz')}</button>{/if}
		{:else if pk === 'insecure'}
			<p class="small mute">{tr('Pod tym adresem przeglądarka nie pozwala dodać klucza. Otwórz panel przez http://localhost (na komputerze z panelem) albo przez HTTPS.')}</p>
		{:else if pk === 'unsupported'}
			<p class="small mute">{tr('Ta przeglądarka nie obsługuje kluczy dostępu.')}</p>
		{/if}
		{#if keyError}<p class="err" role="alert">{tr(keyError)}</p>{/if}
		{#if form?.pkError}<p class="err" role="alert">{tr(form.pkError)}</p>{/if}
	</section>

	<section class="card">
		<header><h2>{tr('Hasło i kody')}</h2></header>
		{#if a.hasPassword}
			<Line icon="key" title="Hasło" text={a.pwChanged ? `zmienione ${ago(iso(a.pwChanged))}` : 'ustawione'}><button aria-expanded={open === 'password'} onclick={() => toggle('password')}>{tr('Zmień')}</button></Line>
			{#if open === 'password'}
				<form method="POST" action="?/password{at}" use:enhance={() => async ({ result, update }) => { await update(); if (result.type === 'success') { open = ''; toast('ok', String(result.data?.pwOk)); } }} class="inner">
					<label for="cur">{tr('Obecne hasło')}</label><input id="cur" name="current" type="password" autocomplete="current-password" required />
					<label for="np">{tr('Nowe hasło (min. 12 znaków)')}</label><input id="np" name="password" type="password" autocomplete="new-password" required minlength="12" />
					<label for="np2">{tr('Powtórz nowe hasło')}</label><input id="np2" name="password2" type="password" autocomplete="new-password" required minlength="12" />
					{#if form?.pwError}<p class="err" role="alert">{tr(form.pwError)}</p>{/if}
					<p class="small mute">{tr('Po zmianie panel wyloguje wszystkie inne urządzenia i zapomni zapamiętane komputery.')}</p>
					<div class="row"><button class="primary">{tr('Zmień hasło')}</button></div>
				</form>
			{/if}
		{:else}
			<Line icon="key" title="Bez hasła" text="To konto loguje się tylko kluczami dostępu, bez hasła, dlatego warto mieć dwa klucze, np. komputer i telefon. Gdy zgubisz wszystkie, uruchom odzyskaj-dostep.bat na komputerze z panelem albo poproś innego administratora o nowe zaproszenie." />
		{/if}
		<Line icon="phone" title="Aplikacja z kodami (2FA)" text={a.hasTotp ? 'włączona' : 'wyłączona'}><button aria-expanded={open === 'totp' || !!moving} onclick={() => toggle('totp')}>{tr(a.hasTotp ? 'Przenieś na inny telefon' : 'Włącz')}</button></Line>
		{#if moving}
			<form method="POST" action="?/totpFinish{at}" use:enhance={() => async ({ result, update }) => { await update({ reset: false }); moveCode = ''; if (result.type === 'success') { open = ''; toast('ok', String(result.data?.totpOk)); } }} class="inner">
				<div class="qrs"><div class="qr" aria-label={tr('Kod QR do aplikacji z kodami')}>{@html moving.qr}</div>
					<div><p>{tr('Zeskanuj ten kod aplikacją na nowym telefonie, np. Google Authenticator. Potem wpisz 6 cyfr, które pokaże.')}</p>
						<p class="small mute">{tr('Nie da się zeskanować? Przepisz:')} <code>{moving.secret}</code></p></div></div>
				<label>{tr('Kod z nowego telefonu')}<input name="code" bind:value={moveCode} inputmode="numeric" autocomplete="one-time-code" required pattern={'[0-9 ]{6,7}'} placeholder="123456" /></label>
				{#if form?.totpError}<p class="err" role="alert">{tr(form.totpError)}</p>{/if}
				<p class="small mute">{tr('Dopóki nie wpiszesz kodu, działa stary telefon.')}</p>
				<div class="row"><button class="primary">{tr('Gotowe, używaj nowego telefonu')}</button><button type="button" onclick={() => { moving = null; open = ''; }}>{tr('Anuluj')}</button></div>
			</form>
		{:else if open === 'totp'}
			<form method="POST" action="?/totpStart{at}" use:enhance={() => async ({ update }) => { await update({ reset: false }); moveCode = ''; }} class="inner">
				<SecondCheck bind:code={moveCode} bind:busy={moveAsking} label={a.hasTotp ? 'Kod z obecnego telefonu' : undefined} />
				{#if form?.totpError}<p class="err" role="alert">{tr(form.totpError)}</p>{/if}
				<p class="small mute">{tr(a.hasTotp ? 'Nie masz już starego telefonu? Zaloguj się kodem odzyskiwania i potwierdź kluczem dostępu.' : 'Kod z telefonu będzie drugim sposobem potwierdzania ważnych akcji.')}</p>
				<div class="row">{#if a.hasTotp}<button class="primary" disabled={moveAsking}>{tr('Dalej')}</button>{/if}<button type="button" onclick={() => toggle('totp')}>{tr('Anuluj')}</button></div>
			</form>
		{/if}
		{#if a.hasPassword}
			<Line icon="file" title="Kody odzyskiwania" text={`zostało ${data.recoveryLeft} z 10`} level={data.recoveryLeft < 3 ? 'warn' : undefined}><button aria-expanded={open === 'codes'} onclick={() => toggle('codes')}>{tr('Zrób nowe')}</button></Line>
			{#if form?.codes}
				<div class="inner"><p class="ok">{tr('Nowe kody (zapisz je teraz, stare już nie działają):')}</p><ol class="codes">{#each form.codes as c}<li><code>{c}</code></li>{/each}</ol></div>
			{:else if open === 'codes'}
				<form method="POST" action="?/recovery{at}" use:enhance class="inner">
					<p class="small mute">{tr('Kod odzyskiwania zastępuje kod z telefonu, gdy go zgubisz. Każdy działa raz. Wygenerowanie nowych unieważnia stare.')}</p>
					<label for="cur2">{tr('Hasło (dla potwierdzenia)')}</label><input id="cur2" name="current" type="password" autocomplete="current-password" required />
					{#if form?.rcError}<p class="err" role="alert">{tr(form.rcError)}</p>{/if}
					<div class="row"><button class="primary">{tr('Wygeneruj nowe kody')}</button><button type="button" onclick={() => toggle('codes')}>{tr('Anuluj')}</button></div>
				</form>
			{/if}
		{/if}
	</section>
</div>

<div class="pair">
	<section class="card">
		<header><h2>{tr('Gdzie jesteś zalogowany')}</h2><span class="note">{a.sessions.length} {tr(a.sessions.length === 1 ? 'urządzenie' : a.sessions.length < 5 ? 'urządzenia' : 'urządzeń')}</span></header>
		{#each a.sessions as s (s.id)}
			<Line icon={phone(s.label)} level={s.here ? 'ok' : undefined} title={s.here ? 'To urządzenie' : s.label} text={s.here ? `${s.label}, aktywne teraz` : `${s.place}, ostatnio ${s.seen ? ago(iso(s.seen)) : 'nie wiadomo kiedy'}`}>
				{#if s.here}<span class="chip lvl-ok">{tr('tutaj')}</span>{:else}<form method="POST" action="?/endSession{at}" use:enhance><input type="hidden" name="id" value={s.id} /><button aria-label={tr(`Wyloguj: ${s.label}`)}>{tr('Wyloguj')}</button></form>{/if}
			</Line>
		{/each}
		{#if others}<form method="POST" action="?/endSession{at}" use:enhance class="start"><input type="hidden" name="id" value="others" /><button>{tr('Wyloguj wszystkie inne')}</button></form>{/if}
		{#if form?.sesOk}<p class="ok" role="status">{tr(form.sesOk)}</p>{/if}
		{#if form?.sesError}<p class="err" role="alert">{tr(form.sesError)}</p>{/if}
	</section>

	<section class="card">
		<header><h2>{tr('Zapamiętane komputery')} <Help text="Na zapamiętanym komputerze logujesz się samym hasłem, bez kodu 2FA, przez 30 dni. Zaznacz „Zapamiętaj ten komputer” przy logowaniu. Zmiana hasła zapomina wszystkie." /></h2></header>
		<ul class="keys">
			{#each a.devices as d (d.id)}
				<li><Line icon={phone(d.label)} title={d.label} text={`loguje się samym hasłem do ${when(iso(d.expires_at))}`}>
					<form method="POST" action="?/forgetDevice{at}" use:enhance><input type="hidden" name="id" value={d.id} /><button>{tr('Zapomnij')}</button></form>
				</Line></li>
			{/each}
		</ul>
		{#if a.devices.length > 1}<form method="POST" action="?/forgetDevice{at}" use:enhance class="start"><input type="hidden" name="id" value="all" /><button>{tr('Zapomnij wszystkie')}</button></form>{/if}
		{#if !a.devices.length}<p class="mute">{tr('Żaden komputer nie jest zapamiętany.')}</p>{/if}
		{#if form?.devOk}<p class="ok" role="status">{tr(form.devOk)}</p>{/if}
		<form method="POST" action="?/idle{at}" use:enhance class="idle">
			<label for="idle">{tr('Wyloguj, gdy nic nie robię przez')}</label>
			<select id="idle" name="minutes" value={String(a.idle)} onchange={(e) => e.currentTarget.form?.requestSubmit()}>{#each a.idles as [m, label]}<option value={String(m)}>{tr(label)}</option>{/each}</select>
			<p class="small mute">{tr('Po 7 dniach od zalogowania panel i tak poprosi o ponowne logowanie.')}</p>
		</form>
	</section>
</div>

<section class="card">
	<header><h2>{tr('Ostatnie zdarzenia na koncie')}</h2><a href="/dziennik?rodzaj=login">{tr('Cały dziennik')}</a></header>
	{#each a.events as e}
		{@const [, icon, level] = look(e)}
		<Line {icon} level={level || undefined} title={cap(tr(e.action))} text={[e.target, /^ok/.test(e.result ?? '') ? '' : e.result].filter(Boolean).join(': ')}><time class="note" datetime={iso(e.at)}>{tr(when(iso(e.at)))}</time></Line>
	{:else}<p class="mute">{tr('Jeszcze nic się nie wydarzyło.')}</p>{/each}
</section>

<section class="card">
	<header><h2>{tr('Logowanie przez GitHub')} <Help text="Zamiast hasła i kodu z telefonu możesz logować się kontem GitHub (GitHub ma własne 2FA). Działa tylko konto, które tu połączysz. Wymaga aplikacji OAuth założonej na GitHubie (zobacz instrukcję)." /></h2></header>
	{#if data.ghMessage}<p class="ok" role="status">{tr(data.ghMessage)}</p>{/if}
	{#if !data.github.enabled}
		<p class="small mute">{tr('Wyłączone. Żeby włączyć, ustaw GITHUB_OAUTH_CLIENT_ID i GITHUB_OAUTH_CLIENT_SECRET w pliku .env (instrukcja docs/USER-GUIDE.md, część „Sign in with GitHub”).')}</p>
	{:else if data.github.login}
		<Line icon="link" title={data.github.login} text="połączone konto GitHub"><form method="POST" action="?/ghUnlink{at}" use:enhance><button>{tr('Odłącz')}</button></form></Line>
	{:else}
		<Line icon="link" title="Niepołączone" text="Twoje konto panelu nie jest jeszcze połączone z GitHubem.">
			<Confirm action="?/ghLink{at}" totp label="Połącz z GitHubem" text="Tym kontem GitHub będzie można logować się do panelu bez hasła, więc najpierw potwierdź, że to ty." onDone={(r) => r?.type === 'success' && location.assign('/login/github?link=1')} />
		</Line>
	{/if}
</section>

<style>
	.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; align-items: stretch; }
	@media (max-width: 900px) { .pair { grid-template-columns: minmax(0, 1fr); } }
	header { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; justify-content: space-between; margin-bottom: 12px; }
	h2 { margin: 0; font-size: var(--t-lg); display: flex; align-items: center; gap: 8px; }
	.note { color: var(--ink-3); font-size: var(--t-sm); }
	.keys { list-style: none; margin: 0; padding: 0; }
	.inner { display: grid; gap: 8px; justify-items: stretch; margin: 0 0 14px; padding: 14px; border-radius: var(--radius); background: var(--surface-2); }
	.inner label { font-weight: 600; font-size: var(--t-sm); margin: 0; }
	.inner input { width: 100%; }
	.inner p { margin: 0; }
	.row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
	button { margin: 0; }
	.start { margin-top: 12px; }
	.idle { display: grid; gap: 8px; margin-top: 16px; }
	.idle label { font-weight: 600; margin: 0; }
	.idle p { margin: 0; }
	.ok { color: var(--ok-ink); }
	.codes { columns: 2; padding-left: 22px; margin: 0; }
	.qrs { display: flex; flex-wrap: wrap; gap: 14px; }
	.qrs > div:last-child { flex: 1; min-width: 200px; display: grid; gap: 8px; align-content: start; }
	.qr { background: #fff; padding: 8px; border-radius: var(--radius); width: 168px; flex: none; }
	.qr :global(svg) { display: block; }
	code { overflow-wrap: anywhere; }
</style>
