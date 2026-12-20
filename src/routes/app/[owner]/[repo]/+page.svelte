<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from '#lib/components/Icon.svelte';
	import Help from '#lib/components/Help.svelte';
	import Status from '#lib/components/Status.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Release from '#lib/components/Release.svelte';
	import { enhance } from '$app/forms';
	import { ago, when, state as runState, STATE_TEXT } from '#lib/format.js';
	import { WORKFLOW_HELP } from '#lib/glossary.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	/** @type {string|null} */
	let openWf = $state(null);
	let sending = $state(false);
	const r = $derived(data.r);
	const adv = $derived(data.mode === 'advanced');
	const v = $derived(r.versions ?? {});
	const tr = useTr();
</script>

<svelte:head><title>{tr(r.label)} {tr("· LisekMovie Panel")}</title></svelte:head>

<section class="head">
	<span class="ico"><Icon name={r.icon} size={42} /></span>
	<div>
		<h1>{tr(r.label)}</h1>
		<p class="mute">{tr(r.what)}</p>
		<p class="small"><a href={r.info?.url ?? `https://github.com/${r.full_name}`} target="_blank" rel="noopener">{tr(r.full_name)}</a>{#if r.info} {tr("· ostatnia zmiana")} {tr(ago(r.info.pushed))}{#if r.info.license} {tr("· licencja")} {tr(r.info.license)}{/if}{/if}</p>
	</div>
</section>

{#if r.error}
	<Verdict v={{ level: 'warn', title: 'Panel nie widzi tego repozytorium', text: r.error, next: 'Sprawdź w Ustawieniach, czy nazwa jest dobra i czy token ma do niego dostęp.' }} />
{:else}
	<section class="section">
		<header><h2>{tr("Testy (CI)")}</h2><Help text="CI to automatyczne testy i budowanie programu po każdej zmianie kodu. Zielone znaczy, że wszystko przeszło." /></header>
		<Verdict v={r.ci} />
		<div class="wfs">
			{#each r.workflows as w}
				<div class="card wf">
					<div class="row"><b>{tr(w.name)}</b><Help text={WORKFLOW_HELP(w.name)} /><Status s={runState(w.latest)} /><span class="mute small">{tr(ago(w.latest.created))}</span>{#if !w.counted}<span class="mute small">{tr("(uruchamiany ręcznie lub dawno, nie wpływa na ocenę)")}</span>{/if}</div>
					<div class="strip">
						{#each [...w.history].reverse() as x}
							<a class="lvl-{runState(x)}" href="/run/{r.full_name}/{x.id}" title={tr(`${when(x.created)} · ${STATE_TEXT[runState(x)]} · ${x.sha} ${x.title}`)}><span class="sr">{tr(STATE_TEXT[runState(x)])}</span></a>
						{/each}
					</div>
					{#if w.detail?.cancel}<p class="small inote"><Icon name="info" size={14} />{tr(w.detail.cancel.text)}</p>{/if}
					{#if adv && w.detail?.jobs}
						<ul class="jobs small">
							{#each w.detail.jobs as j}<li><Status s={runState(j)} /> <a href={j.url} target="_blank" rel="noopener">{tr(j.name)}</a>{#if j.failedSteps.length} {tr("· krok:")} <code>{tr(j.failedSteps[0])}</code>{/if}</li>{/each}
						</ul>
					{/if}
					<a class="small" href="/ci?repo={encodeURIComponent(r.full_name)}">{tr("Wszystkie uruchomienia")}</a>
				</div>
			{/each}
		</div>
	</section>

	{#if data.manual.length}
		<section class="section">
			<header><h2>{tr("Uruchom ręcznie")}</h2><Help text="Niektóre workflow można uruchomić przyciskiem, bez zmiany w kodzie, np. synchronizację notatek do wydania. Panel pokazuje tylko te, które to pozwalają. Każde uruchomienie trafia do dziennika." /></header>
			{#if form?.dispatchOk}<p class="ok" role="status">{tr(form.dispatchOk)}</p>{/if}
			{#if form?.dispatchError}<p class="err" role="alert">{tr(form.dispatchError)}</p>{/if}
			<div class="wfs">
				{#each data.manual as w (w.id)}
					<div class="card">
						<div class="row"><b>{tr(w.name)}</b><Help text={WORKFLOW_HELP(w.name)} />{#if adv}<code class="small">{tr(w.path)}</code>{/if}</div>
						{#if openWf !== String(w.id)}
							<button type="button" onclick={() => (openWf = String(w.id))}>{tr("Uruchom…")}</button>
						{:else}
							<form method="POST" action="?/dispatch" class="disp" use:enhance={() => { sending = true; return async ({ update }) => { await update({ reset: false }); sending = false; openWf = null; }; }}>
								<input type="hidden" name="workflow" value={w.id} />
								<p class="small">{tr("Uruchomi się na gałęzi")} <b>{tr(r.info?.branch ?? 'main')}</b>.</p>
								{#each w.inputs as i (i.name)}
									<label for="in-{w.id}-{i.name}">{tr(i.description || i.name)}{#if i.required} <span class="err">*</span>{/if}</label>
									{#if i.type === 'choice'}
										<select id="in-{w.id}-{i.name}" name="in_{i.name}">{#each i.options as o}<option value={o} selected={o === i.default}>{tr(o)}</option>{/each}</select>
									{:else if i.type === 'boolean'}
										<label class="chk"><input id="in-{w.id}-{i.name}" type="checkbox" name="in_{i.name}" value="true" checked={i.default === 'true'} /> {tr("tak")}</label>
									{:else}
										<input id="in-{w.id}-{i.name}" name="in_{i.name}" value={i.default} required={i.required} inputmode={i.type === 'number' ? 'decimal' : undefined} />
									{/if}
								{/each}
								<p class="small mute">{tr("Na pewno? GitHub od razu zacznie ten workflow. Wpis trafi do dziennika zdarzeń.")}</p>
								<div class="row">
									<button class="primary" disabled={sending}>{tr(sending ? 'Wysyłam…' : 'Tak, uruchom')}</button>
									<button type="button" onclick={() => (openWf = null)} disabled={sending}>{tr("Nie")}</button>
								</div>
							</form>
						{/if}
					</div>
				{/each}
			</div>
		</section>
	{/if}

	<section class="section">
		<header><h2>{tr("Wersje")}</h2><Help text="Numer wersji zapisany jest w kilku miejscach: w kodzie, w opisie (README), w tagu (etykiecie na GitHubie) i w wydaniu. Powinny się zgadzać; jeśli nie, panel to wyjaśni." /></header>
		<div class="vers">
			<div class="card"><span class="small mute">{tr("W kodzie")} <Help text="Numer wpisany w pliku programu ({v.codePath ?? 'nie znaleziono pliku'}). To wersja, którą będzie miało następne wydanie." /></span><b>{tr(v.code ?? '—')}</b>{#if v.build}<span class="small mute">{tr("build")} {tr(v.build)}</span>{/if}</div>
			<div class="card"><span class="small mute">{tr("W README")} <Help text="Wersja podana wprost w opisie repo na GitHubie. Wiele repo jej nie podaje i to jest w porządku." /></span><b>{tr(v.readme ?? '—')}</b></div>
			<div class="card"><span class="small mute">{tr("Najnowszy tag")} <Help text="Tag to etykieta z numerem wersji przypięta do konkretnej zmiany. Wysłanie tagu zwykle uruchamia budowanie wydania." /></span><b>{tr(v.tag ?? '—')}</b></div>
			<div class="card"><span class="small mute">{tr("Najnowsze wydanie")} <Help text="Wydanie (release) to strona z plikami do pobrania dla ludzi." /></span><b>{tr(v.release ?? '—')}</b></div>
		</div>
		{#each r.versionIssues as i}<div class="gap"><Verdict v={{ level: i.level, title: i.level === 'warn' ? 'Numery się nie zgadzają' : 'Dobrze wiedzieć', text: i.text }} compact /></div>{/each}
		{#if r.ahead > 0 || v.code}
			<div class="card next">
				<p><b>{tr("Następna wersja: v")}{tr(r.next.version)}</b> <Help text="Numer wersji ma 3 części: GŁÓWNA.ŚREDNIA.POPRAWKA, np. 0.4.4. Poprawki podnoszą ostatnią cyfrę, nowe funkcje środkową, a duże zmiany psujące zgodność pierwszą (przed wersją 1.0 środkową)." /></p>
				<p class="small mute">{tr(r.next.why)}</p>
				{#if r.readiness}<p class="small">{tr("Gotowe do wydania?")} <b>{tr(r.readiness.title)}</b> · <a href="/wydania?repo={encodeURIComponent(r.full_name)}">{tr("sprawdź listę")}</a></p>{/if}
			</div>
		{/if}
	</section>

	<section class="section">
		<header><h2>{tr("Co nowego od ostatniego wydania (")}{tr(r.ahead)})</h2><Help text="Zmiany w kodzie, które jeszcze nie trafiły do ludzi. Pojawią się w następnej wersji." /></header>
		{#if !r.unreleased.length}
			<p class="mute">{tr("Nic. Wszystko, co jest w kodzie, zostało już wydane.")}</p>
		{:else}
			<ul class="list">
				{#each r.unreleased as c}
					<li><span class="who" title={tr(c.byClaude ? 'Zmianę zrobił Claude' : 'Zmianę zrobił człowiek')}><Icon name={c.byClaude ? 'bot' : 'user'} size={16} /></span><a href={c.url} target="_blank" rel="noopener">{tr(c.message)}</a><span class="mute small">{tr(adv ? c.sha + ' · ' : '')}{tr(c.byClaude ? 'Claude' : c.author)} · {tr(ago(c.date))}</span></li>
				{/each}
			</ul>
			{#if r.compareUrl}<a class="small" href={r.compareUrl} target="_blank" rel="noopener">{tr("Pełne porównanie na GitHubie")}</a>{/if}
		{/if}
	</section>

	{#if r.release}
		<section class="section">
			<header><h2>{tr("Najnowsze wydanie")}</h2></header>
			<Release rel={r.release} {adv} />
			<p class="small"><a href="/wydania?repo={encodeURIComponent(r.full_name)}">{tr("Wszystkie wydania i porównanie wersji")}</a></p>
		</section>
	{/if}

	<section class="section two">
		<div>
			<header><h2>{tr("Otwarte pull requesty (")}{tr(r.pulls.length)})</h2><Help text="Pull request (PR) to propozycja zmian, która czeka na sprawdzenie przed dodaniem do kodu. Zero to normalny stan, bo zmiany zwykle idą prosto do kodu." /></header>
			{#if !r.pulls.length}<p class="mute">{tr("Brak. Nic nie czeka na sprawdzenie.")}</p>{/if}
			<ul class="list">{#each r.pulls as p}<li><a href={p.url} target="_blank" rel="noopener">#{tr(p.number)} {tr(p.title)}</a><span class="mute small">{tr(p.draft ? 'szkic · ' : '')}{tr(p.author)} {tr("· otwarty")} {tr(ago(p.created))}{tr(p.labels.length ? ' · ' + p.labels.join(', ') : '')}</span></li>{/each}</ul>
		</div>
		<div>
			<header><h2>{tr("Zgłoszenia (")}{tr(r.issues.length)})</h2><Help text="Issue (zgłoszenie) to zapisany problem albo pomysł. Nie blokuje programu, to lista rzeczy do zrobienia." /></header>
			{#if !r.issues.length}<p class="mute">{tr("Brak otwartych zgłoszeń.")}</p>{/if}
			<ul class="list">{#each r.issues as i}<li><a href={i.url} target="_blank" rel="noopener">#{tr(i.number)} {tr(i.title)}</a><span class="mute small">{tr(i.author)} · {tr(ago(i.created))}{tr(i.labels.length ? ' · ' + i.labels.join(', ') : '')}</span></li>{/each}</ul>
		</div>
	</section>

	{#if adv && r.errors?.length}
		<section class="section"><h2>{tr("Problemy z pobraniem danych")}</h2><ul class="small err">{#each r.errors as e}<li>{tr(e)}</li>{/each}</ul></section>
	{/if}
{/if}

<style>
	.inote { display: flex; gap: 6px; align-items: center; }
	.disp { display: grid; gap: 6px; margin-top: 8px; }
	.head { display: flex; gap: 16px; align-items: flex-start; margin-top: 26px; }
	.ico { color: var(--gold); padding-top: 6px; }
	.wfs { display: grid; gap: 12px; margin-top: 12px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr)); }
	.wf { display: flex; flex-direction: column; gap: 8px; }
	.strip { display: flex; gap: 3px; flex-wrap: wrap; }
	.strip a { width: 12px; height: 22px; border-radius: 3px; background: var(--c); display: block; }
	.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
	.jobs { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 4px; }
	.vers { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
	.vers .card { display: flex; flex-direction: column; padding: 12px 14px; }
	.vers b { font-size: 24px; }
	.gap { margin-top: 10px; }
	.next { margin-top: 12px; border-color: var(--gold); }
	.list { list-style: none; padding: 0; margin: 0; }
	.list li { display: flex; gap: 10px; align-items: baseline; padding: 7px 0; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
	.list a { color: var(--ink); text-decoration: none; flex: 1 1 260px; }
	.list a:hover { color: var(--gold-ink); }
	.two { display: grid; gap: 24px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); }
	.two header { display: flex; align-items: baseline; gap: 6px; margin-bottom: 8px; }
</style>
