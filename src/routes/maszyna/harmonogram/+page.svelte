<script>
	import MachineFacts from '#lib/components/MachineFacts.svelte';
	import { getContext } from 'svelte';
	const modern = /** @type {() => boolean} */ (getContext('machineLayout'));

	import { useTr, dateLocale } from '#lib/i18n.js';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import Status from '#lib/components/Status.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { later } from '#lib/later.svelte.js';
	import { DAYS, TASKS, specText } from '#lib/schedule.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const adv = $derived(data.mode === 'advanced');
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const S = later(() => data.sched);
	/** @type {any} */
	const sched = $derived(/** @type {any} */ (S.value));
	const noRoot = $derived(data.root ? null : data.root === null ? 'Panel czeka na pierwszą odpowiedź maszyny.' : 'Wymaga pomocnika administratora: npm run host-setup -- --root');
	const byName = $derived(Object.fromEntries((sched?.tasks ?? []).map((/** @type {any} */ t) => [t.name, t])));
	const nextTime = $derived((sched?.tasks ?? [])
		.filter((/** @type {any} */ t) => t.spec && t.next && Number.isFinite(Date.parse(t.next.replace(/ [A-Z]{2,5}$/, ''))))
		.sort((/** @type {any} */ a, /** @type {any} */ b) => Date.parse(a.next.replace(/ [A-Z]{2,5}$/, '')) - Date.parse(b.next.replace(/ [A-Z]{2,5}$/, '')))[0]?.next);
	const wd = $derived(sched?.watchdog ?? null);
	const gaveUp = $derived(wd?.result === 'start-limit-hit' || data.service?.result === 'start-limit-hit');
	let tries = $state('5');
	$effect(() => {
		if (wd?.tries) tries = String(wd.tries);
	});

	/** Editor state per task: days (empty = every day) and time, from the saved value or the suggestion. */
	/** @type {Record<string, {days: string[], time: string}>} */
	const edit = $state({});
	$effect(() => {
		for (const t of TASKS) {
			if (edit[t.name]) continue;
			const spec = byName[t.name]?.spec || t.suggest;
			const [d, time] = spec.split('@');
			edit[t.name] = { days: d === 'daily' ? [] : d.split('+'), time };
		}
	});
	/** "2026-12-19T03:00:01+00:00 db-backup exit=0 note" -> parts. @param {string} l */
	const hist = (l) => {
		const m = String(l).match(/^(\S+) (\S+) (exit=(\d+)|skipped (\S+))\s*(.*)$/);
		if (!m) return { at: null, name: '', ok: null, text: l };
		return { at: new Date(m[1]), name: m[2], ok: m[4] != null ? m[4] === '0' : null, skipped: m[5] ?? null, text: m[6] };
	};
	const SKIP = /** @type {Record<string, string>} */ ({ 'someone-watching': 'pominięte: ktoś oglądał przez 2 godziny', 'update-running': 'pominięte: trwała aktualizacja' });
	const label = (/** @type {string} */ n) => TASKS.find((t) => t.name === n)?.label ?? n;
	const fmt = (/** @type {Date|null} */ d) => (d && !isNaN(+d) ? d.toLocaleString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
	const history = $derived([...(sched?.history ?? [])].reverse().map(hist).slice(0, adv ? 60 : 12));
	const tr = useTr();
</script>

<svelte:head><title>{tr("Harmonogram · Maszyna · LisekMovie Panel")}</title></svelte:head>

{#if !data.configured}
	<p class="mute section">{tr("Maszyna nie jest podłączona. Zobacz zakładkę Przegląd.")}</p>
{:else}
	<section class="section">
		<header><h1>{tr("Harmonogram i strażnik")}</h1><Help text="Zadania, które maszyna robi sama o wybranej porze, nawet gdy panel jest wyłączony, i strażnik, który podnosi serwer, gdy ten padnie." /></header>
	{#if modern() && data.configured}
		<MachineFacts items={[
			['shield','Strażnik serwera',wd ? (gaveUp ? 'nie działa' : wd.on ? 'włączony' : 'wyłączony') : null],
			['calendar','Włączone zadania',sched?.tasks?.filter((/** @type {any} */ t)=>t.spec).length],
			['clock','Następny termin',nextTime ? fmt(new Date(nextTime.replace(/ [A-Z]{2,5}$/, ''))) : null]
		]}/>
	{/if}
		{#if data.root === false}<p class="small notice"><Icon name="lock" size={14} /> {tr("Harmonogram i strażnik działają przez pomocnika administratora. Zainstaluj go raz: w folderze panelu")} <code>{tr("npm run host-setup -- --root")}</code>.</p>{/if}

		<article class="card">
			<div class="hd"><h2><Icon name="shield" size={18} />{tr("Strażnik serwera")}</h2><Help text="Gdy serwer LisekMovie się wyłączy z błędem, system uruchamia go ponownie po 15 sekundach. Jeśli padnie tyle razy w 10 minut, ile prób ustawisz, strażnik przestaje próbować (żeby nie kręcić się w kółko) i panel wysyła alarm." /></div>
			{#if !S.ready && data.root}
				<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Pytam maszynę…")}</p>
			{:else if wd}
				{#if gaveUp}
					<Verdict compact v={{ level: 'bad', title: 'Strażnik przestał uruchamiać serwer', text: 'Serwer padał raz za razem. Zobacz log serwera w Przeglądzie i uruchom go ręcznie, gdy przyczyna zniknie.' }} />
				{:else if wd.on}
					<Verdict compact v={{ level: 'ok', title: `Strażnik włączony: do ${wd.tries} prób w 10 minut`, text: wd.restarts ? `Od startu maszyny podniósł serwer ${wd.restarts} raz(y). Każde takie zdarzenie przychodzi też jako powiadomienie.` : 'Od startu maszyny serwer nie padł.' }} />
				{:else}
					<Verdict compact v={{ level: 'info', title: 'Strażnik wyłączony', text: 'Gdy serwer padnie, zostanie wyłączony, dopóki ktoś go nie uruchomi (panel i tak wyśle powiadomienie).' }} />
				{/if}
				{#if data.actionsEnabled}
					<div class="acts">
						<Confirm action="?/watchdog" icon="shield" label={wd.on ? 'Zmień liczbę prób' : 'Włącz strażnika'} primary={!wd.on} fields={{ on: 'on', tries }} blocked={noRoot}
							text="System sam uruchomi serwer ponownie 15 sekund po awarii. Po podanej liczbie awarii w 10 minut przestanie próbować i panel wyśle alarm. Zmiana działa od razu, bez restartu serwera.">
							{#snippet extra()}
								<label class="row">{tr("Liczba prób w 10 minut")}<select bind:value={tries}>{#each [3, 5, 10] as n}<option value={String(n)}>{tr(n)}</option>{/each}</select></label>
							{/snippet}
						</Confirm>
						{#if wd.on}<Confirm action="?/watchdog" icon="x" label="Wyłącz strażnika" fields={{ on: 'off' }} blocked={noRoot} text="Po awarii serwer zostanie wyłączony, dopóki ktoś go nie uruchomi." />{/if}
					</div>
				{/if}
			{/if}
		</article>

		<article class="card">
			<div class="hd"><h2><Icon name="calendar" size={18} />{tr("Zadania o stałej porze")}</h2><Help text="Maszyna robi je sama (timery systemd), także gdy panel jest wyłączony. Zadania, które przerywają oglądanie, czekają do 2 godzin, aż nikt nie ogląda (okno serwisowe)." /></div>
			{#if !S.ready && data.root}
				<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Pytam maszynę…")}</p>
			{:else if sched?.error}
				<Verdict compact v={{ level: 'bad', title: 'Nie udało się odczytać harmonogramu', text: sched.error }} />
			{:else}
				<ul class="tasks">
					{#each TASKS as t}
						{@const cur = byName[t.name]}
						{@const e = edit[t.name]}
						<li class="task">
							<div class="top">
								<div>
									<strong>{tr(t.label)}</strong>{#if t.interrupts}<span class="int" title={tr("Przerywa oglądanie")}><Icon name="pause" size={14} /></span>{/if}
									<p class="small mute">{tr(t.text)}</p>
								</div>
								<div class="state">
									{#if cur?.spec}<Status s="ok" text={specText(cur.spec)} />{:else}<span class="small mute">{tr("wyłączone")}</span>{/if}
									{#if cur?.next && cur?.spec}<span class="small mute">{tr("następnie:")} {tr(fmt(new Date(cur.next.replace(/ [A-Z]{2,5}$/, ''))))}</span>{/if}
								</div>
							</div>
							{#if cur?.last}{@const h = hist(cur.last)}<p class="small">{tr("Ostatnio:")} {tr(fmt(h.at))} · {#if h.skipped}<span class="mute">{tr(SKIP[h.skipped] ?? h.skipped)}</span>{:else if h.ok}<span class="okc">{tr("udało się")}</span>{:else}<span class="badc">{tr("nie udało się")}</span>{/if}{#if adv && h.text}{tr(' ')}<span class="mono small mute">{tr(h.text)}</span>{/if}</p>{/if}
							{#if data.actionsEnabled && e}
								<div class="acts">
									<Confirm action="?/set" icon="calendar" label={cur?.spec ? 'Zmień termin' : 'Włącz'} small fields={{ name: t.name }} blocked={noRoot}
										text={`${t.label}: maszyna zrobi to sama o wybranej porze. ${t.text}`} interrupts={t.interrupts ? 'Tylko wtedy, gdy nikt nie ogląda (maszyna czeka do 2 godzin).' : null}>
										{#snippet extra()}
											<fieldset class="days"><legend class="small">{tr("Dni (żaden zaznaczony = codziennie)")}</legend>
												{#each DAYS as [d, n]}<label class="day"><input type="checkbox" name="day" value={d} bind:group={e.days} />{tr(n)}</label>{/each}
											</fieldset>
											<label class="row">{tr("Godzina")}<input type="time" name="time" bind:value={e.time} required /></label>
										{/snippet}
									</Confirm>
									{#if cur?.spec}<Confirm action="?/remove" icon="x" label="Wyłącz" small fields={{ name: t.name }} blocked={noRoot} text={`${t.label} nie będzie się już robić samo. Możesz to zrobić ręcznie w odpowiedniej zakładce.`} />{/if}
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
			{#if form?.actError}<p class="err small">{tr(form.actError)}</p>{/if}
		</article>

		{#if history.length}
			<article class="card">
				<div class="hd"><h2><Icon name="clock" size={18} />{tr("Historia")}</h2></div>
				<div class="card flat tbl">
					<table class="stack">
						<thead><tr><th>{tr("Kiedy")}</th><th>{tr("Zadanie")}</th><th>{tr("Wynik")}</th>{#if adv}<th>{tr("Szczegóły")}</th>{/if}</tr></thead>
						<tbody>
							{#each history as h}
								<tr><td data-l="Kiedy" class="small">{tr(fmt(h.at))}</td><td data-l="Zadanie">{tr(label(h.name))}</td><td data-l="Wynik">{#if h.skipped}<Status s="skipped" text={SKIP[h.skipped] ?? h.skipped} />{:else if h.ok}<Status s="ok" text="udało się" />{:else}<Status s="bad" text="nie udało się" />{/if}</td>{#if adv}<td data-l="Szczegóły" class="mono small mute">{tr(h.text)}</td>{/if}</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</article>
		{/if}
	</section>
{/if}

<style>
	.loading { display: flex; gap: 8px; align-items: center; margin: 10px 0; }
	.card { margin-top: 14px; }
	.hd { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-bottom: 8px; }
	.hd h2 { margin: 0; display: inline-flex; gap: 8px; align-items: center; font-size: var(--t-lg); }
	.notice { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
	.acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-start; margin-top: 10px; }
	.tasks { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }
	.task { border: 1px solid var(--line); border-radius: var(--radius); padding: 12px 14px; }
	.task p { margin: 4px 0 0; }
	.top { display: flex; gap: 12px; justify-content: space-between; flex-wrap: wrap; }
	.top > div:first-child { flex: 1 1 320px; }
	.state { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
	.int { display: inline-flex; margin-left: 6px; color: var(--warn-ink); vertical-align: middle; }
	.days { border: 0; padding: 0; margin: 10px 0; display: flex; flex-wrap: wrap; gap: 6px; }
	.days legend { margin-bottom: 6px; color: var(--ink-3); }
	.day { display: inline-flex; gap: 4px; align-items: center; padding: 4px 8px; border: 1px solid var(--line); border-radius: 8px; }
	.row { display: flex; gap: 10px; align-items: center; margin: 8px 0; }
	.row select, .row input { width: auto; }
	.okc { color: var(--ok-ink); }
	.badc { color: var(--bad-ink); }
	@media (max-width: 560px) { .state { align-items: flex-start; } }
</style>
