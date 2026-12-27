<script>
	import MachineFacts from '#lib/components/MachineFacts.svelte';

	import { useTr, dateLocale } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import LiveLog from '#lib/components/LiveLog.svelte';
	import Status from '#lib/components/Status.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { ago, bytes } from '#lib/format.js';
	import { later } from '#lib/later.svelte.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const adv = $derived(data.mode === 'advanced');
	// Streamed from the machine: the page shows at once, these fill in.
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const B = later(() => data.backups);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const E = later(() => data.env);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const J = later(() => data.job);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const I = later(() => data.install);
	/** @type {any} */
	const inst = $derived(/** @type {any} */ (I.value));
	const METHOD = /** @type {Record<string, [string, string]>} */ ({
		source: ['ze źródeł (kompilacja na maszynie)', 'Aktualizacja pobiera nowy kod i buduje serwer na tej maszynie. Na słabszym komputerze trwa to długo.'],
		docker: ['Docker Compose', 'Aktualizacja pobiera nowe obrazy i uruchamia kontenery od nowa. Dane w wolumenach zostają.'],
		release: ['gotowa paczka z GitHuba', 'Aktualizacja pobiera najnowszą paczkę z wydań na GitHubie i podmienia program.'],
		deb: ['paczka .deb (apt)', 'Aktualizacja instaluje nowszą wersję paczki przez apt, jak każdy program w systemie.'],
		unknown: ['nie rozpoznano', 'Panel nie wie, jak serwer jest zainstalowany, więc aktualizuje go po staremu (~/update.sh).']
	});
	/** @type {any} */
	const backups = $derived(/** @type {any} */ (B.value) ?? { files: [] });
	/** @type {any} */
	const env = $derived(/** @type {any} */ (E.value) ?? { values: {} });
	const noRoot = $derived(data.root ? null : data.root === null ? 'Panel czeka na pierwszą odpowiedź maszyny.' : 'Wymaga pomocnika administratora: npm run host-setup -- --root');
	/** @type {any} */
	const job = $derived(/** @type {any} */ (J.value));
	const jobRunning = $derived(job?.state === 'running');
	const updating = $derived(data.update?.state === 'running' || backups?.updating);
	const busyWhy = $derived(updating ? 'Trwa aktualizacja serwera. Poczekaj, aż się skończy.' : jobRunning ? 'Trwa inne zadanie. Poczekaj, aż się skończy.' : null);
	const dbJob = $derived(job && /^db-/.test(job.name ?? ''));
	let showLog = $state(false);
	const KIND = /** @type {Record<string, string>} */ ({ update: 'przed aktualizacją', panel: 'zrobiona w panelu', 'before-restore': 'przed przywróceniem', other: 'inna' });
	const fmt = (/** @type {number|null} */ t) => (t ? new Date(t).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : '?');
	const newest = $derived(backups?.files?.[0]);

	// Settings form: values as on the machine, or the default when the line is missing.
	const val = (/** @type {any} */ f) => env?.values?.[f.key] ?? f.def;
	const shownFields = $derived((data.fields ?? []).filter((/** @type {any} */ f) => adv || !f.advanced));
	/** @type {HTMLFormElement|undefined} */
	let envForm = $state();
	const previewFields = $derived(Object.fromEntries((form?.preview ?? []).map((/** @type {any} */ c) => [c.key, c.to])));

	/** When a job finishes, read the page again (new backup in the list, server state). @param {string} l */
	const onJobLine = (l) => {
		if (l.startsWith('== finished')) setTimeout(() => invalidateAll(), 800);
	};
	const tr = useTr();
</script>

<svelte:head><title>{tr("Serwer · Maszyna · LisekMovie Panel")}</title></svelte:head>

