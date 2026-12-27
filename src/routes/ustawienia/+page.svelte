<script>
	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Status from '#lib/components/Status.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import CopyText from '#lib/components/CopyText.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import { CHANNEL_TEXT, ago, when } from '#lib/format.js';
	import { roleBlock } from '#lib/roles.js';
	import { setPref, ADVANCED_ADDS } from '#lib/prefs.js';
	import { SETTINGS_TABS, settingsTab } from '#lib/settings-map.js';
	import Head from '#lib/components/look/Head.svelte';
	import Account from '#lib/components/settings/Account.svelte';
	import Back from '#lib/components/settings/Back.svelte';
	import Home from '#lib/components/settings/Home.svelte';
	import Line from '#lib/components/settings/Line.svelte';
	import Lock from '#lib/components/settings/Lock.svelte';
	import NotifyHistory from '#lib/components/settings/NotifyHistory.svelte';
	import People from '#lib/components/settings/People.svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import TokenForm from '#lib/components/TokenForm.svelte';
	import PanelBackups from '#lib/components/PanelBackups.svelte';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	let updating = $state(false);
	const adv = $derived(data.mode === 'advanced');
	// A front page and one section at a time, kept in the address. Links with a # (from alerts and search) open their section.
	const tab = $derived(settingsTab(page.url.searchParams.get('zakladka')) ?? (data.ghMessage ? 'konto' : ''));
	const section = $derived(SETTINGS_TABS.find(([id]) => id === tab));
	const HEADS = /** @type {Record<string, string>} */ ({
		konto: 'Jak się logujesz, gdzie jesteś zalogowany i co się działo na twoim koncie.',
		osoby: 'Kto ma dostęp do panelu i co może zrobić. Każda osoba ma własne konto.',
		repozytoria: 'Skąd panel bierze dane i które aplikacje obserwuje.',
		maszyna: 'Połączenie z komputerem, na którym działa serwer LisekMovie.',
		powiadomienia: 'Panel sam da znać, gdy coś się stanie.',
		wyglad: 'Te ustawienia dotyczą tylko tej przeglądarki.',
		kopie: 'Kopie samego panelu, przenoszenie go na inny komputer i nowe wersje.',
		zaawansowane: 'Co kto robił w panelu i jak często panel sprawdza dane.'
	});
	// Forms come back to the section they were sent from.
	const at = $derived(!tab ? '' : `&zakladka=${tab}`);
	afterNavigate(() => {
		const t = settingsTab(page.url.hash.slice(1));
		if (t && t !== tab) goto(`/ustawienia?zakladka=${t}${page.url.hash}`, { replaceState: true });
	});
	// After "update and restart" the panel is down for a while, sometimes for less than a second: wait until
	// another run of it answers, then reload.
	function waitForRestart() {
		const before = data.run;
		const started = Date.now();
		const tick = async () => {
			try {
				const now = (await fetch('/login', { cache: 'no-store' })).headers.get('x-panel-run');
				if ((now && now !== before) || Date.now() - started > 20000) return location.reload();
			} catch {}
			if (Date.now() - started < 10 * 60 * 1000) setTimeout(tick, 2000);
		};
		setTimeout(tick, 1500);
	}
	const WEEKDAYS = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
	const LABELS = /** @type {Record<string, [string, string]>} */ ({
		pollSeconds: ['Co ile sekund sprawdzać GitHuba', 'Gdy nic się nie dzieje. Mniej = świeższe dane, ale więcej zapytań.'],
		pollBusySeconds: ['Co ile sekund, gdy testy trwają', 'Gdy coś się buduje, panel sprawdza częściej, żeby szybko pokazać wynik.'],
		dormantDays: ['Po ilu dniach repo jest „uśpione”', 'Repo bez zmian przez tyle dni dostaje łagodne przypomnienie (nie alarm).'],
		releaseHintCommits: ['Podpowiedź „pora na wydanie” po tylu zmianach', 'Gdy tyle zmian czeka na wydanie, panel podpowie, że może warto wydać nową wersję.'],
		releaseHintDays: ['…albo po tylu dniach od wydania', 'Gdy od ostatniego wydania minęło tyle dni i są jakieś zmiany.'],
		queueStuckMinutes: ['Po ilu minutach job „utknął w kolejce”', 'Gdy job czeka tak długo na maszynę GitHuba, panel to zaznaczy.']
	});
	const tr = useTr();
</script>

<svelte:head><title>{tr("Ustawienia · LisekMovie Panel")}</title></svelte:head>

