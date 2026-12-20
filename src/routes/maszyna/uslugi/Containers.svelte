<!-- Docker containers on the machine (only when Docker is installed): state, resource use, logs, restart,
     a new image for compose containers, and removing unused images after showing what goes. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import Help from '#lib/components/Help.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import Status from '#lib/components/Status.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import LiveLog from '#lib/components/LiveLog.svelte';

	/** @type {{ d: any, job: any, form: any, adv: boolean, actionsEnabled: boolean, root: boolean }} */
	let { d, job, form, adv, actionsEnabled, root } = $props();
	const noRoot = $derived(root ? null : 'Wymaga pomocnika administratora: npm run host-setup -- --root');
	const jobRunning = $derived(job?.state === 'running');
	const busy = $derived(jobRunning ? 'Trwa inne zadanie na maszynie. Poczekaj, aż się skończy.' : null);
	// The last container job's log stays visible while it runs and for an hour after.
	const dockerJob = $derived(job && /^docker-/.test(job.name ?? '') && (jobRunning || Date.now() / 1000 - (job.finished ?? 0) < 3600));
	let showLog = $state(false);
	const STATE = /** @type {Record<string, [string, string]>} */ ({
		running: ['ok', 'działa'],
		exited: ['bad', 'zatrzymany'],
		restarting: ['warn', 'uruchamia się w kółko'],
		paused: ['warn', 'wstrzymany'],
		created: ['info', 'utworzony, nie uruchomiony'],
		dead: ['bad', 'martwy']
	});
	const unusedTotal = $derived(d.unused.length);
	const onJobLine = (/** @type {string} */ l) => {
		if (l.startsWith('== finished')) setTimeout(() => invalidateAll(), 800);
	};
	const UPD = {
		notroot: 'Pliki tego kontenera nie należą do administratora, więc panel ich nie uruchamia. Zaktualizuj go ręcznie.',
		none: 'Kontener nie pochodzi z docker compose, więc panel nie wie, jak go odtworzyć. Zaktualizuj go ręcznie.'
	};
	const tr = useTr();
</script>

