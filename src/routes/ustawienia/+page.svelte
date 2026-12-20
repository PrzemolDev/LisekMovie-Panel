<script>
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Status from '#lib/components/Status.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import { ago, when } from '#lib/format.js';
	import { setPref, ADVANCED_ADDS } from '#lib/prefs.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	let updating = $state(false);
	const adv = $derived(data.mode === 'advanced');
	// After "update and restart" the panel is down for a while: wait until it answers again, then reload.
	function waitForRestart() {
		let wentDown = false;
		const started = Date.now();
		const tick = async () => {
			try {
				const r = await fetch('/login', { cache: 'no-store', redirect: 'manual' });
				if (wentDown || Date.now() - started > 20000) return location.reload();
				void r;
			} catch {
				wentDown = true;
			}
			if (Date.now() - started < 10 * 60 * 1000) setTimeout(tick, 2000);
		};
		setTimeout(tick, 1500);
	}
	const LABELS = /** @type {Record<string, [string, string]>} */ ({
		pollSeconds: ['Co ile sekund sprawdzać GitHuba', 'Gdy nic się nie dzieje. Mniej = świeższe dane, ale więcej zapytań.'],
		pollBusySeconds: ['Co ile sekund, gdy testy trwają', 'Gdy coś się buduje, panel sprawdza częściej, żeby szybko pokazać wynik.'],
		dormantDays: ['Po ilu dniach repo jest „uśpione”', 'Repo bez zmian przez tyle dni dostaje łagodne przypomnienie (nie alarm).'],
		releaseHintCommits: ['Podpowiedź „pora na wydanie” po tylu zmianach', 'Gdy tyle zmian czeka na wydanie, panel podpowie, że może warto wydać nową wersję.'],
		releaseHintDays: ['…albo po tylu dniach od wydania', 'Gdy od ostatniego wydania minęło tyle dni i są jakieś zmiany.'],
		queueStuckMinutes: ['Po ilu minutach job „utknął w kolejce”', 'Gdy job czeka tak długo na maszynę GitHuba, panel to zaznaczy.']
	});
</script>

<svelte:head><title>Ustawienia · LisekMovie Panel</title></svelte:head>

<section class="section">
	<h1>Ustawienia</h1>
	<p class="lede">Wygląd, obserwowane repozytoria, powiadomienia, konto i dziennik zdarzeń.</p>
</section>