<div class="lk">
	{#if section}<Back /><Head title={section[1]} text={HEADS[tab]} />{:else}<Home home={data.home} off={data.machine.off} />{/if}

	{#if tab === 'wyglad'}
		<section class="section" id="wyglad">
			<header><h2>{tr("Wygląd")}</h2><Help text="Te ustawienia są zapisane w tej przeglądarce (ciasteczko). Na telefonie zmienisz je też w menu „Więcej”. Język „Automatyczny” bierze się z ustawień systemu i przeglądarki." /></header>
			<div class="card look">
				<div class="opt">
					<span class="lbl">{tr("Tryb widoku")}</span>
					<div class="choices" role="group" aria-label={tr("Tryb widoku")}>
						{#each [['simple', 'Prosty', 'Werdykty, najważniejsze liczby i podpowiedzi. Dla każdego.', 'eye'], ['advanced', 'Zaawansowany', 'To samo plus szczegóły techniczne (lista niżej).', 'wrench']] as [id, label, text, icon]}
							<button class="choice" class:on={data.mode === id} aria-pressed={data.mode === id} onclick={() => setPref({ mode: id }, data)}><Icon name={icon} size={18} /><span><b>{tr(label)}</b><span class="xs">{tr(text)}</span></span>{#if data.mode === id}<Icon name="check" size={16} />{/if}</button>
						{/each}
					</div>
				</div>
				<div class="opt">
					<span class="lbl">{tr("Motyw")}</span>
					<div class="choices three" role="group" aria-label={tr("Motyw")}>
						{#each [['auto', 'Automatyczny', 'Jak w systemie', 'themeAuto'], ['dark', 'Ciemny', 'Złoto na czerni', 'moon'], ['light', 'Jasny', 'Na dzień', 'sun']] as [id, label, text, icon]}
							<button class="choice" class:on={data.theme === id} aria-pressed={data.theme === id} onclick={() => setPref({ theme: id }, data)}><Icon name={icon} size={18} /><span><b>{tr(label)}</b><span class="xs">{tr(text)}</span></span></button>
						{/each}
					</div>
				</div>
				<div class="opt">
					<span class="lbl">{tr("Język")}</span>
					<div class="choices three" role="group" aria-label={tr("Język")}>
						{#each [['auto', tr('Automatyczny'), tr('Jak w systemie'), 'language'], ['pl', 'Polski', tr('Interfejs po polsku'), 'language'], ['en', 'English', tr('Interfejs po angielsku'), 'language']] as [id, label, text, icon]}
							<button class="choice" class:on={(data.langPref ?? 'auto') === id} aria-pressed={(data.langPref ?? 'auto') === id} onclick={() => setPref({ lang: id }, data)}><Icon name={icon} size={18} /><span><b>{label}</b><span class="xs">{text}</span></span></button>
						{/each}
					</div>
				</div>
				<div class="opt">
					<span class="lbl">{tr("Gęstość")}</span>
					{#if adv}
						<div class="choices" role="group" aria-label={tr("Gęstość widoku")}>
							{#each [['comfortable', 'Wygodna', 'Więcej miejsca, łatwiej dotknąć', 'comfortable'], ['compact', 'Zwarta', 'Więcej wierszy na ekranie', 'compact']] as [id, label, text, icon]}
								<button class="choice" class:on={(data.density ?? 'comfortable') === id} aria-pressed={(data.density ?? 'comfortable') === id} onclick={() => setPref({ density: id }, data)}><Icon name={icon} size={18} /><span><b>{tr(label)}</b><span class="xs">{tr(text)}</span></span></button>
							{/each}
						</div>
					{:else}
						<p class="small mute">{tr("Dostępna w trybie Zaawansowanym. W trybie Prostym zawsze wygodna.")}</p>
					{/if}
				</div>
				<details class="adds" open={adv}>
					<summary>{tr("Co dodaje tryb Zaawansowany")}</summary>
					<dl>{#each ADVANCED_ADDS as [where, what]}<dt>{tr(where)}</dt><dd>{tr(what)}</dd>{/each}</dl>
					<p class="xs mute">{tr("Akcje (restart, aktualizacja, ponawianie testów) są dostępne w obu trybach. Tryb zmienia tylko to, ile szczegółów widać.")}</p>
				</details>
			</div>
		</section>
	{/if}

	{#if tab === 'repozytoria'}
		<section class="section" id="github">
			<header><h2>{tr("GitHub")}</h2></header>
			<div class="card">
				<p>{tr("Token GitHuba:")} {#if data.token.present}<Status s="ok" text="ustawiony" /> {tr("(wartość nigdy nie jest pokazywana)")}{:else}<Status s="bad" text="brak" />{/if}
					<Help text="Token to hasło dla programów. Panel używa go tylko po stronie serwera, przeglądarka nigdy go nie widzi. Wystarczy token tylko do odczytu." /></p>
				{#each data.token.ends as t (t.which)}
					<p>{tr(t.which === 'read' ? 'Token do czytania działa do:' : 'Token do akcji działa do:')} <b>{tr(when(new Date(t.expires).toISOString()))}</b></p>
				{/each}
				{#if data.token.present}
					<details><summary class="small">{tr("Jak odnowić token")}</summary>
						<ol class="small">
							<li>{tr("Otwórz")} <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noreferrer">{tr("swoje tokeny na GitHubie")}</a> {tr("i kliknij ten, którego używa panel.")}</li>
							<li>{tr("Kliknij „Regenerate token”, wybierz nowy termin i skopiuj token.")}</li>
							<li>{tr("Wklej go niżej i kliknij „Zapisz token”. Działa od razu, bez ponownego uruchamiania panelu.")}</li>
						</ol>
					</details>
				{/if}
				{#if data.token.blocked}
					<TokenForm kinds test={`?/tokenTest${at}`} save={`?/token${at}`} check={(w) => w === 'write' || data.token.present} blocked={data.token.blocked} result={form?.token} />
				{/if}
				{#if data.token.rate.remaining != null}<p>{tr("Limit zapytań: zostało")} <b>{tr(data.token.rate.remaining)}</b> {tr("z")} {tr(data.token.rate.limit)}{tr(", odnowi się")} {tr(when(new Date(data.token.rate.reset).toISOString()))}{tr(". Odpowiedzi z pamięci podręcznej oszczędziły")} {tr(data.token.rate.saved)} {tr("zapytań.")}</p>{/if}
				<p>{tr("Akcje (ponawianie, anulowanie, uruchamianie ręczne):")} <Status s={data.actionsEnabled ? 'ok' : 'info'} text={data.actionsEnabled ? 'włączone' : 'wyłączone'} />{#if data.actionsEnabled} {tr("· token do akcji:")} <b>{tr(data.writeToken ? 'osobny' : 'ten sam co do czytania')}</b>{/if}. <Help text="Domyślnie panel tylko czyta. Żeby włączyć akcje, w pliku .env ustaw PANEL_ACTIONS=1, uruchom panel ponownie i wklej tutaj token do akcji z uprawnieniem Actions: Read and write. Każda akcja wymaga potwierdzenia i trafia do dziennika poniżej." /></p>
			</div>
		</section>
	{/if}

	{#if tab === 'filmy'}
		<section class="section" id="tmdb">
			<header><h2>{tr('Klucz TMDB')}</h2></header>
			<div class="card tmdb">
				<p>{#if data.tmdb.present}<Status s="ok" text="ustawiony" /> {tr('(wartość nigdy nie jest pokazywana)')}{:else}<Status s="info" text="brak" />{/if}</p>
				<p class="small">{tr('Z kluczem przy dodawaniu filmów widać plakat, krótki opis i czas trwania, a panel wie, ile odcinków ma serial. Bez klucza dodawanie też działa: numer filmu panel znajdzie w Wikidata.')}</p>
				{#if data.tmdb.admin}
					<details open={!data.tmdb.present}><summary class="small">{tr('Skąd wziąć darmowy klucz')}</summary>
						<ol class="small">
							<li>{tr('Załóż konto na themoviedb.org i zaloguj się.')}</li>
							<li>{tr('Otwórz')} <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noreferrer">{tr('ustawienia API')}</a> {tr('i poproś o klucz do użytku osobistego.')}</li>
							<li>{tr('Skopiuj „API Key” i wklej go niżej. Działa od razu.')}</li>
						</ol>
					</details>
					{#if data.tmdb.blocked}<p class="small mute">{tr(data.tmdb.blocked)}</p>{:else}
						<form method="POST" action="?/tmdb{at}" use:enhance>
							<label for="tmdb-key">{tr('Klucz TMDB')}</label>
							<input id="tmdb-key" name="key" type="password" autocomplete="off" spellcheck="false" />
							{#if form?.tmdb}<p class={form.tmdb.ok ? 'ok' : 'err'} role={form.tmdb.ok ? 'status' : 'alert'}>{tr(form.tmdb.text)}</p>{/if}
							<div class="btns">
								<button name="do" value="test"><Icon name="refresh" size={16} />{tr('Sprawdź')}</button>
								<button class="primary" name="do" value="save"><Icon name="check" size={16} />{tr('Zapisz klucz')}</button>
								{#if data.tmdb.present}<button name="do" value="remove">{tr('Usuń klucz')}</button>{/if}
							</div>
						</form>
					{/if}
				{/if}
				<p class="xs mute">{tr('Panel wysyła do TMDB tylko tytuł, rok albo numer filmu. Klucz jest zapisany na komputerze z panelem i nie trafia do przeglądarki.')} This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
			</div>
		</section>
	{/if}

	{#if tab === 'repozytoria'}
		<section class="section">
			<header><h2>{tr("Repozytoria")}</h2><Help text="Lista repozytoriów, które panel obserwuje. Usunięcie z listy nic nie zmienia na GitHubie, panel po prostu przestaje je pokazywać." /></header>
			{#if form?.repoError}<p class="err" role="alert">{tr(form.repoError)}</p>{/if}
			{#if form?.repoOk}<p class="ok" role="status">{tr(form.repoOk)}</p>{/if}
			<div class="card flat scroll tbl">
				<table class="stack">
					<thead><tr><th>{tr("Repozytorium")}</th><th>{tr("Nazwa w panelu")}</th><th>{tr("Rodzaj")}</th><th>{tr("Przypięte")} <Help text="Przypięte aplikacje są na początku listy." /></th><th>{tr("Plik z wersją")} <Help text="Opcjonalnie: plik, z którego panel czyta numer wersji, np. Cargo.toml. Puste = panel szuka sam." /></th><th></th></tr></thead>
					<tbody>
						{#each data.repos as r (r.full_name)}
							<tr>
								<td><code>{tr(r.full_name)}</code></td>
								<td colspan="4">
									<form method="POST" action="?/updateRepo{at}" use:enhance class="rowform">
										<input type="hidden" name="full_name" value={r.full_name} />
										<input name="label" value={r.label} aria-label={tr("Nazwa w panelu")} />
										<select name="kind" value={r.kind} aria-label={tr("Rodzaj")}>{#each data.kinds as k}<option value={k.k}>{tr(k.name)}</option>{/each}</select>
										<label class="chk"><input type="checkbox" name="pinned" checked={!!r.pinned} /> {tr("tak")}</label>
										<input name="version_file" value={r.version_file ?? ''} placeholder={tr("auto")} aria-label={tr("Plik z wersją")} />
										<button><Icon name="check" size={16} />{tr("Zapisz")}</button>
									</form>
								</td>
								<td><Confirm action="?/deleteRepo{at}" danger icon="trash" label="Usuń z panelu" okText="Usunięto {r.label} z panelu" fields={{ full_name: r.full_name }} text="Panel przestanie pokazywać {r.full_name}. Na GitHubie nic się nie zmienia; możesz je dodać z powrotem w każdej chwili." /></td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			<form method="POST" action="?/addRepo{at}" use:enhance class="card add">
				<h3>{tr("Dodaj repozytorium")}</h3>
				<div class="rowform">
					<input name="full_name" placeholder={tr("LisekMovieApp/LisekMovie-plugin-nowy")} required aria-label={tr("Repozytorium (właściciel/nazwa)")} />
					<input name="label" placeholder={tr("Nazwa w panelu (opcjonalnie)")} aria-label={tr("Nazwa w panelu")} />
					<select name="kind" aria-label={tr("Rodzaj")}>{#each data.kinds as k}<option value={k.k}>{tr(k.name)}</option>{/each}</select>
					<button class="primary"><Icon name="plus" size={16} />{tr("Dodaj")}</button>
				</div>
				<p class="small mute">{tr("Możesz też wkleić cały adres, np. https://github.com/LisekMovieApp/LisekMovie-plugin-tmdb.")}</p>
			</form>
		</section>
	{/if}

	{#if tab === 'zaawansowane'}
		<section class="section">
			<header><h2>{tr("Progi i odświeżanie")}</h2></header>
			{#if form?.setError}<p class="err" role="alert">{tr(form.setError)}</p>{/if}
			{#if form?.setOk}<p class="ok" role="status">{tr(form.setOk)}</p>{/if}
			<form method="POST" action="?/settings{at}" use:enhance class="card grid2">
				{#each Object.entries(LABELS) as [k, [label, help]]}
					<div><label for={k}>{tr(label)} <Help text={help} /></label><input id={k} name={k} type="number" value={data.settings[k]} /></div>
				{/each}
				<div><button class="primary">{tr("Zapisz ustawienia")}</button></div>
			</form>
		</section>
	{/if}

	{#if tab === 'powiadomienia'}
		<section class="section" id="powiadomienia">
			<header><h2>{tr("Powiadomienia")}</h2><Help text="Panel może sam dać znać, gdy coś się stanie: testy przestały przechodzić, znowu działają, wyszła nowa wersja. Wiadomość przychodzi na Discorda, na e-mail albo do innego programu (webhook). Adresy są przechowywane tylko na serwerze panelu." /></header>
			{#if form?.notifyOk}<p class="ok" role="status">{tr(form.notifyOk)}</p>{/if}
			{#if form?.notifyError}<p class="err" role="alert">{tr(form.notifyError)}</p>{/if}
			{#each Object.entries(data.notify.errors) as [k, v]}<p class="err small">{tr("Ostatnia próba (")}{tr(CHANNEL_TEXT[k] ?? k)}{tr(") nie udała się:")} {tr(v)}</p>{/each}
			<form method="POST" action="?/notifySave{at}" class="card nform" use:enhance>
				<label for="discord">{tr("Discord: adres webhooka")} <Help text="Na Discordzie: Ustawienia serwera → Integracje → Webhooki → Nowy webhook → Kopiuj URL. Wklej go tutaj. Wiadomości pojawią się na wybranym kanale." /></label>
				<input id="discord" name="discord" placeholder={tr(data.notify.discord || 'https://discord.com/api/webhooks/…')} autocomplete="off" />
				{#if data.notify.discord}<label class="chk small"><input type="checkbox" name="discord_clear" /> {tr("usuń Discorda")}</label>{/if}

				<label for="email">{tr("E-mail")} <Help text="Adres, na który przyjdą powiadomienia. Wymaga ustawienia serwera poczty (SMTP_URL w pliku .env), zobacz instrukcję." /></label>
				<input id="email" name="email" type="email" value={data.notify.email} placeholder={tr("ty@example.com")} />
				{#if data.notify.email && !data.notify.hasMailer}<p class="small warn">{tr("Brak SMTP_URL w pliku .env, więc e-maile nie będą wysyłane.")}</p>{/if}

				{#if adv}
					<label for="webhook">{tr("Webhook (dla programistów)")} <Help text="Panel wyśle POST z JSON-em pod ten adres. Jeśli podasz sekret, każda wiadomość ma nagłówek X-LisekMovie-Signature: sha256=HMAC(sekret, treść)." /></label>
					<input id="webhook" name="webhook" placeholder={tr(data.notify.webhook || 'https://…')} autocomplete="off" />
					{#if data.notify.webhook}<label class="chk small"><input type="checkbox" name="webhook_clear" /> {tr("usuń webhook")}</label>{/if}
					<label for="webhookSecret">{tr("Sekret do podpisu")} {tr(data.notify.hasSecret ? '(ustawiony)' : '')}</label>
					<input id="webhookSecret" name="webhookSecret" type="password" autocomplete="new-password" placeholder={tr(data.notify.hasSecret ? '•••••• (zostaw puste, żeby nie zmieniać)' : '')} />
				{:else}
					<p class="small mute">{tr("Webhook dla innych programów jest w trybie Zaawansowanym.")}</p>
				{/if}

				<fieldset>
					<legend>{tr("O czym powiadamiać")}</legend>
					{#each data.notify.kinds as k (k.k)}
						<label class="chk"><input type="checkbox" name="ev_{k.k}" checked={data.notify.events[k.k]} /> {tr(k.label)}</label>
					{/each}
				</fieldset>

				<fieldset>
					<legend>{tr("Ciche godziny")} <Help text="W tym czasie panel nic nie wysyła. Wszystko, co się wydarzy, przyjdzie w jednej wiadomości po końcu cichych godzin. Godziny według czasu polskiego." /></legend>
					<label class="chk"><input type="checkbox" name="quiet_on" checked={data.notify.quiet.on} /> {tr("włączone")}</label>
					<div class="row">{tr("od")} <input name="quiet_from" aria-label={tr("Ciche godziny od")} type="number" min="0" max="23" value={data.notify.quiet.from} style="width:5em" /> {tr("do")} <input name="quiet_to" aria-label={tr("Ciche godziny do")} type="number" min="0" max="23" value={data.notify.quiet.to} style="width:5em" /> {tr("(pełne godziny)")}</div>
					<label class="chk"><input type="checkbox" name="urgent_always" checked={data.notify.urgentAlways} /> {tr("awarie serwera i maszyny wysyłaj od razu, także w ciche godziny")}</label>
				</fieldset>

				<fieldset>
					<legend>{tr("Ważne i mniej ważne na Discordzie")} <Help text="Awaria to na przykład: serwer nie działa, brak połączenia z maszyną albo dysk zgłasza uszkodzenie. Tylko wtedy panel oznacza wybrane osoby." /></legend>
					<label for="mention">{tr("Kogo oznaczyć przy awarii (numer ID)")} <Help text="Na Discordzie: Ustawienia użytkownika → Zaawansowane → włącz Tryb dewelopera. Potem kliknij prawym przyciskiem swoją nazwę i wybierz „Kopiuj ID użytkownika”. Kilka osób: numery oddziel spacją." /></label>
					<input id="mention" name="mention" value={data.notify.mention} inputmode="numeric" placeholder={tr("np. 123456789012345678")} autocomplete="off" />
					<label class="chk"><input type="checkbox" name="silent" checked={data.notify.silent} /> {tr("pozostałe wiadomości bez dźwięku")}</label>
				</fieldset>

				<fieldset>
					<legend>{tr("Raport tygodnia")} <Help text="Jedna wiadomość w tygodniu: jak długo działał serwer, co się psuło, ile zostało miejsca, czy są kopie i jakie wyszły wersje. Wyłączysz go na liście „O czym powiadamiać”." /></legend>
					<div class="row">
						<select name="weekly_day" aria-label={tr("Dzień raportu")}>
							{#each [1, 2, 3, 4, 5, 6, 0] as d}<option value={d} selected={data.notify.weekly.day === d}>{tr(WEEKDAYS[d])}</option>{/each}
						</select>
						{tr("o godzinie")} <input name="weekly_hour" aria-label={tr("Godzina raportu")} type="number" min="0" max="23" value={data.notify.weekly.hour} style="width:5em" />
					</div>
				</fieldset>

				<fieldset>
					<legend>{tr("Alarm, gdy padnie cała maszyna")} <Help text="Gdy panel stoi na tej samej maszynie co serwer, to po jej awarii sam nic nie wyśle. Dlatego co 5 minut daje znak życia usłudze w internecie, a ona pisze na Discord, gdy znaki ustaną. Usługa widzi tylko, że panel żyje." /></legend>
					<label for="heartbeat">{tr("Adres sygnału „żyję”")}</label>
					<input id="heartbeat" name="heartbeat" placeholder={tr(data.notify.heartbeat || 'https://hc-ping.com/…')} autocomplete="off" />
					{#if data.notify.heartbeat}
						<label class="chk small"><input type="checkbox" name="heartbeat_clear" /> {tr("usuń ten adres")}</label>
						{#if data.notify.heartbeatLast.error}<p class="small warn">{tr("Ostatni sygnał nie doszedł:")} {tr(data.notify.heartbeatLast.error)}</p>
						{:else if data.notify.heartbeatLast.at}<p class="small ok">{tr("Ostatni sygnał doszedł")} {tr(ago(data.notify.heartbeatLast.at))}</p>{/if}
					{:else}
						<ol class="small">
							<li>{tr("Załóż darmowe konto na")} <a href="https://healthchecks.io" target="_blank" rel="noreferrer">healthchecks.io</a>.</li>
							<li>{tr("Dodaj tam „check”: Period 5 minut, Grace Time 10 minut.")}</li>
							<li>{tr("W Integrations dodaj Discord i wybierz ten sam kanał.")}</li>
							<li>{tr("Skopiuj adres z checka, wklej go wyżej i zapisz.")}</li>
						</ol>
					{/if}
				</fieldset>

				<div class="row"><button class="primary">{tr("Zapisz powiadomienia")}</button></div>
			</form>
			<form method="POST" action="?/notifyTest{at}" use:enhance style="margin-top:8px"><button><Icon name="mail" size={16} />{tr("Wyślij wiadomość testową")}</button></form>
			<form method="POST" action="?/weeklyNow{at}" use:enhance style="margin-top:8px"><button><Icon name="mail" size={16} />{tr("Wyślij raport tygodnia teraz")}</button></form>
			<NotifyHistory list={data.notify.history} {form} {at} blocked={roleBlock(data.user?.role, 'operator')} />
		</section>
	{/if}

	{#if tab === 'kopie'}
		<PanelBackups backups={data.backups} {form} {at} hasPassword={data.account.hasPassword} onrestart={waitForRestart} />
	{/if}

	{#if tab === 'kopie'}
		<section class="section" id="aktualizacja">
			<header><h2>{tr("Aktualizacja panelu")}</h2><Help text="Panel sam sprawdza co kilka godzin, czy na GitHubie jest jego nowsza wersja. Aktualizacja pobiera zmiany, buduje panel od nowa i uruchamia go ponownie. Twoje konto, ustawienia i dziennik zostają." /></header>
			<div class="card">
				<p>{tr("Wersja panelu:")} <b>{tr(data.update.version)}</b>{#if data.update.commit} <span class="mute small">({tr(data.update.commit)})</span>{/if}{#if data.update.checkedAt} {tr("· sprawdzono")} {tr(ago(data.update.checkedAt))}{/if}</p>
				{#if updating}
					<p class="ok" role="status">{tr("Panel się aktualizuje i uruchamia ponownie. Może to potrwać 1–2 minuty, strona odświeży się sama.")}</p>
				{:else if data.update.mode === 'docker'}
					<p>{tr("Panel działa w Dockerze. Żeby go zaktualizować, na serwerze w folderze panelu wpisz:")} <code>{tr("git pull && docker compose up -d --build")}</code></p>
				{:else if data.update.mode === 'zip'}
					<p>{tr("Ten panel został pobrany jako ZIP, więc nie umie zaktualizować się sam. Pobierz nowy ZIP i rozpakuj go w to samo miejsce (folder")} <code>{tr("data")}</code> {tr("i plik")} <code>{tr(".env")}</code> {tr("zostaw), albo zainstaluj panel przez")} <code>{tr("git clone")}</code>{tr(", wtedy aktualizacja będzie jednym przyciskiem. Zobacz instrukcję docs/USER-GUIDE.md, część „Updating the panel”.")}</p>
				{:else}
					{#if data.update.last && !data.update.last.ok}
						<div class="upd">
							<Verdict compact v={{ level: 'warn', title: data.update.last.title, text: data.update.last.text, next: data.update.last.returned ? 'Panel działa normalnie. Nic nie musisz robić.' : undefined }}>
								<CopyText text={`Aktualizacja LisekMovie Panel z ${data.update.last.from || '?'} do ${data.update.last.to || '?'} nie udała się (${data.update.last.text}). Szczegóły:\n\n${data.update.last.detail}`} label="Skopiuj dla Claude’a" />
							</Verdict>
							<p class="small mute">{tr(when(data.update.last.at))}</p>
							{#if adv && data.update.last.detail}<details><summary class="small">{tr("Szczegóły")}</summary><pre class="log">{data.update.last.detail}</pre></details>{/if}
						</div>
					{:else if data.update.last?.ok}<p class="small mute">{tr("Ostatnia aktualizacja się udała")}: {tr(when(data.update.last.at))}</p>{/if}
					{#if data.update.error}<p class="err" role="alert">{tr(data.update.error)}</p>{/if}
					{#if form?.updateError}<p class="err" role="alert">{tr(form.updateError)}</p>{/if}
					{#if data.update.behind > 0}
						<p><Status s="warn" text="Jest nowsza wersja panelu" />: {tr(data.update.behind)} {tr(data.update.behind === 1 ? 'zmiana' : 'zmian')}.</p>
						<ul class="small">{#each data.update.changes.slice(0, 15) as c (c.sha)}<li>{tr(c.message)} <span class="mute">({tr(ago(c.date))})</span></li>{/each}</ul>
						{#if data.update.why}
							<div class="upd">
								<Verdict compact v={{ level: 'warn', title: data.update.why.title, text: data.update.why.text, next: data.update.why.fix ? (data.update.canRestart ? 'Kliknij „Zrób kopię i zaktualizuj”. Panel najpierw skopiuje te zmiany, więc nic nie zginie.' : 'Zrób kopię tych plików i pokaż je Claude’owi albo koledze.') : undefined }}>
									{#if data.update.why.fix && data.update.canRestart}
										<Confirm action="?/fixUpdate{at}" icon="wrench" primary label="Zrób kopię i zaktualizuj" okText="Kopia zrobiona. Panel pobiera nową wersję."
											text="Panel skopiuje zmiany z tego komputera do folderu data/panel-changes, wróci do czystej wersji z GitHuba, pobierze nową i uruchomi się ponownie. Panel zniknie na 1–2 minuty. Serwer LisekMovie działa dalej, a konto, ustawienia i dziennik zostają."
											onDone={(r) => { if (r?.type === 'success') { updating = true; waitForRestart(); } }} />
									{/if}
								</Verdict>
								{#if data.update.block.files.length + data.update.block.untracked.length}
									<details><summary class="small">{tr("Które pliki")}</summary>
										<ul class="small mono">{#each [...data.update.block.files, ...data.update.block.untracked].slice(0, 40) as f}<li>{f}</li>{/each}</ul>
									</details>
								{/if}
							</div>
						{:else if data.update.canRestart}
							{#if data.update.held}<p class="small mute">{tr("Ta wersja już raz się tu nie uruchomiła. Panel sam poczeka na poprawioną, ale możesz spróbować jeszcze raz: gdy znowu się nie uda, wróci do obecnej.")}</p>{/if}
							<form method="POST" action="?/applyUpdate{at}" use:enhance={() => { updating = true; return async ({ result, update }) => { await update({ invalidateAll: result.type !== 'success' }); if (result.type === 'success') waitForRestart(); else updating = false; }; }}>
								<button class:primary={!data.update.held}>{tr(data.update.held ? 'Spróbuj jeszcze raz' : 'Zaktualizuj i uruchom ponownie')}</button>
							</form>
						{:else}
							<p>{tr("Panel nie został uruchomiony przez")} <code>{tr("start-panel.bat")}</code> / <code>{tr("npm run panel")}</code>{tr(", więc nie może uruchomić się ponownie sam. Zamknij go i uruchom jeszcze raz przez")} <code>{tr("start-panel.bat")}</code>{tr(": zaktualizuje się przy starcie.")}</p>
						{/if}
					{:else if !data.update.error && data.update.checkedAt}
						<p class="ok"><Status s="ok" text="Masz najnowszą wersję panelu" /></p>
					{/if}
					<form method="POST" action="?/checkUpdate{at}" use:enhance><button>{tr("Sprawdź teraz")}</button></form>
				{/if}
			</div>
		</section>
	{/if}

	{#if tab === 'maszyna'}
		{@const m = data.machine}
		<section class="card" id="maszyna">
			<Line icon="server" level={!m.configured ? 'info' : m.ok ? 'ok' : 'warn'} title={m.name || 'Maszyna'} text={!m.configured ? 'Panel nie jest jeszcze połączony z maszyną. Pomoc prowadzi krok po kroku.' : m.ok ? 'połączona' : m.error || 'Sprawdzam połączenie.'}>
				<a class="btn" href={m.configured ? '/maszyna/diagnostyka' : '/pomoc'}>{tr(m.configured ? 'Sprawdź połączenie' : 'Jak podłączyć')}</a>
			</Line>
			<Line icon="zap" level={data.actionsEnabled ? 'ok' : 'info'} title="Akcje na maszynie i na GitHubie" text={data.actionsEnabled ? 'włączone' : m.off ? 'wyłączone. Włącza je PANEL_ACTIONS=1 w pliku .env i ponowne uruchomienie panelu.' : 'zablokowane w Ustawieniach'} />
			<Line icon="terminal" level={m.terminal ? 'ok' : 'info'} title="Terminal maszyny" text={m.terminal ? 'włączony, pyta o hasło i kod' : 'wyłączony. Włącza go PANEL_TERMINAL=1 w pliku .env i ponowne uruchomienie panelu.'}>
				{#if m.terminal}<a class="btn" href="/maszyna/terminal">{tr('Otwórz')}</a>{/if}
			</Line>
			<Line icon="desktop" title="Komputery" text="Twój laptop i inne komputery mają własną kategorię, z osobną zakładką Bezpieczeństwo."><a class="btn" href="/komputer">{tr('Otwórz')}</a></Line>
		</section>
		<Lock off={m.off} />
	{/if}

	{#if tab === 'konto'}
		<Account {data} {form} {at} />
	{/if}

	{#if tab === 'osoby'}
		<People {data} {form} {at} />
	{/if}

	{#if tab === 'zaawansowane'}
		<section class="section">
			<header><h2>{tr("Dziennik zdarzeń")}</h2><Help text="Kto i kiedy logował się do panelu albo coś w nim zmieniał. Służy do kontroli bezpieczeństwa." /><a class="btn ghost small" href="/dziennik">{tr("Cały dziennik, filtry i eksport")}</a></header>
			<div class="card flat scroll tbl audit">
				<table class="stack">
					<thead><tr><th>{tr("Kiedy")}</th><th>{tr("Kto")}</th><th>{tr("Co")}</th><th>{tr("Czego dotyczy")}</th><th>{tr("Wynik")}</th></tr></thead>
					<tbody>{#each data.audit as a}<tr><td>{tr(when(new Date(a.at).toISOString()))}</td><td>{tr(a.user)}</td><td>{tr(a.action)}</td><td>{tr(a.target)}</td><td>{#if /^(ok|success)/i.test(a.result ?? '')}<Status s="ok" text={a.result} />{:else if /fail|error|denied|błąd/i.test(a.result ?? '')}<Status s="bad" text={a.result} />{:else}{tr(a.result)}{/if}</td></tr>{:else}<tr><td colspan="5" class="mute">{tr("Jeszcze nic się nie wydarzyło.")}</td></tr>{/each}</tbody>
				</table>
			</div>
		</section>
	{/if}
</div>

<style>
	.tmdb form { display: grid; gap: 8px; max-width: 560px; }
	.tmdb .btns { display: flex; flex-wrap: wrap; gap: 8px; }
	.tmdb .btns button { min-height: 44px; }
	.upd { margin: 12px 0; }
	.upd .log { max-height: 220px; overflow: auto; white-space: pre-wrap; word-break: break-word; }
	.card h3 { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
	.nform { display: grid; gap: 6px; max-width: 640px; }
	.nform fieldset { border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 8px 12px; margin: 8px 0 0; display: grid; gap: 4px; min-width: 0; }
	.nform fieldset .chk { white-space: normal; align-items: flex-start; }
	.nform fieldset .chk input { margin-top: 3px; }
	.nform legend { font-weight: 600; padding: 0 4px; }
	.rowform { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
	.rowform input, .rowform select { width: auto; flex: 1 1 140px; }
	.card .rowform button { margin: 0; }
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
	.lk .section { margin: 0; }
	.lk .section + .section { margin-top: 8px; }
</style>
