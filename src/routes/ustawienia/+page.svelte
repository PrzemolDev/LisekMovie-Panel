<script>
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import { ago, when } from '#lib/format.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	let updating = $state(false);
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

<section class="section"><h1>Ustawienia</h1></section>

<section class="section">
	<header><h2>Repozytoria</h2><Help text="Lista repozytoriów, które panel obserwuje. Usunięcie z listy nic nie zmienia na GitHubie, panel po prostu przestaje je pokazywać." /></header>
	{#if form?.repoError}<p class="err" role="alert">{form.repoError}</p>{/if}
	{#if form?.repoOk}<p class="ok" role="status">{form.repoOk}</p>{/if}
	<div class="scroll">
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
								<button>Zapisz</button>
							</form>
						</td>
						<td><form method="POST" action="?/deleteRepo" use:enhance><input type="hidden" name="full_name" value={r.full_name} /><button class="danger" title="Usuń z listy panelu">Usuń</button></form></td>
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
			<button class="primary">Dodaj</button>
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

<section class="section" id="aktualizacja">
	<header><h2>Aktualizacja panelu</h2><Help text="Panel sam sprawdza co kilka godzin, czy na GitHubie jest jego nowsza wersja. Aktualizacja pobiera zmiany, buduje panel od nowa i uruchamia go ponownie. Twoje konto, ustawienia i dziennik zostają." /></header>
	<div class="card">
		<p>Wersja panelu: <b>{data.update.version}</b>{#if data.update.commit} <span class="mute small">({data.update.commit})</span>{/if}{#if data.update.checkedAt} · sprawdzono {ago(data.update.checkedAt)}{/if}</p>
		{#if updating}
			<p class="ok" role="status">Panel się aktualizuje i uruchamia ponownie. Może to potrwać 1–2 minuty, strona odświeży się sama.</p>
		{:else if data.update.mode === 'docker'}
			<p>Panel działa w Dockerze. Żeby go zaktualizować, na serwerze w folderze panelu wpisz: <code>git pull && docker compose up -d --build</code></p>
		{:else if data.update.mode === 'zip'}
			<p>Ten panel został pobrany jako ZIP, więc nie umie zaktualizować się sam. Pobierz nowy ZIP i rozpakuj go w to samo miejsce (folder <code>data</code> i plik <code>.env</code> zostaw), albo zainstaluj panel przez <code>git clone</code>, wtedy aktualizacja będzie jednym przyciskiem. Zobacz instrukcję, punkt „Aktualizacja”.</p>
		{:else}
			{#if data.update.error}<p class="err" role="alert">{data.update.error}</p>{/if}
			{#if form?.updateError}<p class="err" role="alert">{form.updateError}</p>{/if}
			{#if data.update.behind > 0}
				<p><b class="warn">Jest nowsza wersja panelu</b>: {data.update.behind} {data.update.behind === 1 ? 'zmiana' : 'zmian'}.</p>
				<ul class="small">{#each data.update.changes.slice(0, 15) as c (c.sha)}<li>{c.message} <span class="mute">({ago(c.date)})</span></li>{/each}</ul>
				{#if data.update.canRestart}
					<form method="POST" action="?/applyUpdate" use:enhance={() => { updating = true; return async ({ update }) => { await update({ invalidateAll: false }); waitForRestart(); }; }}>
						<button class="primary">Zaktualizuj i uruchom ponownie</button>
					</form>
				{:else}
					<p>Panel nie został uruchomiony przez <code>start-panel.bat</code> / <code>npm run panel</code>, więc nie może uruchomić się ponownie sam. Zamknij go i uruchom jeszcze raz przez <code>start-panel.bat</code>: zaktualizuje się przy starcie.</p>
				{/if}
			{:else if !data.update.error && data.update.checkedAt}
				<p class="ok">Masz najnowszą wersję panelu.</p>
			{/if}
			<form method="POST" action="?/checkUpdate" use:enhance><button>Sprawdź teraz</button></form>
		{/if}
	</div>
</section>

<section class="section">
	<header><h2>GitHub</h2></header>
	<div class="card">
		<p>Token GitHuba: {#if data.token.present}<b class="ok">ustawiony</b> (wartość nigdy nie jest pokazywana){:else}<b class="err">brak</b>: dopisz <code>GITHUB_TOKEN=…</code> w pliku <code>.env</code> i uruchom panel ponownie.{/if}
			<Help text="Token to hasło dla programów. Panel używa go tylko po stronie serwera, przeglądarka nigdy go nie widzi. Wystarczy token tylko do odczytu." /></p>
		{#if data.token.rate.remaining != null}<p>Limit zapytań: zostało <b>{data.token.rate.remaining}</b> z {data.token.rate.limit}, odnowi się {when(new Date(data.token.rate.reset).toISOString())}. Odpowiedzi z pamięci podręcznej oszczędziły {data.token.rate.saved} zapytań.</p>{/if}
		<p>Akcje (ponawianie, anulowanie, uruchamianie ręczne): <b>{data.actionsEnabled ? 'włączone' : 'wyłączone'}</b>{#if data.actionsEnabled} · token do akcji: <b>{data.writeToken ? 'osobny' : 'ten sam co do czytania'}</b>{/if}. <Help text="Domyślnie panel tylko czyta. Żeby włączyć akcje, w pliku .env ustaw PANEL_ACTIONS=1 i dodaj GITHUB_WRITE_TOKEN z uprawnieniem Actions: Read and write. Każda akcja wymaga potwierdzenia i trafia do dziennika poniżej." /></p>
	</div>
</section>

<section class="section">
	<header><h2>Konto</h2></header>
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
	</div>
</section>

<section class="section">
	<header><h2>Dziennik zdarzeń</h2><Help text="Kto i kiedy logował się do panelu albo coś w nim zmieniał. Służy do kontroli bezpieczeństwa." /></header>
	<div class="scroll">
		<table class="stack">
			<thead><tr><th>Kiedy</th><th>Kto</th><th>Co</th><th>Czego dotyczy</th><th>Wynik</th></tr></thead>
			<tbody>{#each data.audit as a}<tr><td>{when(new Date(a.at).toISOString())}</td><td>{a.user}</td><td>{a.action}</td><td>{a.target}</td><td>{a.result}</td></tr>{/each}</tbody>
		</table>
	</div>
</section>

<style>
	.rowform { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
	.rowform input, .rowform select { width: auto; flex: 1 1 140px; }
	.chk { display: flex; gap: 6px; align-items: center; margin: 0; font-weight: 400; white-space: nowrap; }
	.chk input { width: auto; min-height: 0; flex: none; }
	.add { margin-top: 14px; }
	.grid2 { display: grid; gap: 10px 18px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); align-items: end; }
	.danger:hover { border-color: var(--bad); color: var(--bad); }
	.ok { color: var(--ok); }
	.card button { margin-top: 12px; }
	.codes { columns: 2; padding-left: 22px; }
</style>