<section class="section" id="wyglad">
	<header><h2>Wygląd</h2><Help text="Te ustawienia są zapisane w tej przeglądarce (ciasteczko). Na telefonie zmienisz je też w menu „Więcej”." /></header>
	<div class="card look">
		<div class="opt">
			<span class="lbl">Tryb widoku</span>
			<div class="choices" role="group" aria-label="Tryb widoku">
				{#each [['simple', 'Prosty', 'Werdykty, najważniejsze liczby i podpowiedzi. Dla każdego.', 'eye'], ['advanced', 'Zaawansowany', 'To samo plus szczegóły techniczne (lista niżej).', 'wrench']] as [id, label, text, icon]}
					<button class="choice" class:on={data.mode === id} aria-pressed={data.mode === id} onclick={() => setPref({ mode: id }, data)}><Icon name={icon} size={18} /><span><b>{label}</b><span class="xs">{text}</span></span>{#if data.mode === id}<Icon name="check" size={16} />{/if}</button>
				{/each}
			</div>
		</div>
		<div class="opt">
			<span class="lbl">Motyw</span>
			<div class="choices three" role="group" aria-label="Motyw">
				{#each [['auto', 'Automatyczny', 'Jak w systemie', 'themeAuto'], ['dark', 'Ciemny', 'Złoto na czerni', 'moon'], ['light', 'Jasny', 'Na dzień', 'sun']] as [id, label, text, icon]}
					<button class="choice" class:on={data.theme === id} aria-pressed={data.theme === id} onclick={() => setPref({ theme: id }, data)}><Icon name={icon} size={18} /><span><b>{label}</b><span class="xs">{text}</span></span></button>
				{/each}
			</div>
		</div>
		<div class="opt">
			<span class="lbl">Gęstość</span>
			{#if adv}
				<div class="choices" role="group" aria-label="Gęstość widoku">
					{#each [['comfortable', 'Wygodna', 'Więcej miejsca, łatwiej dotknąć', 'comfortable'], ['compact', 'Zwarta', 'Więcej wierszy na ekranie', 'compact']] as [id, label, text, icon]}
						<button class="choice" class:on={(data.density ?? 'comfortable') === id} aria-pressed={(data.density ?? 'comfortable') === id} onclick={() => setPref({ density: id }, data)}><Icon name={icon} size={18} /><span><b>{label}</b><span class="xs">{text}</span></span></button>
					{/each}
				</div>
			{:else}
				<p class="small mute">Dostępna w trybie Zaawansowanym. W trybie Prostym zawsze wygodna.</p>
			{/if}
		</div>
		<details class="adds" open={adv}>
			<summary>Co dodaje tryb Zaawansowany</summary>
			<dl>{#each ADVANCED_ADDS as [where, what]}<dt>{where}</dt><dd>{what}</dd>{/each}</dl>
			<p class="xs mute">Akcje (restart, aktualizacja, ponawianie testów) są dostępne w obu trybach. Tryb zmienia tylko to, ile szczegółów widać.</p>
		</details>
	</div>
</section>

<section class="section">
	<header><h2>Repozytoria</h2><Help text="Lista repozytoriów, które panel obserwuje. Usunięcie z listy nic nie zmienia na GitHubie, panel po prostu przestaje je pokazywać." /></header>
	{#if form?.repoError}<p class="err" role="alert">{form.repoError}</p>{/if}
	{#if form?.repoOk}<p class="ok" role="status">{form.repoOk}</p>{/if}
	<div class="card flat scroll tbl">
		<table class="stack">
			<thead><tr><th>Repozytorium</th><th>Nazwa w panelu</th><th>Rodzaj</th><th>Przypięte <Help text="Przypięte aplikacje są na początku listy." /></th><th>Plik z wersją <Help text="Opcjonalnie: plik, z którego panel czyta numer wersji, np. Cargo.toml. Puste = panel szuka sam." /></th><th></th></tr></thead>
			<tbody>
				{#each data.repos as r (r.full_name)}
					<tr>
						<td><code>{r.full_name}</code></td>
						<td colspan="4">
							<form method="POST" action="?/updateRepo" use:enhance class="rowform">
								<input type="hidden" name="full_name" value={r.full_name} />
								<input name="label" value={r.label} aria-label="Nazwa w panelu" />
								<select name="kind" value={r.kind} aria-label="Rodzaj">{#each data.kinds as k}<option value={k.k}>{k.name}</option>{/each}</select>
								<label class="chk"><input type="checkbox" name="pinned" checked={!!r.pinned} /> tak</label>
								<input name="version_file" value={r.version_file ?? ''} placeholder="auto" aria-label="Plik z wersją" />
								<button><Icon name="check" size={16} />Zapisz</button>
							</form>
						</td>
						<td><Confirm action="?/deleteRepo" danger icon="trash" label="Usuń z panelu" okText="Usunięto {r.label} z panelu" fields={{ full_name: r.full_name }} text="Panel przestanie pokazywać {r.full_name}. Na GitHubie nic się nie zmienia; możesz je dodać z powrotem w każdej chwili." /></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	<form method="POST" action="?/addRepo" use:enhance class="card add">
		<h3>Dodaj repozytorium</h3>
		<div class="rowform">
			<input name="full_name" placeholder="LisekMovieApp/LisekMovie-plugin-nowy" required aria-label="Repozytorium (właściciel/nazwa)" />
			<input name="label" placeholder="Nazwa w panelu (opcjonalnie)" aria-label="Nazwa w panelu" />
			<select name="kind" aria-label="Rodzaj">{#each data.kinds as k}<option value={k.k}>{k.name}</option>{/each}</select>
			<button class="primary"><Icon name="plus" size={16} />Dodaj</button>
		</div>
		<p class="small mute">Możesz też wkleić cały adres, np. https://github.com/LisekMovieApp/LisekMovie-plugin-tmdb.</p>
	</form>
</section>

<section class="section">
	<header><h2>Progi i odświeżanie</h2></header>
	{#if form?.setError}<p class="err" role="alert">{form.setError}</p>{/if}
	{#if form?.setOk}<p class="ok" role="status">{form.setOk}</p>{/if}
	<form method="POST" action="?/settings" use:enhance class="card grid2">
		{#each Object.entries(LABELS) as [k, [label, help]]}
			<div><label for={k}>{label} <Help text={help} /></label><input id={k} name={k} type="number" value={data.settings[k]} /></div>
		{/each}
		<div><button class="primary">Zapisz ustawienia</button></div>
	</form>
</section>

<section class="section" id="powiadomienia">
	<header><h2>Powiadomienia</h2><Help text="Panel może sam dać znać, gdy coś się stanie: testy przestały przechodzić, znowu działają, wyszła nowa wersja. Wiadomość przychodzi na Discorda, na e-mail albo do innego programu (webhook). Adresy są przechowywane tylko na serwerze panelu." /></header>
	{#if form?.notifyOk}<p class="ok" role="status">{form.notifyOk}</p>{/if}
	{#if form?.notifyError}<p class="err" role="alert">{form.notifyError}</p>{/if}
	{#each Object.entries(data.notify.errors) as [k, v]}<p class="err small">Ostatnia próba ({k}) nie udała się: {v}</p>{/each}
	<form method="POST" action="?/notifySave" class="card nform" use:enhance>
		<label for="discord">Discord: adres webhooka <Help text="Na Discordzie: Ustawienia serwera → Integracje → Webhooki → Nowy webhook → Kopiuj URL. Wklej go tutaj. Wiadomości pojawią się na wybranym kanale." /></label>
		<input id="discord" name="discord" placeholder={data.notify.discord || 'https://discord.com/api/webhooks/…'} autocomplete="off" />
		{#if data.notify.discord}<label class="chk small"><input type="checkbox" name="discord_clear" /> usuń Discorda</label>{/if}

		<label for="email">E-mail <Help text="Adres, na który przyjdą powiadomienia. Wymaga ustawienia serwera poczty (SMTP_URL w pliku .env), zobacz instrukcję." /></label>
		<input id="email" name="email" type="email" value={data.notify.email} placeholder="ty@example.com" />
		{#if data.notify.email && !data.notify.hasMailer}<p class="small warn">Brak SMTP_URL w pliku .env, więc e-maile nie będą wysyłane.</p>{/if}

		{#if adv}
			<label for="webhook">Webhook (dla programistów) <Help text="Panel wyśle POST z JSON-em pod ten adres. Jeśli podasz sekret, każda wiadomość ma nagłówek X-LisekMovie-Signature: sha256=HMAC(sekret, treść)." /></label>
			<input id="webhook" name="webhook" placeholder={data.notify.webhook || 'https://…'} autocomplete="off" />
			{#if data.notify.webhook}<label class="chk small"><input type="checkbox" name="webhook_clear" /> usuń webhook</label>{/if}
			<label for="webhookSecret">Sekret do podpisu {data.notify.hasSecret ? '(ustawiony)' : ''}</label>
			<input id="webhookSecret" name="webhookSecret" type="password" autocomplete="new-password" placeholder={data.notify.hasSecret ? '•••••• (zostaw puste, żeby nie zmieniać)' : ''} />
		{:else}
			<p class="small mute">Webhook dla innych programów jest w trybie Zaawansowanym.</p>
		{/if}

		<fieldset>
			<legend>O czym powiadamiać</legend>
			{#each data.notify.kinds as k (k.k)}
				<label class="chk"><input type="checkbox" name="ev_{k.k}" checked={data.notify.events[k.k]} /> {k.label}</label>
			{/each}
		</fieldset>

		<fieldset>
			<legend>Ciche godziny <Help text="W tym czasie panel nic nie wysyła. Wszystko, co się wydarzy, przyjdzie w jednej wiadomości po końcu cichych godzin. Godziny według czasu polskiego." /></legend>
			<label class="chk"><input type="checkbox" name="quiet_on" checked={data.notify.quiet.on} /> włączone</label>
			<div class="row">od <input name="quiet_from" aria-label="Ciche godziny od" type="number" min="0" max="23" value={data.notify.quiet.from} style="width:5em" /> do <input name="quiet_to" aria-label="Ciche godziny do" type="number" min="0" max="23" value={data.notify.quiet.to} style="width:5em" /> (pełne godziny)</div>
		</fieldset>

		<div class="row"><button class="primary">Zapisz powiadomienia</button></div>
	</form>
	<form method="POST" action="?/notifyTest" use:enhance style="margin-top:8px"><button><Icon name="mail" size={16} />Wyślij wiadomość testową</button></form>
</section>

<section class="section" id="aktualizacja">
	<header><h2>Aktualizacja panelu</h2><Help text="Panel sam sprawdza co kilka godzin, czy na GitHubie jest jego nowsza wersja. Aktualizacja pobiera zmiany, buduje panel od nowa i uruchamia go ponownie. Twoje konto, ustawienia i dziennik zostają." /></header>
	<div class="card">
		<p>Wersja panelu: <b>{data.update.version}</b>{#if data.update.commit} <span class="mute small">({data.update.commit})</span>{/if}{#if data.update.checkedAt} · sprawdzono {ago(data.update.checkedAt)}{/if}</p>
		{#if updating}
			<p class="ok" role="status">Panel się aktualizuje i uruchamia ponownie. Może to potrwać 1–2 minuty, strona odświeży się sama.</p>
		{:else if data.update.mode === 'docker'}
			<p>Panel działa w Dockerze. Żeby go zaktualizować, na serwerze w folderze panelu wpisz: <code>git pull && docker compose up -d --build</code></p>
		{:else if data.update.mode === 'zip'}
			<p>Ten panel został pobrany jako ZIP, więc nie umie zaktualizować się sam. Pobierz nowy ZIP i rozpakuj go w to samo miejsce (folder <code>data</code> i plik <code>.env</code> zostaw), albo zainstaluj panel przez <code>git clone</code>, wtedy aktualizacja będzie jednym przyciskiem. Zobacz instrukcję docs/USER-GUIDE.md, część „Updating the panel”.</p>
		{:else}
			{#if data.update.error}<p class="err" role="alert">{data.update.error}</p>{/if}
			{#if form?.updateError}<p class="err" role="alert">{form.updateError}</p>{/if}
			{#if data.update.behind > 0}
				<p><Status s="warn" text="Jest nowsza wersja panelu" />: {data.update.behind} {data.update.behind === 1 ? 'zmiana' : 'zmian'}.</p>
				<ul class="small">{#each data.update.changes.slice(0, 15) as c (c.sha)}<li>{c.message} <span class="mute">({ago(c.date)})</span></li>{/each}</ul>
				{#if data.update.canRestart}
					<form method="POST" action="?/applyUpdate" use:enhance={() => { updating = true; return async ({ update }) => { await update({ invalidateAll: false }); waitForRestart(); }; }}>
						<button class="primary">Zaktualizuj i uruchom ponownie</button>
					</form>
				{:else}
					<p>Panel nie został uruchomiony przez <code>start-panel.bat</code> / <code>npm run panel</code>, więc nie może uruchomić się ponownie sam. Zamknij go i uruchom jeszcze raz przez <code>start-panel.bat</code>: zaktualizuje się przy starcie.</p>
				{/if}
			{:else if !data.update.error && data.update.checkedAt}
				<p class="ok"><Status s="ok" text="Masz najnowszą wersję panelu" /></p>
			{/if}
			<form method="POST" action="?/checkUpdate" use:enhance><button>Sprawdź teraz</button></form>
		{/if}
	</div>
</section>

<section class="section">
	<header><h2>GitHub</h2></header>
	<div class="card">
		<p>Token GitHuba: {#if data.token.present}<Status s="ok" text="ustawiony" /> (wartość nigdy nie jest pokazywana){:else}<Status s="bad" text="brak" />: dopisz <code>GITHUB_TOKEN=…</code> w pliku <code>.env</code> i uruchom panel ponownie.{/if}
			<Help text="Token to hasło dla programów. Panel używa go tylko po stronie serwera, przeglądarka nigdy go nie widzi. Wystarczy token tylko do odczytu." /></p>
		{#if data.token.rate.remaining != null}<p>Limit zapytań: zostało <b>{data.token.rate.remaining}</b> z {data.token.rate.limit}, odnowi się {when(new Date(data.token.rate.reset).toISOString())}. Odpowiedzi z pamięci podręcznej oszczędziły {data.token.rate.saved} zapytań.</p>{/if}
		<p>Akcje (ponawianie, anulowanie, uruchamianie ręczne): <Status s={data.actionsEnabled ? 'ok' : 'info'} text={data.actionsEnabled ? 'włączone' : 'wyłączone'} />{#if data.actionsEnabled} · token do akcji: <b>{data.writeToken ? 'osobny' : 'ten sam co do czytania'}</b>{/if}. <Help text="Domyślnie panel tylko czyta. Żeby włączyć akcje, w pliku .env ustaw PANEL_ACTIONS=1 i dodaj GITHUB_WRITE_TOKEN z uprawnieniem Actions: Read and write. Każda akcja wymaga potwierdzenia i trafia do dziennika poniżej." /></p>
	</div>
</section>

<section class="section">
	<header id="konto"><h2>Konto</h2></header>
	<div class="grid">
		<form method="POST" action="?/password" use:enhance class="card">
			<h3>Zmień hasło</h3>
			<label for="cur">Obecne hasło</label><input id="cur" name="current" type="password" autocomplete="current-password" required />
			<label for="np">Nowe hasło (min. 12 znaków)</label><input id="np" name="password" type="password" autocomplete="new-password" required minlength="12" />
			<label for="np2">Powtórz nowe hasło</label><input id="np2" name="password2" type="password" autocomplete="new-password" required minlength="12" />
			{#if form?.pwError}<p class="err" role="alert">{form.pwError}</p>{/if}
			{#if form?.pwOk}<p class="ok" role="status">{form.pwOk}</p>{/if}
			<button class="primary">Zmień hasło</button>
		</form>
		<form method="POST" action="?/recovery" use:enhance class="card">
			<h3>Kody odzyskiwania</h3>
			<p>Zostało <b>{data.recoveryLeft}</b> niewykorzystanych kodów. <Help text="Kod odzyskiwania zastępuje kod z telefonu, gdy go zgubisz. Każdy działa raz. Wygenerowanie nowych unieważnia stare." /></p>
			<label for="cur2">Hasło (dla potwierdzenia)</label><input id="cur2" name="current" type="password" autocomplete="current-password" required />
			{#if form?.rcError}<p class="err" role="alert">{form.rcError}</p>{/if}
			{#if form?.codes}<p class="ok">Nowe kody (zapisz je teraz, stare już nie działają):</p><ol class="codes">{#each form.codes as c}<li><code>{c}</code></li>{/each}</ol>{/if}
			<button>Wygeneruj nowe kody</button>
		</form>
		<div class="card">
			<h3>Logowanie przez GitHub <Help text="Zamiast hasła i kodu z telefonu możesz logować się kontem GitHub (GitHub ma własne 2FA). Działa tylko konto, które tu połączysz. Wymaga aplikacji OAuth założonej na GitHubie (zobacz instrukcję)." /></h3>
			{#if data.ghMessage}<p class="ok" role="status">{data.ghMessage}</p>{/if}
			{#if !data.github.enabled}
				<p class="small mute">Wyłączone. Żeby włączyć, ustaw GITHUB_OAUTH_CLIENT_ID i GITHUB_OAUTH_CLIENT_SECRET w pliku .env (instrukcja docs/USER-GUIDE.md, część „Sign in with GitHub”).</p>
			{:else if data.github.login}
				<p>Połączone z kontem <b>{data.github.login}</b>.</p>
				<form method="POST" action="?/ghUnlink" use:enhance><button>Odłącz</button></form>
			{:else}
				<p class="small">Twoje konto panelu nie jest jeszcze połączone z GitHubem.</p>
				<a class="btn" href="/login/github?link=1" data-sveltekit-reload>Połącz z GitHubem</a>
			{/if}
		</div>
	</div>
</section>

<section class="section" id="osoby">
	<header><h2>Osoby i role</h2><Help text="Kto ma dostęp do panelu i co może zrobić. Każda osoba ma własne hasło i kod 2FA; nikt nie dzieli konta." /></header>
	<p>Twoja rola: <b>{data.roles.find((/** @type {any} */ r) => r.k === data.user?.role)?.label}</b>.</p>
	<ul class="roles">{#each data.roles as r}<li><b>{r.label}</b>: {r.text}</li>{/each}</ul>
	{#if data.people}
		{#if form?.peopleError}<p class="err" role="alert">{form.peopleError}</p>{/if}
		<div class="card flat scroll tbl">
			<table class="stack">
				<thead><tr><th>Osoba</th><th>Rola</th><th>Od kiedy</th><th><span class="sr">Akcje</span></th></tr></thead>
				<tbody>
					{#each data.people.users as u}
						<tr>
							<td data-l="Osoba"><b>{u.name}</b>{#if u.id === data.user?.id}{' '}<span class="small mute">(ty)</span>{/if}{#if u.github_login}<div class="small mute">GitHub: {u.github_login}</div>{/if}</td>
							<td data-l="Rola">{data.roles.find((/** @type {any} */ r) => r.k === u.role)?.label}</td>
							<td data-l="Od kiedy">{ago(new Date(u.created_at).toISOString())}</td>
							<td class="acts">
								{#if u.id !== data.user?.id}
									{#each data.roles.filter((/** @type {any} */ r) => r.k !== u.role) as r}
										<Confirm action="?/setRole" small totp label="Zmień na: {r.label}" fields={{ id: String(u.id), role: r.k }} text="{u.name} dostanie rolę {r.label}. {r.text} Zmiana działa od razu." />
									{/each}
									<Confirm action="?/removeUser" small danger totp icon="trash" label="Usuń dostęp" fields={{ id: String(u.id) }} text="{u.name} zostanie wylogowany i nie zaloguje się już do panelu. Dziennik zdarzeń zostaje." />
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<form method="POST" action="?/invite" use:enhance={() => async ({ update }) => update({ reset: false })} class="invite">
			<label for="inv-role">Zaproś osobę z rolą</label>
			<select id="inv-role" name="role">{#each data.roles as r}<option value={r.k} selected={r.k === 'viewer'}>{r.label}</option>{/each}</select>
			<button class="primary"><Icon name="plus" size={16} />Utwórz zaproszenie</button>
		</form>
		{#if form?.inviteCode}
			<div class="card code">
				<p>Zaproszenie dla roli <b>{form.inviteRole}</b>. Przekaż tej osobie kod (działa raz, przez 48 godzin):</p>
				<p class="big mono">{form.inviteCode}</p>
				<p class="small">Ta osoba otwiera panel, klika „Dołącz do panelu” pod logowaniem, wpisuje kod, ustawia swoje hasło i 2FA. Kod pokazujemy tylko teraz.</p>
			</div>
		{/if}
		{#if data.people.invites.length}
			<p class="small mute">Niewykorzystane zaproszenia:</p>
			<ul class="inv">
				{#each data.people.invites as i}
					<li>{data.roles.find((/** @type {any} */ r) => r.k === i.role)?.label}, od {i.created_by}, wygasa {when(new Date(i.expires_at).toISOString())}
						<form method="POST" action="?/revokeInvite" use:enhance><input type="hidden" name="id" value={i.id} /><button class="ghost small">Anuluj</button></form></li>
				{/each}
			</ul>
		{/if}
	{:else}
		<p class="small mute">Osobami i rolami zarządza administrator panelu.</p>
	{/if}
</section>

<section class="section">
	<header><h2>Dziennik zdarzeń</h2><Help text="Kto i kiedy logował się do panelu albo coś w nim zmieniał. Służy do kontroli bezpieczeństwa." /><a class="btn ghost small" href="/dziennik">Cały dziennik, filtry i eksport</a></header>
	<div class="card flat scroll tbl audit">
		<table class="stack">
			<thead><tr><th>Kiedy</th><th>Kto</th><th>Co</th><th>Czego dotyczy</th><th>Wynik</th></tr></thead>
			<tbody>{#each data.audit as a}<tr><td>{when(new Date(a.at).toISOString())}</td><td>{a.user}</td><td>{a.action}</td><td>{a.target}</td><td>{#if /^(ok|success)/i.test(a.result ?? '')}<Status s="ok" text={a.result} />{:else if /fail|error|denied|błąd/i.test(a.result ?? '')}<Status s="bad" text={a.result} />{:else}{a.result}{/if}</td></tr>{:else}<tr><td colspan="5" class="mute">Jeszcze nic się nie wydarzyło.</td></tr>{/each}</tbody>
		</table>
	</div>
</section>

<style>
	.roles { margin: 8px 0 14px; padding-left: 20px; color: var(--ink-2); }
	.roles li { margin: 4px 0; }
	.acts { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
	.invite { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; margin-top: 14px; }
	.invite label { margin: 0; flex-basis: 100%; }
	.invite select { width: auto; min-width: 180px; }
	.code { margin-top: 12px; border-color: var(--gold); }
	.code .big { font-size: 1.6rem; letter-spacing: 0.08em; margin: 8px 0; }
	.inv { padding-left: 20px; }
	.inv li { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
	.nform { display: grid; gap: 6px; max-width: 640px; }
	.nform fieldset { border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 8px 12px; margin: 8px 0 0; display: grid; gap: 4px; min-width: 0; }
	.nform fieldset .chk { white-space: normal; align-items: flex-start; }
	.nform fieldset .chk input { margin-top: 3px; }
	.nform legend { font-weight: 600; padding: 0 4px; }
	.rowform { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
	.rowform input, .rowform select { width: auto; flex: 1 1 140px; }
	.chk { display: flex; gap: 6px; align-items: center; margin: 0; font-weight: 400; white-space: nowrap; }
	.chk input { width: auto; min-height: 0; flex: none; }
	.add { margin-top: 14px; }
	.grid2 { display: grid; gap: 10px 18px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); align-items: end; }
	.ok { color: var(--ok-ink); }
	.tbl { padding: 0; }
	.tbl td:first-child, .tbl th:first-child { padding-left: 16px; }
	.audit { max-height: 520px; overflow: auto; }
	.look { display: grid; gap: 18px; }
	.opt { display: grid; grid-template-columns: 9em 1fr; gap: 12px; align-items: start; }
	.lbl { font-weight: 600; font-size: var(--t-sm); padding-top: 12px; }
	.choices { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); }
	.choice { justify-content: flex-start; text-align: left; white-space: normal; height: auto; min-height: 56px; padding: 10px 14px; gap: 12px; background: var(--surface-2); margin: 0 !important; }
	.choice > span { display: grid; flex: 1; font-weight: 400; }
	.choice b { font-weight: 600; }
	.choice .xs { color: var(--ink-3); }
	.choice.on { border-color: var(--gold); background: var(--gold-soft); color: var(--ink); }
	.adds summary { cursor: pointer; font-weight: 600; }
	.adds dl { display: grid; grid-template-columns: 11em 1fr; gap: 6px 16px; margin: 10px 0; font-size: var(--t-sm); }
	.adds dt { font-weight: 600; } .adds dd { margin: 0; color: var(--ink-2); }
	@media (max-width: 640px) {
		.opt, .adds dl { grid-template-columns: 1fr; } .lbl { padding-top: 0; }
		.rowform { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
		.rowform input, .rowform select { width: 100%; min-width: 0; }
		.tbl td { min-width: 0; padding-left: 16px; padding-right: 16px; }
	}
	.card button { margin-top: 12px; }
	.codes { columns: 2; padding-left: 22px; }
</style>
