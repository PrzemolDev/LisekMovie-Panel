<script>
	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Status from '#lib/components/Status.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import CopyText from '#lib/components/CopyText.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import { ago, when } from '#lib/format.js';
	import { setPref, ADVANCED_ADDS, SETTINGS_TABS } from '#lib/prefs.js';
	import Facts from '#lib/components/look/Facts.svelte';
	import Head from '#lib/components/look/Head.svelte';
	import SettingsTabs from '#lib/components/look/SettingsTabs.svelte';
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { passkeyAdd, passkeySupport } from '#lib/passkey-client.js';
	import { toast } from '#lib/toast.svelte.js';
	import PanelBackups from '#lib/components/PanelBackups.svelte';
	import SecondCheck from '#lib/components/SecondCheck.svelte';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	let updating = $state(false);
	let pk = $state(/** @type {'ok' | 'insecure' | 'unsupported' | ''} */ (''));
	let pkCode = $state('');
	let pkBusy = $state(false);
	let pkError = $state('');
	let copied = $state(false);
	onMount(() => (pk = passkeySupport()));
	let pkAsking = $state(false);
	let inviteTotp = $state('');
	let inviteAsking = $state(false);
	// Adding a passkey is confirmed with a 2FA code or with a passkey the account already has.
	/** @param {string} code */
	async function addPasskey(code) {
		pkBusy = true;
		pkError = '';
		const r = await passkeyAdd(code);
		pkBusy = false;
		if (!r.ok) pkError = r.error ?? '';
		else {
			pkCode = '';
			toast('ok', tr('Klucz dostępu dodany. Możesz nim logować się bez hasła.'));
			await invalidateAll();
		}
	}
	/** @param {string} text */
	async function copy(text) {
		await navigator.clipboard?.writeText(text).catch(() => {});
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}
	const adv = $derived(data.mode === 'advanced');
	// Modern look: one sub-tab at a time, kept in the address. Links with a # (from alerts and search) open their tab.
	const classic = $derived(data.look === 'classic');
	const isTab = (/** @type {string|null} */ t) => t !== 'dziennik' && SETTINGS_TABS.some(([id]) => id === t);
	const asked = $derived(page.url.searchParams.get('zakladka'));
	const tab = $derived(isTab(asked) ? String(asked) : data.ghMessage ? 'konto' : 'wyglad');
	// Forms come back to the sub-tab they were sent from.
	const at = $derived(classic ? '' : `&zakladka=${tab}`);
	afterNavigate(() => {
		const t = page.url.hash.slice(1);
		if (!classic && isTab(t) && t !== tab) goto(`/ustawienia?zakladka=${t}`, { replaceState: true });
	});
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
	const tr = useTr();
</script>

<svelte:head><title>{tr("Ustawienia · LisekMovie Panel")}</title></svelte:head>

