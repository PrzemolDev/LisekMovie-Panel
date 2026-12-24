<script>
	import { page } from '$app/state';
	import DeviceCharts from '#lib/components/DeviceCharts.svelte';
	import MachineTiles from '#lib/components/MachineTiles.svelte';
	import MachineFacts from '#lib/components/MachineFacts.svelte';

	import { useTr } from '#lib/i18n.js';
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Watching from '#lib/components/Watching.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import Spark from '#lib/components/Spark.svelte';
	import LiveLog from '#lib/components/LiveLog.svelte';
	import CopyText from '#lib/components/CopyText.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Status from '#lib/components/Status.svelte';
	import { ago, bytes, uptime } from '#lib/format.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const h = $derived(data.host);
	const s = $derived(h.status);
	const r = $derived(data.report);
	const adv = $derived(data.mode === 'advanced');
	const last = $derived(data.history.at(-1));
	const series = (/** @type {string} */ f) => data.history.map((/** @type {any} */ p) => ({ t: p.t, v: p[f] }));
	let checking = $state(false);

	// Live numbers once a second (one SSH connection, open only while this page is open).
	/** @type {any} */
	let lv = $state(null);
	/** @type {string|null} */
	let lvErr = $state(null);
	/** @type {any[]} */
	let minute = $state([]);
	let tick = $state(Date.now());
	const fresh = $derived(lv && tick - lv.at < 5000 ? lv : null);
	onMount(() => {
		if (!data.host.configured) return;
		let es = /** @type {EventSource|null} */ (null);
		const open = () => {
			es = new EventSource('/api/host-live');
			es.addEventListener('sample', (e) => {
				// at = when it arrived here; the machine's own clock may differ from this computer's.
				const j = { ...JSON.parse(/** @type {MessageEvent} */ (e).data), at: Date.now() };
				lv = j;
				lvErr = null;
				minute = [...minute, j].filter((x) => x.at > j.at - 60000);
			});
			es.addEventListener('fail', (e) => {
				const d = /** @type {MessageEvent} */ (e).data;
				if (d) lvErr = JSON.parse(d);
			});
		};
		open();
		const t = setInterval(() => (tick = Date.now()), 1000);
		return () => {
			es?.close();
			clearInterval(t);
		};
	});
	const lvSeries = (/** @type {(x: any) => number|null} */ f) => minute.map((x) => ({ t: x.at, v: f(x) }));
	const cpuNow = $derived(fresh?.cpu ?? s?.cpu);
	const memNow = $derived(fresh?.mem?.total ? Math.round(((fresh.mem.total - fresh.mem.available) / fresh.mem.total) * 100) : r?.mem);
	const tempNow = $derived(fresh?.temp ?? r?.temp);
	/** Which live log is open. @type {'server'|'update'|null} */
	let logTab = $state(null);

	const rate = (/** @type {number|null|undefined} */ v) => (v == null ? '?' : v < 512 ? '0 KB/s' : `${bytes(v)}/s`);
	const mhz = (/** @type {number|null|undefined} */ v) => (v == null ? '?' : v >= 1000 ? `${(v / 1000).toFixed(1).replace('.', ',')} GHz` : `${v} MHz`);
	const ifaces = $derived((s?.ifaces ?? []).filter((/** @type {any} */ i) => adv || i.state === 'up' || i.ip));
	// Which actions make sense now, and why one cannot run (shown greyed with the reason, not hidden).
	const shownActions = $derived(
		data.actions.filter((/** @type {any} */ a) => (a.key === 'server-start' ? !s.service.running : a.key === 'server-stop' ? s.service.running : a.key === 'update-lowmem' ? adv || data.diagnosis?.fix === 'lowmem' : true))
	);
	const fullest = $derived(Math.max(0, ...(r?.disks ?? []).map((/** @type {any} */ d) => d.pct)));
	/** @param {string} key */
	function blockedWhy(key) {
		if (key.startsWith('update')) {
			if (s.update.state === 'running') return 'Aktualizacja już trwa. Postęp widać w dzienniku aktualizacji.';
			if (fullest >= data.limits.diskBad) return `Dysk jest zajęty w ${fullest}%: aktualizacja by się nie zbudowała. Najpierw zwolnij miejsce.`;
		}
		if (key === 'restart' && !s.service.canRestart) return 'Agent nie ma uprawnienia do restartu. Włącza je „npm run host-setup -- --allow-restart” (docs/HOST-MONITOR.md).';
		if (key === 'server-stop' && !s.rootHelper) return 'Wymaga pomocnika administratora: „npm run host-setup -- --root”.';
		if (key === 'server-start' && !s.rootHelper && !s.service.canRestart) return 'Wymaga pomocnika administratora: „npm run host-setup -- --root”.';
		return null;
	}
	const UPD = /** @type {Record<string, string>} */ ({ never: 'jeszcze nie uruchamiana z panelu', running: 'trwa', done: 'zakończona', lost: 'przerwana (np. maszyna się wyłączyła)' });
	const tr = useTr();
	let metric = $state(0);
	const metrics = $derived([
		{ key:'cpu', icon:'cpu', label:'Procesor', unit:'%', value:cpuNow, color:'gold', limit:data.limits.cpu },
		{ key:'mem', icon:'ram', label:'Pamięć RAM', unit:'%', value:memNow, color:'run', limit:data.limits.mem },
		{ key:'gpu', icon:'zap', label:s?.gpus?.length > 1 ? 'GPU 0' : 'Grafika', unit:'%', value:fresh?.gpu ?? s?.gpus?.[0]?.busy, color:'ok', limit:95 },
		{ key:'temp', icon:'temp', label:'Temperatura', unit:'°C', value:tempNow, color:'warn', limit:data.limits.temp },
		{ key:'tx', icon:'up', label:'Wysyłanie', unit:'', value:fresh?.tx ?? last?.tx, color:'run', limit:undefined },
		{ key:'disk', icon:'disk', label:'Najpełniejszy dysk', unit:'%', value:r?.disks?.length ? fullest : null, color:'gold', limit:data.limits.disk }
	]);
	const chosen = $derived(metrics[metric]);