<article class="card">
	<div class="hd"><h2><Icon name="box" size={18} />{tr("Kontenery Docker")}</h2><Help text="Kontener to program zamknięty w osobnym „pudełku” (Docker), np. dodatek do serwera. Panel niczego tu nie usuwa bez pytania; dane kontenerów (wolumeny) zostają zawsze." /></div>
	{#if !d.list.length}
		<p class="mute">{tr("Docker jest zainstalowany, ale nie ma żadnych kontenerów.")}</p>
	{:else}
		<div class="card flat tbl">
			<table class="stack">
				<thead><tr><th>{tr("Kontener")}</th><th>{tr("Stan")}</th><th>{tr("Procesor / pamięć")}</th>{#if adv}<th>{tr("Obraz")}</th><th>{tr("Porty")}</th>{/if}<th></th></tr></thead>
				<tbody>
					{#each d.list as c}
						{@const st = STATE[c.state] ?? ['info', c.state]}
						<tr>
							<td data-l="Kontener"><b>{tr(c.name)}</b></td>
							<td data-l="Stan"><Status s={st[0]} text={st[1]} />{#if adv}<br /><span class="small mute">{tr(c.status)}</span>{/if}</td>
							<td data-l="Zużycie" class="small">{#if c.cpu}{tr(c.cpu)} · {tr(String(c.mem ?? '').split(' / ')[0])}{:else}<span class="mute">—</span>{/if}</td>
							{#if adv}<td data-l="Obraz" class="mono small">{tr(c.image)}</td><td data-l="Porty" class="mono small">{tr(c.ports || '—')}</td>{/if}
							<td data-l="Akcje">
								<div class="acts">
									<form method="POST" action="?/dockerLogs" use:enhance={() => async ({ update }) => update({ reset: false, invalidateAll: false })}>
										<input type="hidden" name="name" value={c.name} /><button class="ghost small"><Icon name="log" size={14} />{tr("Log")}</button>
									</form>
									{#if actionsEnabled}
										<Confirm small action="?/dockerRestart" icon={c.state === 'running' ? 'restart' : 'play'} label={c.state === 'running' ? 'Uruchom ponownie' : 'Uruchom'} fields={{ name: c.name }} blocked={noRoot} text={c.state === 'running' ? `Kontener ${c.name} zatrzyma się i uruchomi od nowa. Trwa kilka sekund. Dane kontenera zostają.` : `Kontener ${c.name} się uruchomi. Jeśli od razu znów się zatrzyma, zobacz jego log.`} />
										<Confirm small action="?/dockerUpdate" icon="download" label="Nowa wersja" fields={{ name: c.name }} blocked={noRoot ?? busy ?? (c.compose === 'ok' ? null : UPD[/** @type {'notroot'|'none'} */ (c.compose)] ?? UPD.none)} onDone={() => (showLog = true)}
											text={`Panel pobierze najnowszy obraz kontenera ${c.name} i uruchomi go na nowo (docker compose pull i up). Dane kontenera zostają. Jeśli nowa wersja nie działa, stary obraz zostaje na dysku do czasu „Usuń nieużywane obrazy”.`}
											interrupts={null} />
									{/if}
								</div>
							</td>
						</tr>
						{#if form?.container === c.name && form?.dockerLog != null}<tr class="logrow"><td colspan={adv ? 6 : 4}><pre class="log">{tr(form.dockerLog || '(pusto)')}</pre></td></tr>{/if}
						{#if form?.container === c.name && form?.err}<tr><td colspan={adv ? 6 : 4}><p class="err small">{tr(form.err)}</p></td></tr>{/if}
					{/each}
				</tbody>
			</table>
		</div>
	{/if}

	<h3 class="sub3"><Icon name="trash" size={16} />{tr("Nieużywane obrazy")}</h3>
	{#if !unusedTotal}
		<p class="small mute">{tr("Brak: każdy obraz jest używany przez jakiś kontener.")}</p>
	{:else}
		<p class="small">{tr("Tych obrazów nie używa żaden kontener (ani działający, ani zatrzymany). Można je usunąć, żeby zwolnić miejsce:")}</p>
		<ul class="plain small">
			{#each d.unused as i}<li><span class="mono">{tr(i.name)}</span> · {tr(i.size)} · <span class="mute">{tr(i.since)}</span></li>{/each}
		</ul>
		{#if actionsEnabled}
			<div class="acts">
				<Confirm action="?/dockerPrune" icon="trash" label="Usuń nieużywane obrazy" danger blocked={noRoot ?? busy} onDone={() => (showLog = true)}
					text={`Usunie ${unusedTotal} obrazów z listy wyżej (docker image prune -a). Kontenery, ich dane (wolumeny) i obrazy w użyciu zostają. Usunięty obraz Docker pobierze ponownie, jeśli kiedyś będzie potrzebny.`} />
			</div>
		{/if}
	{/if}
	{#if adv && d.df}<details><summary class="small">{tr("Miejsce zajęte przez Docker")}</summary><pre class="log">{tr(d.df)}</pre></details>{/if}

	{#if dockerJob || showLog}
		<div class="job">
			<div class="hd"><h3>{tr(job?.name === 'docker-prune' ? 'Usuwanie obrazów' : 'Aktualizacja kontenera')}</h3>
				{#if jobRunning}<Status s="run" text="trwa" />{:else if job?.state === 'done'}<Status s={job.exit === 0 ? 'ok' : 'bad'} text={job.exit === 0 ? 'udało się' : 'nie udało się'} />{/if}</div>
			<LiveLog which="job" onLine={onJobLine} />
		</div>
	{/if}
	{#if form?.actError}<p class="err small">{tr(form.actError)}</p>{/if}
</article>

<style>
	.card { margin-top: 14px; }
	.hd { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-bottom: 8px; }
	.hd h2, .hd h3 { margin: 0; display: inline-flex; gap: 8px; align-items: center; }
	.hd h2 { font-size: var(--t-lg); }
	.sub3 { display: flex; gap: 8px; align-items: center; margin: 18px 0 6px; font-size: var(--t-md); }
	.acts { display: flex; gap: 6px; flex-wrap: wrap; align-items: flex-start; }
	.plain { list-style: none; padding: 0; margin: 6px 0; display: grid; gap: 4px; }
	.job { margin-top: 14px; }
	.log { max-height: 300px; overflow: auto; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 10px; font: 12px/1.6 var(--mono); white-space: pre-wrap; word-break: break-word; }
</style>
