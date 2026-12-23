<!-- Settings, Kopie: copies of the panel itself, bringing one back, and moving the panel to another computer. -->
<script>
	import { enhance } from '$app/forms';
	import { useTr, dateLocale } from '#lib/i18n.js';
	import { bytes } from '#lib/format.js';
	import { toast } from '#lib/toast.svelte.js';
	import Confirm from './Confirm.svelte';
	import Help from './Help.svelte';
	import Icon from './Icon.svelte';
	import SecondCheck from './SecondCheck.svelte';

	/**
	 * `at`: the sub-tab a form comes back to. `onrestart`: wait until the panel answers again.
	 * @type {{ backups: { list: { name: string, kind: string, text: string, at: number, size: number }[], error: string|null } | null, form: any, at: string, hasPassword: boolean, onrestart: () => void }}
	 */
	let { backups, form, at, hasPassword, onrestart } = $props();
	const FEW = 5;
	const MAX = 39 * 1024 * 1024; // BODY_SIZE_LIMIT in scripts/panel.mjs is 40 MB
	let all = $state(false);
	let restarting = $state(false);
	const tr = useTr();

	/** "Dziś, 9:00" @param {number} t */
	function day(t) {
		const d = new Date(t), now = new Date();
		const time = d.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' });
		const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
		const name = d.toDateString() === now.toDateString() ? tr('Dziś') : d.toDateString() === yesterday.toDateString() ? tr('Wczoraj') : d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
		return `${name}, ${time}`;
	}
	/** @param {any} r */
	function done(r) {
		if (r?.type !== 'success' || r.data?.restoring !== 'restarting') return;
		restarting = true;
		onrestart();
	}

	// ---- the file for another computer ----
	let saving = $state(false), saveOpen = $state(false), saveError = $state(''), saveCode = $state(''), saveReady = $state(false), saveAsking = $state(false);
	/** @param {SubmitEvent} e */
	async function save(e) {
		e.preventDefault();
		const f = /** @type {HTMLFormElement} */ (e.currentTarget);
		saving = true;
		saveError = '';
		try {
			const r = await fetch('/ustawienia/plik', { method: 'POST', body: new FormData(f) });
			if (r.headers.get('content-type') !== 'application/octet-stream') {
				saveError = (await r.json().catch(() => null))?.error ?? 'Panel nie przygotował pliku. Odśwież stronę i spróbuj jeszcze raz.';
				return;
			}
			const a = document.createElement('a');
			a.href = URL.createObjectURL(await r.blob());
			a.download = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'lisekmovie-panel.lmpanel';
			a.click();
			setTimeout(() => URL.revokeObjectURL(a.href), 60000);
			f.reset();
			saveOpen = false;
			toast('ok', 'Plik zapisany w folderze pobranych. Zapamiętaj hasło do niego.');
		} catch {
			saveError = 'Panel nie dostał odpowiedzi. Sprawdź połączenie i spróbuj ponownie.';
		} finally {
			saving = false;
			saveCode = '';
		}
	}

	let loading = $state(false), picked = $state(/** @type {File|null} */ (null)), loadCode = $state(''), loadReady = $state(false), loadAsking = $state(false);
	const tooBig = $derived((picked?.size ?? 0) > MAX);
</script>