{#if !data.configured}
	<p class="mute section">{tr("Maszyna nie jest podłączona. Zobacz zakładkę Przegląd.")}</p>
{:else}
	<section class="section">
		<header><h1>{tr("Serwer LisekMovie")}</h1><Help text="Wersja serwera, kopie bazy danych (filmy, konta, postępy oglądania) i ustawienia serwera. Każda zmiana zapisuje się w dzienniku zdarzeń." /></header>
	{#if data.configured}
		<MachineFacts items={[
			['server','Proces serwera',data.service ? (data.service.running ? 'działa':'nie działa') : data.offline ? 'nie wiadomo' : null],
			['database','Kopie bazy danych',B.ready && !backups.error ? backups.files?.length : null],
			['clock','Ostatnia kopia',newest?.at ? ago(newest.at) : null]
		]}/>
	{/if}
		{#if data.root === false}<p class="small notice"><Icon name="lock" size={14} /> {tr("Na maszynie nie ma pomocnika administratora, więc większość przycisków jest wyłączona. Zainstaluj go raz: w folderze panelu")} <code>{tr("npm run host-setup -- --root")}</code>.</p>{/if}

		<article class="card">
			<div class="hd"><h2><Icon name="download" size={18} />{tr("Wersja")}</h2>{#if data.service}<Status s={data.service.running ? 'ok' : 'bad'} text={data.service.running ? 'serwer działa' : 'serwer nie działa'} />{:else if data.offline}<Status s="warn" text="maszyna nie odpowiada" />{/if}</div>
			{#if inst && !inst.error}
				{@const m = METHOD[inst.method] ?? METHOD.unknown}
				<p><b>{tr("Instalacja:")}</b> {tr(m[0])}{#if inst.version}{tr(' ')}{tr("· wersja")} <span class="mono">{tr(inst.version)}</span>{/if}<Help text={m[1] + ' Panel rozpoznaje to sam (plik install.conf serwera, paczka, Docker), więc po przeniesieniu serwera na inny komputer aktualizuje go tak, jak tam jest postawiony.'} /></p>
				{#if !inst.safe && inst.method !== 'unknown'}<p class="small warnline"><Icon name="lock" size={14} />{tr("Folder ze skryptem aktualizacji nie należy do administratora systemu, więc panel go nie uruchamia. Pokaż to koledze.")}</p>{/if}
				{#if adv}<p class="small mute mono">{tr(inst.updater || inst.package)}{#if inst.gitDir}{tr(' ')}{tr("· git")} {tr(inst.gitDir)}{/if}</p>{/if}
			{/if}
			<p>{tr("Aktualizacja (przycisk w Przeglądzie)")} <b>{tr("najpierw robi kopię bazy")}</b>{tr(", potem buduje nową wersję. Jeśli nowa wersja nie wystartuje, skrypt")} <b>{tr("sam wraca do poprzedniej")}</b>{tr(". Twoje dane i filmy nie są ruszane.")}</p>
			{#if form?.checkOk}
				<Verdict compact v={{ level: form.available ? 'info' : 'ok', title: form.checkOk, text: form.available ? 'Możesz ją zainstalować w Przeglądzie: „Zaktualizuj serwer”.' : 'Nic nie musisz robić.' }} />
				{#if adv && form.checkText}<pre class="log short">{tr(form.checkText)}</pre>{/if}
			{/if}
			{#if data.actionsEnabled}
				<div class="acts">
					<form method="POST" action="?/check" use:enhance={() => { showLog = false; return async ({ update }) => update({ reset: false }); }}>
						<button disabled={!!noRoot || !!updating}><Icon name="search" size={16} />{tr("Sprawdź, czy jest nowsza wersja")}</button>
					</form>
					<a class="btn ghost" href="/maszyna#zarzadzanie"><Icon name="download" size={16} />{tr("Aktualizacja i jej log")}</a>
				</div>
				<p class="small mute">{tr("Sprawdzanie trwa kilkanaście sekund i niczego nie zmienia.")}</p>
			{/if}
		</article>

		<article class="card" id="kopie">
			<div class="hd"><h2><Icon name="database" size={18} />{tr("Kopie bazy danych")}</h2><Help text="Baza danych to wszystko oprócz samych plików filmów: konta, biblioteki, obejrzane odcinki, postęp oglądania, ustawienia. Kopia to jeden spakowany plik na maszynie. Skrypt aktualizacji trzyma 5 najnowszych kopii, starsze usuwa sam." /></div>
			{#if !B.ready}
				<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Pytam maszynę o kopie bazy…")}</p>
			{:else if backups.error}
				<p class="err">{tr(backups.error)}</p>
			{:else}
				{#if !backups.files.length}
					<Verdict compact v={{ level: 'warn', title: 'Nie ma jeszcze żadnej kopii', text: 'Zrób pierwszą teraz. Trwa zwykle kilkanaście sekund.' }} />
				{:else}
					<Verdict compact v={{ level: newest && Date.now() - newest.at < 14 * 864e5 ? 'ok' : 'warn', title: `Ostatnia kopia: ${ago(newest.at)}`, text: `${fmt(newest.at)}, ${bytes(newest.size)}. Kopii na maszynie: ${backups.files.length}.`, next: Date.now() - newest.at < 14 * 864e5 ? undefined : 'Ostatnia kopia jest starsza niż 2 tygodnie. Zrób nową.' }} />
				{/if}
				{#if !backups.pgDump}<p class="small warnline"><Icon name="warn" size={14} />{tr("Na maszynie nie ma programu pg_dump, więc kopia się nie uda. Kolega może go doinstalować (pakiet postgresql-client).")}</p>{/if}
				{#if data.actionsEnabled}
					<div class="acts">
						<Confirm action="?/backup" icon="database" primary label="Zrób kopię teraz" blocked={noRoot ?? busyWhy} onDone={() => (showLog = true)} text="Maszyna zapisze kopię całej bazy danych do jednego pliku w {backups.dir}. Serwer działa dalej, nikt nic nie zauważy. Potrzeba co najmniej 500 MB wolnego miejsca." />
					</div>
				{/if}
				{#if backups.files.length}
					<div class="card flat tbl">
						<table class="stack">
							<thead><tr><th>{tr("Kiedy")}</th><th>{tr("Rodzaj")}</th><th class="num">{tr("Rozmiar")}</th>{#if adv}<th>{tr("Wersja serwera")}</th>{/if}<th><span class="sr">{tr("Akcje")}</span></th></tr></thead>
							<tbody>
								{#each backups.files as b}
									<tr>
										<td data-l="Kiedy">{tr(fmt(b.at))}<div class="small mute">{tr(ago(b.at))}</div></td>
										<td data-l="Rodzaj">{tr(KIND[b.kind])}</td>
										<td data-l="Rozmiar" class="num">{tr(bytes(b.size))}</td>
										{#if adv}<td data-l="Wersja serwera" class="mono small">{tr(b.version)}</td>{/if}
										<td class="r">
											{#if data.actionsEnabled}
												{#if data.agent >= 13}<Confirm action="?/test" small icon="check" label="Wypróbuj" title="Wypróbuj kopię bazy" fields={{ name: b.name }} blocked={noRoot ?? busyWhy} onDone={() => (showLog = true)}
													effects={[['database', 'Maszyna odtworzy tę kopię w osobnej, tymczasowej bazie i policzy, co w niej jest.'], ['ok', 'Prawdziwa baza zostaje nietknięta, a serwer działa dalej.', 'ok'], ['trash', 'Po próbie tymczasowa baza jest usuwana.']]} />{/if}
												<Confirm action="?/restore" small icon="undo" danger totp wait label="Przywróć" title="Przywróć bazę z kopii" fields={{ name: b.name }} blocked={noRoot ?? busyWhy} onDone={() => (showLog = true)}
													interrupts="Serwer będzie wyłączony na czas przywracania (zwykle minuta lub dwie)."
													effects={[['database', `Baza wróci do stanu z ${fmt(b.at)}.`], ['warn', 'Wszystko, co zmieniło się później (nowe konta, obejrzane odcinki, postęp), zniknie.', 'warn'], ['ok', 'Najpierw panel zrobi kopię obecnej bazy, więc to da się cofnąć. Jeśli przywracanie się nie uda, baza zostanie taka jak teraz.', 'ok']]} />
											{/if}
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			{/if}
			{#if dbJob || showLog}
				<div class="job">
					<div class="hd"><h3>{tr(job?.name === 'db-restore' ? 'Przywracanie bazy' : job?.name === 'db-test' ? 'Próba kopii bazy' : 'Kopia bazy')}</h3>
						{#if jobRunning}<Status s="run" text="trwa" />{:else if job?.state === 'done'}<Status s={job.exit === 0 ? 'ok' : 'bad'} text={job.exit === 0 ? 'udało się' : 'nie udało się'} />{/if}</div>
					{#if job?.name === 'db-test' && job.state === 'done'}<Verdict compact v={job.exit === 0 ? { level: 'ok', title: 'Tę kopię da się odtworzyć', text: 'Niżej widać, ile kont, bibliotek i pozycji jest w kopii, a ile teraz na serwerze.' } : { level: 'bad', title: 'Próba kopii się nie udała', text: 'Zobacz log niżej. Prawdziwa baza nie została ruszona.', next: 'Zrób nową kopię i wypróbuj ją.' }} />
					{:else if job?.state === 'done' && job.exit !== 0 && /MB free in|No space left/.test(job.text)}<p class="small err">{tr("Na dysku maszyny jest za mało miejsca na kopię: potrzeba co najmniej 500 MB. Zwolnij miejsce w zakładce")} <a href="/maszyna/dysk">{tr("Dysk")}</a>.</p>
					{:else if job?.state === 'done' && job.exit !== 0}<p class="small err">{tr("Nie udało się. Zobacz log niżej. Jeśli to było przywracanie, baza została taka jak przed nim.")}</p>{/if}
					<LiveLog which="job" onLine={onJobLine} />
				</div>
			{/if}
		</article>

		<article class="card" id="ustawienia">
			<div class="hd"><h2><Icon name="settings" size={18} />{tr("Ustawienia serwera")}</h2><Help text="Ustawienia z pliku .env serwera. Panel pokazuje tylko te, które nie są tajne (hasła i klucze zostają na maszynie). Większość ustawień serwera jest w panelu administratora na stronie LisekMovie." /></div>
			{#if !E.ready}
				<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Pytam maszynę o ustawienia…")}</p>
			{:else if env.error}
				<p class="err">{tr(env.error)}</p>
			{:else}
				{#if !adv}<p class="small mute">{tr("Tryb prosty pokazuje bezpieczne ustawienia. Pozostałe są w trybie Zaawansowanym.")}</p>{/if}
				<form bind:this={envForm} method="POST" action="?/preview" class="env" use:enhance={() => async ({ update }) => update({ reset: false })}>
					{#each shownFields as f}
						<div class="field">
							<label for="e-{f.key}">{tr(f.label)}{#if env.values[f.key] == null}{tr(' ')}<span class="small mute">{tr("(domyślnie)")}</span>{/if}</label>
							{#if f.bool}
								<select id="e-{f.key}" name={f.key} value={val(f)}><option value="1">{tr("włączone")}</option><option value="0">{tr("wyłączone")}</option></select>
							{:else if f.options && !adv}
								<select id="e-{f.key}" name={f.key} value={val(f)}>{#each f.options as o}<option>{tr(o)}</option>{/each}{#if !f.options.includes(val(f))}<option>{tr(val(f))}</option>{/if}</select>
							{:else}
								<input id="e-{f.key}" name={f.key} value={val(f)} spellcheck="false" autocomplete="off" />
							{/if}
							<p class="small mute">{tr(f.help)}{#if adv}<span class="mono"> {tr(f.key)}</span>{/if}</p>
						</div>
					{/each}
					{#if data.actionsEnabled}<div class="acts"><button disabled={!!noRoot || !!updating}><Icon name="eye" size={16} />{tr("Pokaż, co się zmieni")}</button></div>{/if}
				</form>
				{#if form?.preview}
					{#if !form.preview.length}
						<p class="small mute">{tr("Nic się nie zmieniło.")}</p>
					{:else}
						<div class="diff">
							<p><b>{tr("Zmiany do zapisania:")}</b></p>
							<ul>{#each form.preview as c}<li>{tr(c.label)}: <s class="mono">{tr(c.from ?? '(domyślnie)')}</s> → <b class="mono">{tr(c.to || '(puste)')}</b></li>{/each}</ul>
							<Confirm action="?/save" primary icon="check" label="Zapisz i uruchom serwer ponownie" fields={{ ...previewFields, restart: '1' }} blocked={noRoot ?? busyWhy}
								interrupts="Serwer uruchomi się ponownie: kilkusekundowa przerwa w oglądaniu."
								text="Przed zapisem panel zachowa kopię obecnych ustawień, więc „Cofnij ostatnią zmianę” przywróci je jednym kliknięciem. Nowe ustawienia zadziałają po ponownym uruchomieniu serwera." />
						</div>
					{/if}
				{/if}
				{#if data.actionsEnabled && env.undo > 0}
					<div class="acts">
						<Confirm action="?/undo" icon="undo" label="Cofnij ostatnią zmianę" blocked={noRoot ?? busyWhy} interrupts="Serwer uruchomi się ponownie: kilkusekundowa przerwa w oglądaniu."
							text="Ustawienia serwera wrócą do stanu sprzed ostatniej zmiany zrobionej w panelu, a serwer uruchomi się ponownie." />
						<span class="small mute">{tr("Zapisanych wersji do cofnięcia:")} {tr(env.undo)}</span>
					</div>
				{/if}
			{/if}
		</article>
	</section>
{/if}

<style>
	.loading { display: flex; gap: 8px; align-items: center; margin: 10px 0; }
	.card { margin-top: 14px; }
	.hd { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
	.hd h2, .hd h3 { margin: 0; display: inline-flex; gap: 8px; align-items: center; }
	.hd h2 { font-size: var(--t-lg); }
	.hd h3 { font-size: var(--t-md, 1rem); }
	article p { margin: 8px 0; }
	.notice, .warnline { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
	.warnline { color: var(--warn-ink); }
	.acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-start; margin-top: 12px; }
	.btn { display: inline-flex; gap: 8px; align-items: center; min-height: 40px; padding: 0 14px; border-radius: var(--radius-sm); text-decoration: none; color: var(--ink); border: 1px solid var(--line); }
	.tbl { margin-top: 12px; overflow-x: auto; }
	table { width: 100%; border-collapse: collapse; }
	th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line); vertical-align: middle; }
	th { font-size: var(--t-xs); color: var(--ink-3); font-weight: 600; }
	.num { text-align: right; font-variant-numeric: tabular-nums; }
	.r { text-align: right; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
	.job { margin-top: 16px; }
	.env { display: grid; gap: 14px; margin-top: 12px; }
	.field { display: grid; gap: 4px; max-width: 560px; }
	.field p { margin: 0; }
	.field label { font-weight: 600; }
	.diff { margin-top: 14px; padding: 12px 14px; border: 1px solid var(--gold); border-radius: var(--radius); background: var(--gold-soft); }
	.diff ul { margin: 6px 0 12px; padding-left: 20px; }
	.log { max-height: 240px; overflow: auto; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 10px; font: 12px/1.6 var(--mono); white-space: pre-wrap; }
</style>
