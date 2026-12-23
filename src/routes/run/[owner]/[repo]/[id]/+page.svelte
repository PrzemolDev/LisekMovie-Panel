<script>
	import { page } from '$app/state';
	import { useTr } from '#lib/i18n.js';
	import Help from '#lib/components/Help.svelte';
	import Status from '#lib/components/Status.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import CopyText from '#lib/components/CopyText.svelte';
	import { invalidateAll } from '$app/navigation';
	import { ago, bytes, dur, when } from '#lib/format.js';
	import { WORKFLOW_HELP } from '#lib/glossary.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const run = $derived(data.run);
	const adv = $derived(data.mode === 'advanced');
	const EVENT = /** @type {Record<string,string>} */ ({ push: 'nowa zmiana w kodzie', pull_request: 'pull request', workflow_dispatch: 'uruchomione ręcznie', schedule: 'harmonogram', release: 'wydanie' });
	const byPlatform = $derived.by(() => {
		/** @type {Record<string, any[]>} */
		const g = {};
		const RANK = /** @type {Record<string,number>} */ ({ bad: 0, run: 1, queued: 2, cancelled: 3, ok: 4, skipped: 5 });
		const list = data.jobs.filter((/** @type {any} */ j) => adv || j.state !== 'skipped').sort((/** @type {any} */ a, /** @type {any} */ b) => (RANK[a.state] ?? 9) - (RANK[b.state] ?? 9));
		for (const j of list) (g[j.platform] ??= []).push(j);
		return Object.entries(g);
	});
	const skipped = $derived(data.jobs.filter((/** @type {any} */ j) => j.state === 'skipped').length);
	// Ready-made request for Claude: what broke, where, and the error lines GitHub attached.
	const forClaude = $derived.by(() => {
		const bad = data.jobs.filter((/** @type {any} */ j) => j.state === 'bad');
		const lines = [
			`CI failed in ${data.repo.full_name}: workflow "${run.name}" on ${run.branch}, commit ${run.sha} ("${run.title}").`,
			`Run: ${run.url}`,
			'',
			'Failed jobs:'
		];
		for (const j of bad) {
			lines.push(`- ${j.name}${j.failedStep ? ` (step "${j.failedStep}")` : ''}: ${j.url}`);
			for (const a of j.annotations ?? []) lines.push(`    ${a.path && a.path !== '.github' ? `${a.path}${a.line ? ':' + a.line : ''}: ` : ''}${(a.title ? a.title + ': ' : '') + a.message.split('\n').slice(0, 6).join('\n    ')}`);
		}
		lines.push('', 'Please find the cause and fix it, then push to main and check that CI is green.');
		return lines.join('\n');
	});
	const LEVEL = /** @type {Record<string,string>} */ ({ failure: 'błąd', warning: 'ostrzeżenie', notice: 'uwaga' });
	const tr = useTr();
</script>

<svelte:head><title>{tr(run.name)} · {tr(data.repo.label)} {tr("· LisekMovie Panel")}</title></svelte:head>

<p class="small"><a href="/ci?repo={encodeURIComponent(data.repo.full_name)}">{tr("← Testy (CI)")}</a> · <a href="/app/{data.repo.full_name}">{tr(data.repo.label)}</a></p>