<section class="section" id="kopie">
	<header><h2>{tr('Kopie panelu')}</h2><Help text="Konta, ustawienia i historia panelu. Bez filmów i bez danych serwera LisekMovie: kopię bazy serwera robisz w Maszyna → Serwer." /></header>
	{#if !backups}
		<div class="card"><p class="mute">{tr('Kopiami panelu zajmuje się administrator.')}</p></div>
	{:else}
		{#if restarting}<p class="ok" role="status">{tr('Panel uruchamia się ponownie na wczytanych danych. Za chwilę zobaczysz stronę logowania.')}</p>{/if}
		{#if form?.backupError}<p class="err" role="alert">{tr(form.backupError)}</p>{/if}
		{#if form?.restoring === 'manual'}<p class="ok" role="status">{tr(form.backupOk)}</p>{/if}
		{#if form?.byHand?.length}<p class="err" role="alert">{tr('Tych ustawień panel nie mógł zapisać sam, dopisz je w pliku .env:')} <code>{form.byHand.join(', ')}</code></p>{/if}
		{#if backups.error}<p class="err" role="alert">{tr('Dzienna kopia się nie udała:')} {tr(backups.error)}</p>{/if}
		<div class="card">
			<header class="top"><h3>{tr('Kopie')}</h3>{#if backups.list[0]}<span class="small mute">{tr('ostatnia:')} {day(backups.list[0].at).replace(/^(Dziś|Wczoraj|Today|Yesterday)/, (w) => w.toLowerCase())}</span>{/if}</header>
			<ul>
				{#each all ? backups.list : backups.list.slice(0, FEW) as c (c.name)}
					<li>
						<Icon name="database" size={20} />
						<span class="b"><b>{day(c.at)}</b><span class="small mute">{tr(c.text)} · {bytes(c.size)}</span></span>
						<Confirm action="?/backupRestore{at}" label="Przywróć" icon="restart" totp fields={{ name: c.name }} disabled={restarting} onDone={done}
							text="Konta, hasła, ustawienia i historia panelu wrócą do stanu z tej kopii, a osoby usunięte po jej zrobieniu odzyskają dostęp. Obecny stan zapisze się wcześniej jako nowa kopia. Panel uruchomi się ponownie i wszyscy zalogują się jeszcze raz. Serwer LisekMovie działa dalej." />
					</li>
				{:else}
					<li><p class="mute small">{tr('Nie ma jeszcze żadnej kopii. Pierwsza zrobi się sama w ciągu godziny.')}</p></li>
				{/each}
			</ul>
			{#if backups.list.length > FEW}<button type="button" class="ghost" aria-expanded={all} onclick={() => (all = !all)}><Icon name={all ? 'up' : 'chevronDown'} size={16} />{tr(all ? 'Pokaż mniej' : `Pokaż wszystkie (${backups.list.length})`)}</button>{/if}
			<p class="small mute">{tr('Panel robi kopię sam, raz dziennie, gdy działa. Trzyma 14 ostatnich, w folderze data/backups na tym komputerze.')}</p>
			<form method="POST" action="?/backupNow{at}" use:enhance><button class="primary" disabled={restarting}>{tr('Zrób kopię teraz')}</button></form>
			{#if form?.backupOk && !form.restoring}<p class="ok small" role="status">{tr(form.backupOk)}</p>{/if}
		</div>

		<div class="pair">
			<div class="card">
				<h3>{tr('Przenieś na inny komputer')}</h3>
				<p class="mute">{tr('Panel zapisze jeden plik zabezpieczony hasłem, które podasz. Są w nim konta, ustawienia, tokeny i klucze do maszyny.')}</p>
				{#if !saveOpen}
					<button type="button" onclick={() => (saveOpen = true)}><Icon name="download" size={16} />{tr('Zapisz plik do przeniesienia')}</button>
				{:else}
					<form onsubmit={save}>
						{#if !hasPassword}<p class="warnline small"><Icon name="warn" size={16} /><span>{tr('Logujesz się tylko kluczem dostępu. Klucz zapisany w Windows Hello zostaje na tym komputerze, więc najpierw dodaj drugi, np. na telefonie (Ustawienia → Konto).')}</span></p>{/if}
						<label for="fp1">{tr('Hasło do pliku (min. 12 znaków)')}</label><input id="fp1" name="password" type="password" autocomplete="new-password" required minlength="12" />
						<label for="fp2">{tr('Powtórz hasło')}</label><input id="fp2" name="password2" type="password" autocomplete="new-password" required minlength="12" />
						<p class="small mute">{tr('Bez tego hasła nikt nie otworzy pliku, panel też nie.')}</p>
						<SecondCheck bind:code={saveCode} bind:ready={saveReady} bind:busy={saveAsking} disabled={saving} />
						{#if saveError}<p class="err small" role="alert">{tr(saveError)}</p>{/if}
						<div class="row"><button class="primary" disabled={saving || saveAsking || !saveReady}>{#if saving}<Icon name="spinner" size={16} class="spin" />{/if}{tr('Zapisz plik')}</button><button type="button" onclick={() => (saveOpen = false)} disabled={saving}>{tr('Anuluj')}</button></div>
					</form>
				{/if}
			</div>
			<div class="card">
				<h3>{tr('Wczytaj z innego komputera')}</h3>
				<p class="mute">{tr('Wybierz plik i podaj hasło. Konta, ustawienia i historia tego panelu zostaną zastąpione. Obecny stan zapisze się wcześniej jako kopia, więc da się wrócić.')}</p>
				<form method="POST" action="?/importFile{at}" enctype="multipart/form-data" use:enhance={() => { loading = true; return async ({ result, update }) => { loading = false; loadCode = ''; await update({ reset: result.type === 'success' }); if (result.type === 'success') picked = null; done(result); }; }}>
					<label class="btn pick"><Icon name="upload" size={16} />{picked ? picked.name : tr('Wybierz plik')}<input type="file" name="file" accept=".lmpanel" required aria-label={tr('Plik z innego komputera')} onchange={(e) => (picked = e.currentTarget.files?.[0] ?? null)} /></label>
					{#if picked && tooBig}
						<p class="err small" role="alert">{tr('Ten plik jest za duży, to nie jest plik zapisany przez panel.')}</p>
					{:else if picked}
						<label for="fp">{tr('Hasło do pliku')}</label><input id="fp" name="filePassword" type="password" autocomplete="off" required />
						<SecondCheck bind:code={loadCode} bind:ready={loadReady} bind:busy={loadAsking} disabled={loading} />
						<button class="danger" disabled={loading || loadAsking || !loadReady || restarting}>{#if loading}<Icon name="spinner" size={16} class="spin" />{/if}{tr('Zastąp dane tego panelu')}</button>
					{/if}
				</form>
			</div>
		</div>
	{/if}
</section>

<style>
	.top { display: flex; align-items: baseline; gap: 12px; margin: 0 0 6px; }
	.top h3 { flex: 1; }
	h3 { font-size: var(--t-md); font-weight: 600; margin: 0 0 6px; }
	ul { list-style: none; margin: 0 0 12px; padding: 0; }
	li { display: flex; align-items: center; gap: 14px; padding: 12px 0; border-top: 1px solid var(--line); }
	li > :global(svg) { flex: none; color: var(--gold-ink); }
	.b { flex: 1; min-width: 0; display: grid; }
	.b b { font-weight: 600; }
	.pair { display: grid; gap: 14px; grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 14px; }
	.pair form { display: grid; gap: 8px; justify-items: start; }
	.pair input:not([type='file']) { width: 100%; max-width: 340px; }
	.pick { position: relative; max-width: 100%; overflow: hidden; cursor: pointer; }
	.pick input { position: absolute; inset: 0; opacity: 0; cursor: pointer; font-size: 0; }
	.pick:focus-within { outline: 2px solid var(--gold); outline-offset: 2px; }
	.row { display: flex; gap: 8px; flex-wrap: wrap; }
	.ok { color: var(--ok-ink); }
	.warnline { display: flex; gap: 8px; padding: 10px 12px; border-radius: var(--radius-sm); background: var(--warn-soft); color: var(--ink); margin: 0; }
	@media (max-width: 900px) { .pair { grid-template-columns: minmax(0, 1fr); } }
	@media (max-width: 500px) { li { flex-wrap: wrap; } .b { flex-basis: calc(100% - 40px); } }
</style>