<div class={classic ? undefined : 'lk'}>
	{#if classic}
		<section class="section">
			<h1>{tr("Ustawienia")}</h1>
			<p class="lede">{tr("Wygląd, obserwowane repozytoria, powiadomienia, konto i dziennik zdarzeń.")}</p>
		</section>
	{:else}
		<Head title="Ustawienia" text="Wygląd, konta i to, co panel obserwuje." />
		<SettingsTabs on={tab} />
		<Facts items={[
			['sparkles', 'Wersja panelu', data.update.behind > 0 ? `${data.update.version}, jest nowsza` : data.update.checkedAt && !data.update.error ? `${data.update.version}, najnowsza` : data.update.version, data.update.behind > 0 ? 'warn' : 'ok'],
			['bell', 'Powiadomienia', [data.notify.discord && 'Discord', data.notify.email && 'e-mail', data.notify.webhook && 'webhook'].filter(Boolean).join(', ') || 'wyłączone'],
			['folder', 'Obserwowane repozytoria', data.repos.length]
		]} />
	{/if}

	{#if classic || tab === 'wyglad'}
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
					<span class="lbl">{tr("Układ stron")}</span>
					<div class="choices" role="group" aria-label={tr("Układ stron")}>
						{#each [['modern', 'Nowy widok', 'Najpierw odpowiedź, potem liczby i wykresy', 'dashboard'], ['classic', 'Klasyczny widok', 'Poprzedni wygląd wszystkich stron', 'compact']] as [id, label, text, icon]}
							<button class="choice" class:on={data.look === id} aria-pressed={data.look === id} onclick={() => setPref({ look: id }, data)}><Icon name={icon} size={18} /><span><b>{tr(label)}</b><span class="xs">{tr(text)}</span></span></button>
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

	{#if classic || tab === 'repozytoria'}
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

	{#if classic || tab === 'repozytoria'}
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

	{#if classic || tab === 'powiadomienia'}
		<section class="section" id="powiadomienia">
			<header><h2>{tr("Powiadomienia")}</h2><Help text="Panel może sam dać znać, gdy coś się stanie: testy przestały przechodzić, znowu działają, wyszła nowa wersja. Wiadomość przychodzi na Discorda, na e-mail albo do innego programu (webhook). Adresy są przechowywane tylko na serwerze panelu." /></header>
			{#if form?.notifyOk}<p class="ok" role="status">{tr(form.notifyOk)}</p>{/if}
			{#if form?.notifyError}<p class="err" role="alert">{tr(form.notifyError)}</p>{/if}
			{#each Object.entries(data.notify.errors) as [k, v]}<p class="err small">{tr("Ostatnia próba (")}{tr(k)}{tr(") nie udała się:")} {tr(v)}</p>{/each}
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
				</fieldset>

				<div class="row"><button class="primary">{tr("Zapisz powiadomienia")}</button></div>
			</form>
			<form method="POST" action="?/notifyTest{at}" use:enhance style="margin-top:8px"><button><Icon name="mail" size={16} />{tr("Wyślij wiadomość testową")}</button></form>
		</section>
	{/if}

	{#if classic || tab === 'kopie'}
		<PanelBackups backups={data.backups} {form} {at} hasPassword={data.account.hasPassword} onrestart={waitForRestart} />
	{/if}

	{#if classic || tab === 'aktualizacja'}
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

	{#if classic || tab === 'aktualizacja'}
		<section class="section" id="github">
			<header><h2>{tr("GitHub")}</h2></header>
			<div class="card">
				<p>{tr("Token GitHuba:")} {#if data.token.present}<Status s="ok" text="ustawiony" /> {tr("(wartość nigdy nie jest pokazywana)")}{:else}<Status s="bad" text="brak" />{tr(": dopisz")} <code>{tr("GITHUB_TOKEN=…")}</code> {tr("w pliku")} <code>{tr(".env")}</code> {tr("i uruchom panel ponownie.")}{/if}
					<Help text="Token to hasło dla programów. Panel używa go tylko po stronie serwera, przeglądarka nigdy go nie widzi. Wystarczy token tylko do odczytu." /></p>
				{#each data.token.ends as t (t.which)}
					<p>{tr(t.which === 'read' ? 'Token do czytania działa do:' : 'Token do akcji działa do:')} <b>{tr(when(new Date(t.expires).toISOString()))}</b></p>
				{/each}
				{#if data.token.present}
					<details><summary class="small">{tr("Jak odnowić token")}</summary>
						<ol class="small">
							<li>{tr("Otwórz")} <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noreferrer">{tr("swoje tokeny na GitHubie")}</a> {tr("i kliknij ten, którego używa panel.")}</li>
							<li>{tr("Kliknij „Regenerate token”, wybierz nowy termin i skopiuj token.")}</li>
							<li>{tr("W folderze panelu otwórz plik .env w Notatniku i wklej nowy token po GITHUB_TOKEN= (token do akcji: po GITHUB_WRITE_TOKEN=).")}</li>
							<li>{tr("Zapisz plik i uruchom panel ponownie.")}</li>
						</ol>
					</details>
				{/if}
				{#if data.token.rate.remaining != null}<p>{tr("Limit zapytań: zostało")} <b>{tr(data.token.rate.remaining)}</b> {tr("z")} {tr(data.token.rate.limit)}{tr(", odnowi się")} {tr(when(new Date(data.token.rate.reset).toISOString()))}{tr(". Odpowiedzi z pamięci podręcznej oszczędziły")} {tr(data.token.rate.saved)} {tr("zapytań.")}</p>{/if}
				<p>{tr("Akcje (ponawianie, anulowanie, uruchamianie ręczne):")} <Status s={data.actionsEnabled ? 'ok' : 'info'} text={data.actionsEnabled ? 'włączone' : 'wyłączone'} />{#if data.actionsEnabled} {tr("· token do akcji:")} <b>{tr(data.writeToken ? 'osobny' : 'ten sam co do czytania')}</b>{/if}. <Help text="Domyślnie panel tylko czyta. Żeby włączyć akcje, w pliku .env ustaw PANEL_ACTIONS=1 i dodaj GITHUB_WRITE_TOKEN z uprawnieniem Actions: Read and write. Każda akcja wymaga potwierdzenia i trafia do dziennika poniżej." /></p>
			</div>
		</section>
	{/if}

	{#if classic || tab === 'konto'}
		<section class="section">
			<header id="konto"><h2>{tr("Konto")}</h2></header>
			<div class="grid">
				<div class="card">
					<h3><Icon name="key" size={17} />{tr("Klucze dostępu (passkey)")} <Help text="Logowanie jednym dotknięciem: Windows Hello, odcisk palca, telefon albo klucz USB. Bez hasła i bez kodu 2FA, a nie da się go wyłudzić. Działa tylko pod adresem, pod którym go dodasz (http://localhost albo HTTPS)." /></h3>
					{#if data.account.passkeys.length}
						<ul class="keys">
							{#each data.account.passkeys as k (k.id)}
								<li><span><b>{tr(k.name)}</b><span class="xs mute">{tr('dodany')} {tr(ago(new Date(k.created_at).toISOString()))}{#if k.last_used_at}{tr(', użyty')} {tr(ago(new Date(k.last_used_at).toISOString()))}{/if}</span></span>
									<Confirm action="?/passkeyRemove{at}" small totp icon="trash" label="Usuń klucz" fields={{ id: k.id }} text="Klucz „{k.name}” przestanie otwierać panel. Zostaje jeszcze na urządzeniu, tam możesz go usunąć osobno." /></li>
							{/each}
						</ul>
					{:else}
						<p class="small mute">{tr("Nie masz jeszcze klucza. Dodaj go, a następnym razem zalogujesz się jednym dotknięciem.")}</p>
					{/if}
					{#if pk === 'ok'}
						<form class="addkey" onsubmit={(e) => { e.preventDefault(); addPasskey(pkCode); }}>
							<SecondCheck bind:code={pkCode} bind:busy={pkAsking} disabled={pkBusy} label="Kod 2FA z telefonu (potwierdzenie)" onconfirm={addPasskey} />
							<p class="small mute">{tr(data.account.hasTotp ? 'Po potwierdzeniu przeglądarka zapyta, gdzie zapisać nowy klucz.' : 'Najpierw potwierdź kluczem, który już masz. Potem przeglądarka zapyta, gdzie zapisać nowy.')}</p>
							{#if data.account.hasTotp || pkBusy}<button class="primary" disabled={pkBusy || pkAsking || pkCode.replace(/\s/g, '').length < 6}>{#if pkBusy}<Icon name="spinner" size={16} class="spin" />{tr("Czekam na klucz…")}{:else}<Icon name="plus" size={16} />{tr("Dodaj klucz dostępu")}{/if}</button>{/if}
						</form>
					{:else if pk === 'insecure'}
						<p class="small mute">{tr("Pod tym adresem przeglądarka nie pozwala dodać klucza. Otwórz panel przez http://localhost (na komputerze z panelem) albo przez HTTPS.")}</p>
					{:else if pk === 'unsupported'}
						<p class="small mute">{tr("Ta przeglądarka nie obsługuje kluczy dostępu.")}</p>
					{/if}
					{#if pkError}<p class="err" role="alert">{tr(pkError)}</p>{/if}
					{#if form?.pkError}<p class="err" role="alert">{tr(form.pkError)}</p>{/if}
					{#if form?.pkOk}<p class="ok" role="status">{tr(form.pkOk)}</p>{/if}
				</div>
				<div class="card">
					<h3><Icon name="desktop" size={17} />{tr("Zapamiętane komputery")} <Help text="Na zapamiętanym komputerze logujesz się samym hasłem, bez kodu 2FA, przez 30 dni. Zaznacz „Zapamiętaj ten komputer” przy logowaniu. Zmiana hasła zapomina wszystkie." /></h3>
					{#if data.account.devices.length}
						<ul class="keys">
							{#each data.account.devices as d (d.id)}
								<li><span><b>{tr(d.label)}</b><span class="xs mute">{tr('do')} {tr(when(new Date(d.expires_at).toISOString()))}{#if d.last_used_at}{tr(', użyty')} {tr(ago(new Date(d.last_used_at).toISOString()))}{/if}</span></span>
									<form method="POST" action="?/forgetDevice{at}" use:enhance><input type="hidden" name="id" value={d.id} /><button class="ghost small">{tr("Zapomnij")}</button></form></li>
							{/each}
						</ul>
						<form method="POST" action="?/forgetDevice{at}" use:enhance><input type="hidden" name="id" value="all" /><button>{tr("Zapomnij wszystkie")}</button></form>
					{:else}
						<p class="small mute">{tr("Żaden komputer nie jest zapamiętany.")}</p>
					{/if}
					{#if form?.devOk}<p class="ok" role="status">{tr(form.devOk)}</p>{/if}
				</div>
				{#if data.account.hasPassword}
				<form method="POST" action="?/password{at}" use:enhance class="card">
					<h3>{tr("Zmień hasło")}</h3>
					<label for="cur">{tr("Obecne hasło")}</label><input id="cur" name="current" type="password" autocomplete="current-password" required />
					<label for="np">{tr("Nowe hasło (min. 12 znaków)")}</label><input id="np" name="password" type="password" autocomplete="new-password" required minlength="12" />
					<label for="np2">{tr("Powtórz nowe hasło")}</label><input id="np2" name="password2" type="password" autocomplete="new-password" required minlength="12" />
					{#if form?.pwError}<p class="err" role="alert">{tr(form.pwError)}</p>{/if}
					{#if form?.pwOk}<p class="ok" role="status">{tr(form.pwOk)}</p>{/if}
					<button class="primary">{tr("Zmień hasło")}</button>
				</form>
				<form method="POST" action="?/recovery{at}" use:enhance class="card">
					<h3>{tr("Kody odzyskiwania")}</h3>
					<p>{tr("Zostało")} <b>{tr(data.recoveryLeft)}</b> {tr("niewykorzystanych kodów.")} <Help text="Kod odzyskiwania zastępuje kod z telefonu, gdy go zgubisz. Każdy działa raz. Wygenerowanie nowych unieważnia stare." /></p>
					<label for="cur2">{tr("Hasło (dla potwierdzenia)")}</label><input id="cur2" name="current" type="password" autocomplete="current-password" required />
					{#if form?.rcError}<p class="err" role="alert">{tr(form.rcError)}</p>{/if}
					{#if form?.codes}<p class="ok">{tr("Nowe kody (zapisz je teraz, stare już nie działają):")}</p><ol class="codes">{#each form.codes as c}<li><code>{tr(c)}</code></li>{/each}</ol>{/if}
					<button>{tr("Wygeneruj nowe kody")}</button>
				</form>
				{:else}
					<div class="card">
						<h3>{tr("Hasło")}</h3>
						<p class="small mute">{tr("To konto loguje się tylko kluczami dostępu, bez hasła, dlatego warto mieć dwa klucze, np. komputer i telefon. Gdy zgubisz wszystkie, uruchom odzyskaj-dostep.bat na komputerze z panelem albo poproś innego administratora o nowe zaproszenie.")}</p>
					</div>
				{/if}
				<div class="card">
					<h3>{tr("Logowanie przez GitHub")} <Help text="Zamiast hasła i kodu z telefonu możesz logować się kontem GitHub (GitHub ma własne 2FA). Działa tylko konto, które tu połączysz. Wymaga aplikacji OAuth założonej na GitHubie (zobacz instrukcję)." /></h3>
					{#if data.ghMessage}<p class="ok" role="status">{tr(data.ghMessage)}</p>{/if}
					{#if !data.github.enabled}
						<p class="small mute">{tr("Wyłączone. Żeby włączyć, ustaw GITHUB_OAUTH_CLIENT_ID i GITHUB_OAUTH_CLIENT_SECRET w pliku .env (instrukcja docs/USER-GUIDE.md, część „Sign in with GitHub”).")}</p>
					{:else if data.github.login}
						<p>{tr("Połączone z kontem")} <b>{tr(data.github.login)}</b>.</p>
						<form method="POST" action="?/ghUnlink{at}" use:enhance><button>{tr("Odłącz")}</button></form>
					{:else}
						<p class="small">{tr("Twoje konto panelu nie jest jeszcze połączone z GitHubem.")}</p>
						<Confirm action="?/ghLink{at}" totp icon="link" label="Połącz z GitHubem" text="Tym kontem GitHub będzie można logować się do panelu bez hasła, więc najpierw potwierdź, że to ty." onDone={(r) => r?.type === 'success' && location.assign('/login/github?link=1')} />
					{/if}
				</div>
			</div>
		</section>
	{/if}

	{#if classic || tab === 'osoby'}
		<section class="section" id="osoby">
			<header><h2>{tr("Osoby i role")}</h2><Help text="Kto ma dostęp do panelu i co może zrobić. Każda osoba ma własne hasło i kod 2FA; nikt nie dzieli konta." /></header>
			<p>{tr("Twoja rola:")} <b>{tr(data.roles.find((/** @type {any} */ r) => r.k === data.user?.role)?.label)}</b>.</p>
			<ul class="roles">{#each data.roles as r}<li><b>{tr(r.label)}</b>: {tr(r.text)}</li>{/each}</ul>
			{#if data.people}
				{#if form?.peopleError}<p class="err" role="alert">{tr(form.peopleError)}</p>{/if}
				<div class="card flat scroll tbl">
					<table class="stack">
						<thead><tr><th>{tr("Osoba")}</th><th>{tr("Rola")}</th><th>{tr("Od kiedy")}</th><th><span class="sr">{tr("Akcje")}</span></th></tr></thead>
						<tbody>
							{#each data.people.users as u}
								<tr>
									<td data-l="Osoba"><b>{tr(u.name)}</b>{#if u.id === data.user?.id}{tr(' ')}<span class="small mute">{tr("(ty)")}</span>{/if}{#if u.github_login}<div class="small mute">{tr("GitHub:")} {tr(u.github_login)}</div>{/if}</td>
									<td data-l="Rola">{tr(data.roles.find((/** @type {any} */ r) => r.k === u.role)?.label)}</td>
									<td data-l="Od kiedy">{tr(ago(new Date(u.created_at).toISOString()))}</td>
									<td class="acts">
										{#if u.id !== data.user?.id}
											{#each data.roles.filter((/** @type {any} */ r) => r.k !== u.role) as r}
												<Confirm action="?/setRole{at}" small totp label="Zmień na: {r.label}" fields={{ id: String(u.id), role: r.k }} text="{u.name} dostanie rolę {r.label}. {r.text} Zmiana działa od razu." />
											{/each}
											<Confirm action="?/removeUser{at}" small danger totp icon="trash" label="Usuń dostęp" fields={{ id: String(u.id) }} text="{u.name} zostanie wylogowany i nie zaloguje się już do panelu. Dziennik zdarzeń zostaje." />
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				<form method="POST" action="?/invite{at}" use:enhance={() => async ({ update }) => { await update({ reset: false }); inviteTotp = ''; }} class="invite">
					<label for="inv-role">{tr("Zaproś osobę z rolą")}</label>
					<select id="inv-role" name="role">{#each data.roles as r}<option value={r.k} selected={r.k === 'viewer'}>{tr(r.label)}</option>{/each}</select>
					<SecondCheck bind:code={inviteTotp} bind:busy={inviteAsking} />
					<button class="primary" disabled={inviteAsking}><Icon name="plus" size={16} />{tr("Utwórz zaproszenie")}</button>
					{#if form?.inviteError}<p class="err" role="alert">{tr(form.inviteError)}</p>{/if}
				</form>
				{#if form?.inviteCode}
					<div class="card code">
						<p>{tr("Zaproszenie dla roli")} <b>{tr(form.inviteRole)}</b>{tr(". Przekaż tej osobie kod (działa raz, przez 48 godzin):")}</p>
						<div class="invl">
							<div class="qr" aria-label={tr("Kod QR z linkiem zaproszenia")}>{@html form.inviteQr}</div>
							<div>
								<p class="small">{tr("Najprościej: wyślij link albo pokaż kod QR do zeskanowania telefonem. Kod jest już w linku.")}</p>
								<p class="lnk mono small">{form.inviteLink}</p>
								<button onclick={() => copy(form.inviteLink)}><Icon name={copied ? 'check' : 'copy'} size={15} />{tr(copied ? 'Skopiowano' : 'Kopiuj link')}</button>
								<p class="small mute">{tr("Albo sam kod:")} <b class="mono">{form.inviteCode}</b></p>
							</div>
						</div>
						<p class="small">{tr("Ta osoba otwiera link, wpisuje nazwę i wybiera klucz dostępu albo hasło z 2FA. Link i kod pokazujemy tylko teraz.")}</p>
						<p class="xs mute">{tr("Link prowadzi pod ten sam adres, pod którym masz otwarty panel. Jeśli wysyłasz go komuś spoza tego komputera, otwórz panel pod adresem, który ta osoba zna (np. adres w sieci domowej albo HTTPS).")}</p>
					</div>
				{/if}
				{#if data.people.invites.length}
					<p class="small mute">{tr("Niewykorzystane zaproszenia:")}</p>
					<ul class="inv">
						{#each data.people.invites as i}
							<li>{tr(data.roles.find((/** @type {any} */ r) => r.k === i.role)?.label)}{tr(", od")} {tr(i.created_by)}{tr(", wygasa")} {tr(when(new Date(i.expires_at).toISOString()))}
								<form method="POST" action="?/revokeInvite{at}" use:enhance><input type="hidden" name="id" value={i.id} /><button class="ghost small">{tr("Anuluj")}</button></form></li>
						{/each}
					</ul>
				{/if}
			{:else}
				<p class="small mute">{tr("Osobami i rolami zarządza administrator panelu.")}</p>
			{/if}
		</section>
	{/if}

	{#if classic}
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
	.upd { margin: 12px 0; }
	.upd .log { max-height: 220px; overflow: auto; white-space: pre-wrap; word-break: break-word; }
	.roles { margin: 8px 0 14px; padding-left: 20px; color: var(--ink-2); }
	.roles li { margin: 4px 0; }
	.acts { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
	.invite { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; margin-top: 14px; }
	.invite label { margin: 0; flex-basis: 100%; }
	.invite :global(.second), .invite .err { flex-basis: 100%; margin: 0; }
	.invite select { width: auto; min-width: 180px; }
	.code { margin-top: 12px; border-color: var(--gold); }
	.invl { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; margin: 10px 0; }
	.invl > div:last-child { flex: 1; min-width: 220px; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
	.qr { background: #fff; padding: 8px; border-radius: var(--radius); width: 176px; flex: 0 0 auto; }
	.qr :global(svg) { display: block; width: 160px; height: 160px; }
	.lnk { word-break: break-all; background: var(--surface-2); padding: 8px 10px; border-radius: var(--radius-sm); margin: 0; width: 100%; }
	.card h3 { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
	.keys { list-style: none; padding: 0; margin: 4px 0 12px; display: grid; gap: 6px; }
	.keys li { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 10px; border: 1px solid var(--line); border-radius: var(--radius-sm); }
	.keys li > span { display: flex; flex-direction: column; min-width: 0; }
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
	.lk .section { margin: 0; }
	.lk .section + .section { margin-top: 8px; }
</style>