<section class="section">
	<header>
		<h1>{tr(run.name)}<Help text={WORKFLOW_HELP(run.name)} /></h1>
		<Status s={run.state} text={data.cause?.cause === 'github' ? 'brak maszyny GitHuba' : undefined} />
	</header>
	<p class="lede">
		{tr(data.repo.label)} · {tr(run.branch)}{#if adv} · <code>{tr(run.sha)}</code>{/if} · „{tr(run.title)}”<br />
		<span class="mute small">{tr(EVENT[run.event] ?? run.event)}{tr(run.actor ? ` · ${run.actor}` : '')} {tr("· start")} {tr(ago(run.created))} ({tr(when(run.created))}{tr(") · trwało")} {tr(dur(run.started, run.state === 'run' || run.state === 'queued' ? null : run.updated))}{#if run.attempt > 1} {tr("· próba")} {tr(run.attempt)}{/if}</span>
	</p>
	<Verdict v={data.verdict} />
	{#if form?.actOk}<p class="ok" role="status">{tr(form.actOk)}</p>{/if}
	{#if form?.actError}<p class="err" role="alert">{tr(form.actError)}</p>{/if}
	{#if data.actions.length}
		<div class="acts">
			{#each data.actions as a (a.key)}
				<Confirm action="?/act" label={a.label} text={a.confirm} fields={{ action: a.key }} danger={a.key === 'cancel'} onDone={() => setTimeout(invalidateAll, 4000)} />
			{/each}
		</div>
	{:else if !data.actionsEnabled}
		<p class="small mute">{tr(page.data.locked ? 'Wszystkie akcje są zablokowane. Odblokuje je administrator w Ustawieniach.' : 'Ponawianie i anulowanie z panelu jest wyłączone.')} <Help text="Domyślnie panel tylko czyta. Żeby włączyć akcje, dopisz w pliku .env PANEL_ACTIONS=1 i daj tokenowi uprawnienie Actions: Read and write. Każda akcja wymaga potwierdzenia i trafia do dziennika." /></p>
	{/if}
	{#if run.state === 'bad'}
		<CopyText text={forClaude} label="Skopiuj dla Claude'a" help="Gotowy opis błędu: wklej go Claude'owi albo programiście." />
	{/if}
	<p class="small"><a href={run.url} target="_blank" rel="noopener">{tr("Otwórz na GitHubie")}</a> {tr("(pełne logi)")}</p>
</section>

<section class="section">
	<header><h2>{tr("Zadania")}</h2><Help text="Jedno uruchomienie składa się z kilku zadań (jobów), zwykle po jednym na system: Windows, Linux, macOS. Każde działa na osobnej maszynie GitHuba." /></header>
	{#each byPlatform as [platform, jobs]}
		<h3 class="plat">{tr(platform)} <span class="mute small">{tr(jobs.length)} {tr(jobs.length === 1 ? 'zadanie' : 'zadania')}</span></h3>
		{#each jobs as j (j.id)}
			<details class="card job lvl-{j.state}" open={j.state === 'bad'}>
				<summary>
					<Status s={j.state} />
					<b>{tr(j.name)}</b>
					<span class="mute small">
						{#if j.neverStarted}{tr("nie wystartowało, brak maszyny")}{:else}{tr(dur(j.started, j.completed))}{/if}
						{#if j.queuedMinutes != null && j.queuedMinutes >= 1} {tr("· czekało na maszynę")} {tr(Math.round(j.queuedMinutes))} {tr("min")}{/if}
					</span>
				</summary>
				{#if j.explain}
					<div class="why">
						<p><b>{tr("Co się nie udało:")}</b> {tr("krok „")}{tr(j.failedStep ?? '?')}”.</p>
						<p>{tr(j.explain.text)}</p>
					</div>
				{/if}
				{#if j.annotations?.length}
					<div class="notes">
						<p class="small mute">{tr("Komunikaty od GitHuba")} <Help text="To linie, które narzędzia (kompilator, testy) zgłosiły jako błąd albo ostrzeżenie. Programista od razu zobaczy, w którym pliku jest problem." /></p>
						{#each j.annotations as a}
							<div class="note lvl-{a.level === 'failure' ? 'bad' : 'warn'}">
								<span class="small"><b>{tr(LEVEL[a.level] ?? a.level)}</b>{#if a.path && a.path !== '.github'} · <code>{tr(a.path)}{tr(a.line ? `:${a.line}` : '')}</code>{/if}</span>
								<pre>{tr(a.title ? a.title + '\n' : '')}{tr(a.message)}</pre>
							</div>
						{/each}
					</div>
				{/if}
				<ol class="steps">
					{#each j.steps as s (s.n)}
						{#if adv || s.state !== 'skipped'}
							<li class="lvl-{s.state}"><Status s={s.state} /> <span>{tr(s.name)}</span> <span class="mute small">{tr(s.started && s.completed ? dur(s.started, s.completed) : '')}</span></li>
						{/if}
					{/each}
				</ol>
				<p class="small"><a href={j.url} target="_blank" rel="noopener">{tr("Log tego zadania na GitHubie")}</a>{#if adv && j.runner} {tr("· maszyna:")} {tr(j.runner)}{/if}</p>
			</details>
		{/each}
	{:else}
		<p class="mute">{tr("GitHub nie podał jeszcze żadnych zadań.")}</p>
	{/each}
	{#if !adv && skipped}<p class="small mute">{tr("Pominiętych zadań:")} {tr(skipped)} {tr("(np. budowanie wydania, które rusza tylko przy nowej wersji). Widać je w trybie Zaawansowanym.")}</p>{/if}
</section>

<section class="section">
	<header><h2>{tr("Pliki zbudowane w tym uruchomieniu")}</h2><Help text="Artefakty to pliki, które CI zbudowało przy okazji (np. instalator do sprawdzenia). Pobiera się je z GitHuba po zalogowaniu. Po kilku dniach GitHub je kasuje. To nie są oficjalne wydania: te są w zakładce Wersje i wydania." /></header>
	{#if data.artifacts.length}
		<div class="scroll">
			<table class="stack">
				<thead><tr><th>{tr("Plik")}</th><th>{tr("Rozmiar")}</th><th>{tr("Dostępny do")}</th></tr></thead>
				<tbody>
					{#each data.artifacts as a (a.id)}
						<tr class:mute={a.expired}>
							<td>{#if a.expired}{tr(a.name)}{:else}<a href="{run.url}#artifacts" target="_blank" rel="noopener">{tr(a.name)}</a>{/if}</td>
							<td>{tr(bytes(a.size))}</td>
							<td>{tr(a.expired ? 'już usunięty przez GitHuba' : when(a.expires))}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="mute">{tr("To uruchomienie nie zostawiło plików.")}</p>
	{/if}
</section>

<style>
	.acts { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-start; margin: 12px 0; }
	h1 { display: flex; align-items: center; gap: 8px; }
	.plat { margin: 18px 0 8px; font-size: 16px; }
	.job { margin-bottom: 10px; border-left: 3px solid var(--c); }
	.job summary { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; cursor: pointer; }
	.why { margin-top: 10px; padding: 10px 12px; border-radius: var(--radius-sm); background: color-mix(in srgb, var(--bad) 8%, transparent); }
	.why p { margin: 2px 0; }
	.notes { margin-top: 10px; display: grid; gap: 8px; }
	.note { border-left: 3px solid var(--c); padding: 4px 10px; }
	.note pre { margin: 4px 0 0; white-space: pre-wrap; word-break: break-word; font-size: 13px; max-height: 220px; overflow: auto; }
	.steps { list-style: none; padding: 0; margin: 10px 0; display: grid; gap: 4px; font-size: 14px; }
	.steps li { display: flex; gap: 8px; align-items: center; }
</style>