</script>

<svelte:head><title>{tr("Maszyna · LisekMovie Panel")}</title></svelte:head>

<section class="section first">
	<header class="ph">
		<div>
			<h1>{tr("Maszyna serwera")}</h1>
			<p class="lede">{tr("Komputer, na którym działa serwer LisekMovie")}{#if h.configured}: {tr(h.name || s?.hostname || h.target)}{/if}.<Help text="Panel łączy się z nim przez SSH specjalnym kluczem, który pozwala tylko odczytać stan maszyny i wykonać kilka dozwolonych akcji (restart, aktualizacja, sprzątanie). Hasła panel nie zna i nie zapisuje." /></p>
		</div>
		{#if h.configured}
			<div class="row meta small">
				<span class="mute"><Icon name="clock" size={14} />{#if h.checkedAt}{tr("sprawdzono")} {tr(ago(h.checkedAt))}{:else}{tr("jeszcze nie sprawdzono")}{/if}</span>
				<form method="POST" action="?/check" use:enhance={() => { checking = true; return async ({ update }) => { await update(); checking = false; }; }}><button disabled={checking}><Icon name={checking ? 'spinner' : 'refresh'} size={16} class={checking ? 'spin' : ''} />{tr(checking ? 'Sprawdzam…' : 'Sprawdź teraz')}</button></form>
			</div>
		{/if}
	</header>
	{#if !h.configured}
		<div class="card empty">
			<span class="et" aria-hidden="true"><Icon name="cpu" size={28} /></span>
			<h2>{tr("Maszyna nie jest jeszcze podłączona")}</h2>
			<ol>
				<li>{tr("Upewnij się, że na tym komputerze działa WireGuard (maszyna jest widoczna tylko przez niego).")}</li>
				<li>{tr("W folderze panelu kliknij dwa razy plik")} <b>podlacz-serwer</b> {tr("(na Linuksie wpisz: npm run connect).")}</li>
				<li>{tr("Wpisz adres, login i hasło do maszyny. Program zainstaluje na niej to, czego panel potrzebuje, i uruchomi panel ponownie. Hasła panel nie widzi i nie zapisuje.")}</li>
			</ol>
			<p class="small mute">{tr("Szczegóły i jak to cofnąć:")} <code>{tr("docs/HOST-MONITOR.md")}</code>.</p>
		</div>
	{:else}
		 {#if s}
			<MachineFacts items={[
				['server','Proces serwera',!h.ok ? 'nie wiadomo' : s.service.running ? 'działa' : 'nie działa'],
				['activity','API LisekMovie',h.ok && !s.service.running ? 'brak odpowiedzi' : data.probe?.checkedAt ? (data.probe.ok ? 'odpowiada' : 'brak odpowiedzi')+' · '+ago(data.probe.checkedAt) : null],
				['clock','Czas pracy',uptime(s.uptime)]
			]}/>
		{/if}
		<Verdict hero v={{ level: r.level === 'ok' ? r.items[0].level : r.level, title: r.items[0].title, text: r.items[0].text }}>
			{#if r.items[0].href}<a class="btn primary" href={r.items[0].href}>{tr(r.items[0].fixLabel ?? 'Napraw')}<Icon name="chevron" size={16} /></a>{/if}
		</Verdict>
		{#if r.items.length > 1}
			<div class="alerts">
				{#each r.items.slice(1) as it}
					<Verdict compact v={{ level: it.level, title: it.title, text: it.text }}>
						{#if it.href}<a class="btn" href={it.href}>{tr(it.fixLabel ?? 'Napraw')}<Icon name="chevron" size={16} /></a>{/if}
					</Verdict>
				{/each}
			</div>
		{/if}
		{#if s && h.okAt && !h.ok}<p class="stale small"><Icon name="clock" size={14} />{tr("Maszyna teraz nie odpowiada. Liczby niżej to ostatni znany stan:")} {tr(ago(h.okAt))}.</p>{/if}
	{/if}
</section>

{#if h.configured && s}
	<section class="section">
		<header><h2>{tr("Teraz")}</h2>
			{#if fresh}<span class="chip lvl-ok"><span class="pulse"></span>{tr("na żywo, co sekundę")}</span>{:else if lvErr}<span class="chip lvl-warn"><Icon name="warn" size={14} />{tr(lvErr)}</span>{:else}<span class="chip"><Icon name="spinner" size={14} class="spin" />{tr("łączę na żywo…")}</span>{/if}
		</header>
		<div class="meters">
			{#each metrics as m,i}
				<button class:chosen={i===metric} style:--paint={'var(--'+m.color+'-ink)'} aria-pressed={i===metric} onclick={()=>metric=i}>
					<span><Icon name={m.icon} size={16}/> {tr(m.label)}</span>
					<b>{m.value == null ? '—' : m.key === 'tx' ? rate(m.value) : Math.round(m.value)+m.unit}</b>
					{#if m.key !== 'disk'}<Spark mini points={lvSeries(x => m.key === 'mem' ? (x.mem?.total ? 100*(1-x.mem.available/x.mem.total) : null) : x[m.key])} label={m.label}/>
					{:else}<span class="bar"><span style:width={fullest+'%'}></span></span>{/if}
				</button>
			{/each}
		</div>
		<div class="plots">
			<div class="card chart" style:--paint={'var(--'+chosen.color+'-ink)'}>
				<h3>{tr(chosen.label)} {chosen.unit}</h3>
				<nav class="ranges" aria-label={tr("Zakres wykresów")}>
					{#each data.ranges as range}
						<a href="?zakres={range.key}" data-sveltekit-noscroll data-sveltekit-replacestate class:on={data.range === range.key} aria-current={data.range===range.key?'true':undefined}>{tr(range.label)}</a>
					{/each}
				</nav>
				{#key chosen.key + data.range}
					<Spark points={series(chosen.key)} label={chosen.label} unit={chosen.unit} max={chosen.unit==='%' ? 100 : chosen.key==='temp' ? 110 : undefined} limit={chosen.limit} gap={data.historyGap} fmt={chosen.key==='tx' ? rate : undefined}/>
				{/key}
			</div>
			<div class="card stream">
				<h3><Icon name="film"/>{tr('Odtwarzanie')}</h3>
				<p>{tr('Połączenia z serwerem')} · <strong>{s.system?.clients ?? '—'}</strong></p>
				<Watching />
				{#if data.today}
					<strong>{tr('Dziś')}</strong>
					<p>{data.today.plays} {tr('odtworzeń')} · {data.today.active_users} {tr('osób')}</p>
				{/if}
				<p>{tr('Pobieranie')} · {rate(fresh?.rx ?? last?.rx)}</p>
				<a href="/zgodnosc">{tr('Serwer LisekMovie')} →</a>
			</div>
		</div>
	</section>

	<DeviceCharts status={s} {fresh} history={data.devices} gap={data.historyGap} range={data.ranges.find((/** @type {any} */ r)=>r.key===data.range)?.label ?? '24 h'}/>
	<section class="section" id="zarzadzanie">
		<header><h2>{tr('Zarządzanie serwerem')}</h2><Help text="Program serwera, z którym łączą się aplikacje. „Działa” znaczy, że proces jest uruchomiony. Czy odpowiada aplikacjom, widać w zakładce Serwer." /></header>
		<div class="card svc">
			<div class="row">
				{#if s.service.running}<Status s="ok" text="działa" />{:else}<Status s="bad" text="nie działa" />{/if}
				<span class="small">
					{#if s.service.seconds != null}{tr("od")} {tr(uptime(s.service.seconds))}{/if}
					{#if s.service.rss != null}{tr(' ')}{tr("· zajmuje")} {tr(bytes(s.service.rss))} {tr("RAM")}{/if}
					{#if s.service.cpu != null && adv}{tr(' ')}{tr("· CPU")} {tr(s.service.cpu)}{tr("% (średnio)")}{/if}
				</span>
			</div>
			<dl class="kv small">
				{#if s.code?.commit}<dt>{tr("Wersja kodu")}</dt><dd>{tr(s.code.subject)} <span class="mute">({tr(adv ? s.code.commit + ', ' : '')}{tr(ago(s.code.date))})</span></dd>{/if}
				<dt>{tr("Ostatnia aktualizacja z panelu")}</dt>
				<dd>{#if s.update.state === 'done'}{#if s.update.exit === 0}<Status s="ok" text="udana" />{:else}<Status s="bad" text="błąd (kod {s.update.exit})" />{/if}{tr(' ')}<span class="mute">{tr(ago(new Date(s.update.finished * 1000).toISOString()))}</span>{:else if s.update.state === 'running'}<Status s="run" text="trwa" />{:else}{tr(UPD[s.update.state] ?? s.update.state)}{/if}</dd>
				{#if adv}<dt>{tr("Usługa")}</dt><dd class="mono">{tr(s.service.name)} <span class="mute">({tr(s.service.manager === 'none' ? 'bez systemd' : `systemd, ${s.service.manager}`)}{#if s.service.pid}{tr(", PID")} {tr(s.service.pid)}{/if})</span></dd>{/if}
			</dl>

			{#if data.diagnosis}
				<div class="diag" id="aktualizacja">
					<Verdict compact v={{ level: 'warn', title: `Dlaczego ostatnia aktualizacja się nie udała: ${data.diagnosis.title}`, text: data.diagnosis.text, next: 'Serwer dalej działa na poprzedniej wersji.' }} />
					{#if data.diagnosis.lines.length}<pre class="log short">{tr(data.diagnosis.lines.join('\n'))}</pre>{/if}
					<div class="acts">
						{#if data.diagnosis.fix === 'cleanup'}<a class="btn primary" href="/maszyna/dysk"><Icon name="trash" size={16} />{tr("Zwolnij miejsce na dysku")}</a>{/if}
						{#if data.diagnosis.fix === 'git-stash' && data.actionsEnabled}<Confirm action="?/stash" icon="undo" label="Odłóż lokalne zmiany" text="Panel zapisze zmiany zrobione ręcznie na maszynie w schowku gita (git stash). Nic nie ginie: da się je przywrócić. Potem uruchom aktualizację jeszcze raz." />{/if}
						<CopyText text={`Aktualizacja serwera LisekMovie na maszynie nie udała się (${data.diagnosis.title}). Końcówka logu:\n\n${data.diagnosis.tail}`} label="Skopiuj dla Claude’a" />
					</div>
					{#if adv}<details><summary class="small">{tr("Ostatnie 40 linii logu")}</summary><pre class="log">{tr(data.diagnosis.tail)}</pre></details>{/if}
				</div>
			{/if}
			{#if form?.actError}<p class="err small"><Icon name="bad" size={14} />{tr(form.actError)}</p>{/if}
			{#if data.actionsEnabled}
				{#if s.system?.clients > 0}
					<p class="stale small"><Icon name="warn"/>{tr('Serwer ma otwarte połączenia. Restart może przerwać odtwarzanie.')}</p>
				{/if}
				<div class="acts">
					{#each shownActions as a}
						<Confirm action="?/act" label={a.label} icon={a.icon} text={a.confirm} interrupts={a.interrupts} fields={{ action: a.key }} danger={!!a.interrupts && !a.key.startsWith('update')} totp={a.key === 'server-stop'} primary={a.key === 'server-start'} blocked={blockedWhy(a.key)} onDone={(res) => res?.type === 'success' && (logTab = a.key.startsWith('update') ? 'update' : 'server')} />
					{/each}
				</div>
				<p class="xs mute legend"><Icon name="pause" size={13} />{tr("oznacza akcję, która przerywa oglądanie. Każda akcja najpierw pyta o potwierdzenie i trafia do dziennika aktywności.")}</p>
			{:else}
				<p class="small mute"><Icon name="lock" size={14} />{tr(page.data.locked ? 'Wszystkie akcje są zablokowane. Odblokuje je administrator w Ustawieniach.' : 'Restart i aktualizacja są wyłączone. Włącza je PANEL_ACTIONS=1 w pliku .env.')}</p>
			{/if}
			<div class="seg" role="tablist" aria-label={tr("Dziennik na żywo")}>
				{#each [['server', 'Dziennik serwera'], ['update', 'Dziennik aktualizacji']] as [k, label]}
					<button role="tab" aria-selected={logTab === k} class:on={logTab === k} onclick={() => (logTab = logTab === k ? null : /** @type {any} */ (k))}><Icon name="log" size={16} />{tr(label)}</button>
				{/each}
			</div>
			{#key logTab}{#if logTab}<LiveLog which={logTab} />{/if}{/key}
		</div>
	</section>

	<section class="section">
		<header><h2>{tr("Wszystko o maszynie")}</h2><Help text="Pełne dane z maszyny, odświeżane co minutę. Prędkości (dysk, sieć, rdzenie) to pomiar z jednej sekundy w chwili sprawdzenia." /></header>

		<MachineTiles host={h} report={r} limits={data.limits} {adv} {fresh} {uptime} {rate} {mhz}/>
	</section>
{/if}

<style>
	.meters,.plots {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:12px}
	.meters button {display:block;text-align:left;white-space:normal;overflow-wrap:anywhere;min-width:0;background:var(--surface);padding:14px;border:1px solid var(--line);border-radius:var(--radius-lg)}
	.meters button.chosen,.meters button:hover {border-color:var(--paint)}
	.meters span {font-size:var(--t-sm);color:var(--ink-2)}
	.meters b {font-size:var(--t-lg);display:block;margin:6px 0}
	.meters :global(.ico) {color:var(--paint)}
	.meters :global(path),.chart :global(path){stroke:var(--paint)}
	.plots {margin-top:14px;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr)}
	.chart :global(svg) {height:140px}
	.chart .ranges {display:flex;flex-wrap:wrap;width:fit-content;margin:6px 0 12px}
	.chart .ranges a {display:flex;align-items:center;min-height:40px}
	.stream p {font-size:var(--t-sm);color:var(--ink-2)}
	@media(max-width:750px){.plots{grid-template-columns:1fr}.meters{grid-template-columns:repeat(2,minmax(0,1fr))}}

	.ranges { display: inline-flex; gap: 2px; padding: 3px; border-radius: var(--radius-sm); background: var(--surface); border: 1px solid var(--line); margin-left: auto; }
	.ranges a { padding: 4px 10px; border-radius: 7px; font-size: var(--t-xs); font-weight: 600; color: var(--ink-2); text-decoration: none; }
	.ranges a.on { background: var(--gold); color: var(--on-gold); }
	.ranges a:hover:not(.on) { color: var(--ink); }
	.first { margin-top: var(--s4); }
	.ph { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
	.ph .lede { margin-bottom: 0; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
	.meta span { display: inline-flex; gap: 6px; align-items: center; }
	.alerts { display: grid; gap: 8px; margin-top: 10px; }
	.stale { display: flex; gap: 6px; align-items: center; color: var(--warn-ink); margin: 10px 0 0; }
	.empty { text-align: left; max-width: 760px; }
	.et { display: inline-grid; place-items: center; width: 52px; height: 52px; border-radius: var(--radius); background: var(--gold-soft); color: var(--gold-ink); margin-bottom: 8px; }
	.empty ol { padding-left: 20px; display: grid; gap: 6px; }
	.pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); animation: pulse 1s ease-in-out infinite; }
	@keyframes pulse { 50% { opacity: 0.3; } }
	.svc { display: grid; gap: 12px; }
	.svc .row { gap: 10px; }
	.kv { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 0; }
	.kv dt { color: var(--ink-3); }
	.kv dd { margin: 0; }
	.acts { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-start; }
	.legend { display: flex; gap: 6px; align-items: center; margin: 0; }
	.diag { display: grid; gap: 10px; padding: 12px; border-radius: var(--radius); background: var(--surface-2); }
	.seg { display: inline-flex; gap: 4px; padding: 4px; border-radius: var(--radius); background: var(--surface-2); border: 1px solid var(--line); justify-self: start; flex-wrap: wrap; }
	.seg button { background: transparent; border-color: transparent; min-height: 36px; color: var(--ink-2); }
	.seg button.on { background: var(--surface); border-color: var(--line-strong); color: var(--gold-ink); }
	.log { max-height: 420px; overflow: auto; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 10px; font: 12px/1.6 var(--mono); white-space: pre-wrap; word-break: break-word; margin: 0; }
	.log.short { max-height: 200px; }
	h3 { margin: 0 0 6px; font-size: var(--t-md); display: flex; align-items: center; gap: 6px; }
	@media (max-width: 640px) { .kv { grid-template-columns: 1fr; } .kv dd { margin-bottom: 6px; } }
</style>
