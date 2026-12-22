<script>
	import DeviceCharts from '#lib/components/DeviceCharts.svelte';
	import MachineTiles from '#lib/components/MachineTiles.svelte';
	import MachineFacts from '#lib/components/MachineFacts.svelte';
	import { getContext } from 'svelte';
	const modern = /** @type {() => boolean} */ (getContext('machineLayout'));

	import { useTr, dateLocale } from '#lib/i18n.js';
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
	import Gauge from '#lib/components/Gauge.svelte';
	import { ago, bytes } from '#lib/format.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const h = $derived(data.host);
	const s = $derived(h.status);
	const r = $derived(data.report);
	const adv = $derived(data.mode === 'advanced');
	const last = $derived(data.history.at(-1));
	const series = (/** @type {string} */ f) => data.history.map((/** @type {any} */ p) => ({ t: p.t, v: p[f] }));
	const maxOf = (/** @type {string} */ f) => { const v = data.history.map((/** @type {any} */ p) => p[f]).filter((/** @type {any} */ x) => x != null); return v.length ? Math.max(...v) : null; };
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
	const memUsed = $derived(fresh?.mem ? fresh.mem.total - fresh.mem.available : s ? s.mem.total - s.mem.available : 0);
	const tempNow = $derived(fresh?.temp ?? r?.temp);
	const fanNow = $derived(fresh?.fan ?? s?.fans?.[0]);
	const coresNow = $derived(fresh?.cores ?? s?.coreUse ?? []);
	/** Which live log is open. @type {'server'|'update'|null} */
	let logTab = $state(null);

	/** @param {number|null|undefined} sec */
	function uptime(sec) {
		if (sec == null) return '?';
		const d = Math.floor(sec / 86400);
		const hh = Math.floor((sec % 86400) / 3600);
		const mm = Math.floor((sec % 3600) / 60);
		return d ? `${d} d ${hh} h` : hh ? `${hh} h ${mm} min` : `${mm} min`;
	}
	const rate = (/** @type {number|null|undefined} */ v) => (v == null ? '?' : v < 512 ? '0 KB/s' : `${bytes(v)}/s`);
	const VENDOR = /** @type {Record<string, string>} */ ({ '0x8086': 'Intel (zintegrowana)', '0x1002': 'AMD', '0x10de': 'NVIDIA' });
	const gpuName = (/** @type {any} */ g) => g.name || VENDOR[g.vendor] || g.driver || 'karta graficzna';
	const mhz = (/** @type {number|null|undefined} */ v) => (v == null ? '?' : v >= 1000 ? `${(v / 1000).toFixed(1).replace('.', ',')} GHz` : `${v} MHz`);
	const when = (/** @type {number} */ sec) => new Date(sec * 1000).toLocaleString(dateLocale(), { dateStyle: 'short', timeStyle: 'short' });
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
				<li>{tr("W pliku")} <code>{tr(".env")}</code> {tr("panelu wpisz")} <code>{tr("LISEK_HOST_SSH=użytkownik@adres")}</code>{tr(", np.")} <code>{tr("LISEK_HOST_SSH=lisek@192.168.1.20")}</code>.</li>
				<li>{tr("W folderze panelu uruchom")} <code>{tr("npm run host-setup")}</code>{tr(". Raz zapyta o hasło do maszyny (wpisujesz je tylko tam, panel go nie zapisuje).")}</li>
				<li>{tr("Uruchom panel ponownie.")}</li>
			</ol>
			<p class="small mute">{tr("Szczegóły i jak to cofnąć:")} <code>{tr("docs/HOST-MONITOR.md")}</code>.</p>
		</div>
	{:else}
		 {#if modern() && s}
			<MachineFacts items={[
				['server','Proces serwera',!h.ok ? 'nie wiadomo' : s.service.running ? 'działa' : 'nie działa'],
				['activity','API LisekMovie',data.probe?.checkedAt ? (data.probe.ok ? 'odpowiada' : 'brak odpowiedzi')+' · '+ago(data.probe.checkedAt) : null],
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
		{#if s && h.checkedAt && !h.ok}<p class="stale small"><Icon name="clock" size={14} />{tr("Maszyna teraz nie odpowiada. Liczby niżej to ostatni znany stan sprzed")} {tr(ago(h.checkedAt).replace(/ temu$/, ''))}.</p>{/if}
	{/if}
</section>

{#if h.configured && s}
	<section class="section">
		<header><h2>{tr("Teraz")}</h2>
			{#if fresh}<span class="chip lvl-ok"><span class="pulse"></span>{tr("na żywo, co sekundę")}</span>{:else if lvErr}<span class="chip lvl-warn"><Icon name="warn" size={14} />{tr(lvErr)}</span>{:else}<span class="chip"><Icon name="spinner" size={14} class="spin" />{tr("łączę na żywo…")}</span>{/if}
		</header>
		{#if modern()}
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
		{:else}
		<div class="grid-4">
			{#each r.disks as d}
				<Gauge icon="disk" label="Dysk {d.mount === '/' ? 'systemowy' : d.mount}" value={d.pct} warn={data.limits.disk} bad={data.limits.diskBad}
					help="Zajęte miejsce na dysku. Na nim są filmy, baza danych serwera i system. Od {data.limits.disk}% warto zrobić miejsce, od {data.limits.diskBad}% aktualizacja może się nie zbudować."
					meaning={{ ok: 'Miejsca wystarczy.', warn: 'Zrób miejsce w wolnej chwili.', bad: 'Zwolnij miejsce przed aktualizacją.' }}
					note="wolne {bytes(d.avail)} z {bytes(d.used + d.avail)}" />
			{/each}
			<Gauge icon="ram" label="Pamięć RAM" value={memNow} warn={data.limits.mem} bad={97}
				help="Ile pamięci zajmują programy. Gdy jest jej za mało, maszyna zaczyna używać dysku (plik wymiany) i bardzo zwalnia."
				meaning={{ ok: 'Programom wystarcza pamięci.', warn: 'Mało wolnej pamięci; maszyna może zwolnić.', bad: 'Brakuje pamięci.' }}
				note="{bytes(memUsed)} z {bytes(s.mem.total)}{s.mem.swapTotal && (adv || r.swap > 10) ? ` · wymiana ${r.swap}%` : ''}" />
			<Gauge icon="temp" label="Temperatura" value={tempNow} unit="°C" max={110} warn={data.limits.temp} bad={data.limits.tempBad}
				help="Temperatura procesora. Do ok. {data.limits.temp}°C jest dobrze. Powyżej {data.limits.tempBad}°C procesor zwalnia, żeby się nie przegrzać."
				meaning={{ ok: 'Chłodno.', warn: 'Gorąco; sprawdź wentylację.', bad: 'Przegrzewa się i zwalnia.', info: 'Maszyna nie podaje temperatury.' }}
				note={fanNow != null ? `wentylator ${fanNow} obr./min` : 'procesor'} />
			<Gauge icon="cpu" label="Procesor" value={cpuNow} warn={data.limits.cpu} bad={101}
				help="Jak bardzo procesor jest zajęty (średnio ze wszystkich rdzeni). Dużo przy transkodowaniu filmów i przy aktualizacji to normalne."
				meaning={{ ok: 'Ma zapas mocy.', warn: 'Mocno zajęty (przy aktualizacji to normalne).' }}
				note="{s.cores} {s.cores === 1 ? 'rdzeń' : 'rdzenie'}{s.cpuMhz ? ` · ${mhz(s.cpuMhz)}` : ''}{adv ? ` · obciążenie ${s.load.join(' / ')}` : ''}">
				<Spark mini points={lvSeries((x) => x.cpu)} max={100} label="Procesor, ostatnia minuta" />
			</Gauge>
			{#each s.gpus ?? [] as g0, gi}
				{@const g = gi === 0 && fresh && fresh.gpu != null ? { ...g0, busy: fresh.gpu, mhz: fresh.gpuMhz ?? g0.mhz } : g0}
				<Gauge icon="zap" label="Grafika (GPU)" value={g.busy} warn={95} bad={101}
					help="Karta graficzna. Serwer może jej używać do szybszego transkodowania filmów (sprzętowo, np. Intel Quick Sync). Procent to czas, przez który karta pracowała w ostatniej sekundzie."
					meaning={{ ok: 'Ma zapas.', warn: 'Pracuje na pełnych obrotach.', info: 'Karta nie podaje obciążenia.' }}
					note="{gpuName(g)}{g.mhz ? ` · ${mhz(g.mhz)}` : ''}{g.temp != null ? ` · ${g.temp}°C` : ''}">
					{#if gi === 0}<Spark mini points={lvSeries((x) => x.gpu)} max={100} label="Grafika, ostatnia minuta" />{/if}
				</Gauge>
			{/each}
			<article class="card fact">
				<span class="lab"><Icon name="power" size={15} />{tr("Działa od")}<Help text="Ile czasu minęło od ostatniego włączenia maszyny." /></span>
				<b class="v num">{tr(uptime(s.uptime))}</b>
				<span class="note">{tr(s.power?.batteries?.length ? (s.power.ac === false ? `na baterii ${s.power.batteries[0].percent}%` : `zasilacz, bateria ${s.power.batteries[0].percent}%`) : 'bez przerwy')}</span>
			</article>
			{#if s.system?.clients != null}
				<article class="card fact">
					<span class="lab"><Icon name="eye" size={15} />{tr("Połączenia z serwerem")}<Help text="Ile otwartych połączeń mają teraz aplikacje z serwerem LisekMovie (port {s.system.port}). Jedno oglądanie to zwykle 1–3 połączenia." /></span>
					<b class="v num">{tr(s.system.clients)}</b>
					<span class="note">{tr(s.system.clients ? 'ktoś prawdopodobnie ogląda' : 'nikt teraz nie ogląda')}{tr(adv ? ` · port ${s.system.port}` : '')}</span>
				</article>
			{/if}
			<article class="card fact">
				<span class="lab"><Icon name="network" size={15} />{tr("Sieć")}<Help text="Ile danych maszyna teraz wysyła (np. filmy do aplikacji) i pobiera. Na żywo: pomiar z ostatniej sekundy." /></span>
				<b class="v num"><Icon name="up" size={18} />{tr(rate(fresh ? fresh.tx : last?.tx))}</b>
				<span class="note">{tr("pobiera")} {tr(rate(fresh ? fresh.rx : last?.rx))}{#if fresh && adv}{tr(' ')}{tr("· dysk: odczyt")} {tr(rate(fresh.read))}{tr(", zapis")} {tr(rate(fresh.write))}{/if}</span>
				<Spark mini points={lvSeries((x) => x.tx)} label="Wysyłanie, ostatnia minuta" />
			</article>
		</div>
		{/if}
	</section>

	 {#if modern()}
		<DeviceCharts status={s} {fresh} history={data.devices} gap={data.historyGap} range={data.ranges.find((/** @type {any} */ r)=>r.key===data.range)?.label ?? '24 h'}/>
	{/if}
	<section class="section" id="zarzadzanie">
		<header><h2>{tr(modern() ? 'Zarządzanie serwerem' : 'Serwer LisekMovie')}</h2><Help text="Program serwera, z którym łączą się aplikacje. „Działa” znaczy, że proces jest uruchomiony. Czy odpowiada aplikacjom, widać w zakładce Serwer." /></header>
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
				{#if modern() && s.system?.clients > 0}
					<p class="stale small"><Icon name="warn"/>{tr('Serwer ma otwarte połączenia. Restart może przerwać odtwarzanie.')}</p>
				{/if}
				<div class="acts">
					{#each shownActions as a}
						<Confirm action="?/act" label={a.label} icon={a.icon} text={a.confirm} interrupts={a.interrupts} fields={{ action: a.key }} danger={!!a.interrupts && !a.key.startsWith('update')} primary={a.key === 'server-start'} blocked={blockedWhy(a.key)} onDone={(res) => res?.type === 'success' && (logTab = a.key.startsWith('update') ? 'update' : 'server')} />
					{/each}
				</div>
				<p class="xs mute legend"><Icon name="pause" size={13} />{tr("oznacza akcję, która przerywa oglądanie. Każda akcja najpierw pyta o potwierdzenie i trafia do dziennika aktywności.")}</p>
			{:else}
				<p class="small mute"><Icon name="lock" size={14} />{tr("Restart i aktualizacja są wyłączone. Włącza je PANEL_ACTIONS=1 w pliku .env.")}</p>
			{/if}
			<div class="seg" role="tablist" aria-label={tr("Dziennik na żywo")}>
				{#each [['server', 'Dziennik serwera'], ['update', 'Dziennik aktualizacji']] as [k, label]}
					<button role="tab" aria-selected={logTab === k} class:on={logTab === k} onclick={() => (logTab = logTab === k ? null : /** @type {any} */ (k))}><Icon name="log" size={16} />{tr(label)}</button>
				{/each}
			</div>
			{#key logTab}{#if logTab}<LiveLog which={logTab} />{/if}{/key}
		</div>
	</section>

	{#if !modern()}
	<section class="section">
		<header><h2>{tr(data.range === '24h' ? 'Ostatnie 24 godziny' : `Ostatnie ${data.ranges.find((/** @type {any} */ r) => r.key === data.range)?.label}`)}</h2><Help text="Średnie z 5 minut (24 h), z 30 minut (7 dni), z godziny (30 dni) albo dłuższych okresów. Panel zapisuje je tylko wtedy, gdy jest włączony, więc przerwy na wykresie to czas, gdy panel albo maszyna były wyłączone. Dane z 10 minut panel trzyma 15 dni, godzinne ponad rok. Najedź na wykres, żeby zobaczyć wartość." />
			<nav class="ranges" aria-label={tr("Zakres wykresów")}>
				{#each data.ranges as r}<a href="?zakres={r.key}" data-sveltekit-noscroll data-sveltekit-replacestate class:on={data.range === r.key} aria-current={data.range === r.key ? 'true' : undefined} title={tr(r.has ? '' : 'Jeszcze za mało danych: panel zbiera je od niedawna.')}>{tr(r.label)}</a>{/each}
			</nav>
		</header>
		<div class="grid">
			<div class="card"><h3>{tr("Procesor")}</h3><Spark points={series('cpu')} max={100} unit="%" label="Procesor" gap={data.historyGap} /></div>
			<div class="card"><h3>{tr("Pamięć RAM")}</h3><Spark points={series('mem')} max={100} unit="%" label="Pamięć RAM" limit={data.limits.mem} gap={data.historyGap} /></div>
			<div class="card"><h3>{tr("Temperatura")}</h3><Spark points={series('temp')} max={100} unit="°C" label="Temperatura" limit={data.limits.temp} gap={data.historyGap} />{#if data.range !== '24h' && maxOf('tempMax') != null}<p class="small mute">{tr("Najwyżej w tym czasie:")} {tr(Math.round(/** @type {number} */ (maxOf('tempMax'))))}{tr("°C")}</p>{/if}</div>
			{#if s.gpus?.length}<div class="card"><h3>{tr("Grafika (GPU)")}</h3><Spark points={series('gpu')} max={100} unit="%" label="Grafika" gap={data.historyGap} /></div>{/if}
			{#if data.range !== '24h'}<div class="card"><h3>{tr("Najpełniejszy dysk")}</h3><Spark points={series('disk')} max={100} unit="%" label="Zajęcie dysku" limit={data.limits.disk} gap={data.historyGap} /></div>{/if}
			<div class="card"><h3>{tr("Wysyłanie (sieć)")}</h3><Spark points={series('tx')} label="Wysyłanie" fmt={(v) => `${bytes(v)}/s`} gap={data.historyGap} /></div>
		</div>
	</section>

	{/if}
	<section class="section">
		<header><h2>{tr("Wszystko o maszynie")}</h2><Help text="Pełne dane z maszyny, odświeżane co minutę. Prędkości (dysk, sieć, rdzenie) to pomiar z jednej sekundy w chwili sprawdzenia." /></header>

		{#if modern()}
			<MachineTiles host={h} report={r} limits={data.limits} {adv} {fresh} {uptime} {rate} {mhz}/>
		{:else}
		<div class="grid">
			<div class="card small info">
				<h3>{tr("Komputer i system")}</h3>
				{#if s.machine?.product || s.machine?.version}<p><b>{tr([s.machine.vendor, s.machine.version || s.machine.product].filter(Boolean).join(' '))}</b>{#if adv && s.machine.product}{tr(' ')}({tr(s.machine.product)}){/if}</p>{/if}
				<p>{tr(s.os)} {tr("· jądro")} {tr(s.kernel)}</p>
				<p>{tr("Nazwa:")} {tr(s.hostname)}{#if s.system?.bootTime}{tr(' ')}{tr("· włączony")} {tr(when(s.system.bootTime))}{/if}</p>
				{#if s.system}<p>{tr("Procesy:")} {tr(s.system.procs)} {tr("· zalogowani:")} {tr(s.system.users)}{#if s.system.failedUnits != null}{tr(' ')}{tr("· usługi z błędem:")} {tr(s.system.failedUnits)}{/if}</p>
				<p>{tr("Aktualizacje systemu:")} {tr(s.system.updates == null ? 'nie wiadomo' : s.system.updates ? `${s.system.updates} (w tym bezpieczeństwa: ${s.system.securityUpdates ?? 0})` : 'brak')}{#if s.system.rebootRequired}{tr(' ')}· <b>{tr("wymaga ponownego uruchomienia")}</b>{/if}</p>{/if}
				{#if s.machine?.bios && adv}<p>{tr("BIOS")} {tr(s.machine.bios)}</p>{/if}
				<p class="mute">{tr("Agent w wersji")} {tr(s.agent)} {tr("· połączenie:")} {tr(h.target)}</p>
			</div>
			<div class="card small info">
				<h3>{tr("Procesor")}</h3>
				<p><b>{tr(s.cpuModel)}</b></p>
				<p>{tr(s.cores)} {tr("rdzenie")}{#if s.cpuMhz}{tr(' ')}{tr("· teraz")} {tr(mhz(s.cpuMhz))}{/if}{#if s.cpuMaxMhz}{tr(' ')}{tr("· maks.")} {tr(mhz(s.cpuMaxMhz))}{/if}{#if s.governor && adv}{tr(' ')}{tr("· tryb")} {tr(s.governor)}{/if}</p>
				<p>{tr("Obciążenie (1 / 5 / 15 min):")} {tr(s.load.join(' / '))}</p>
				{#if coresNow.length}
					<div class="cores">{#each coresNow as c, i}<div class="core" title={tr(`Rdzeń ${i + 1}: ${c}%`)}><span class="bar"><span style="width: {c}%"></span></span><span class="mute xs num">{tr(i + 1)}: {tr(c)}%</span></div>{/each}</div>
				{/if}
				{#if s.temps?.length}<p>{tr("Czujniki:")} {tr(s.temps.map((/** @type {any} */ t) => `${t.label || t.chip} ${Math.round(t.c)}°C`).join(' · '))}</p>{/if}
				{#if s.fans?.length}<p>{tr("Wentylator:")} {tr(s.fans.join(', '))} {tr("obr./min")}</p>{/if}
			</div>
			<div class="card small info">
				<h3>{tr("Grafika")}</h3>
				{#each s.gpus ?? [] as g}
					<p><b>{tr(gpuName(g))}</b>{#if adv}{tr(' ')}({tr(g.driver)}){/if}</p>
					<p>{tr("Praca:")} {tr(g.busy == null ? 'nie wiadomo' : `${g.busy}%`)}{#if g.mhz}{tr(' ')}{tr("· taktowanie")} {tr(mhz(g.mhz))}{#if g.maxMhz}{tr(' ')}{tr("z")} {tr(mhz(g.maxMhz))}{/if}{/if}{#if g.temp != null}{tr(' ')}· {tr(g.temp)}{tr("°C")}{/if}</p>
					{#if g.vramTotal}<p>{tr("Pamięć karty:")} {tr(bytes(g.vramUsed))} {tr("z")} {tr(bytes(g.vramTotal))}</p>{/if}
				{:else}
					<p class="mute">{tr((s.agent ?? 0) < 2 ? 'Starszy agent nie podaje karty graficznej. Uruchom „npm run host-setup”.' : 'Maszyna nie pokazuje karty graficznej.')}</p>
				{/each}
			</div>
			<div class="card small info">
				<h3>{tr("Pamięć")}</h3>
				<p>{tr("Zajęte")} {tr(bytes(s.mem.total - s.mem.available))} {tr("z")} {tr(bytes(s.mem.total))} ({tr(r.mem)}{tr("%) · wolne dla programów")} {tr(bytes(s.mem.available))}</p>
				{#if s.memDetail}<p>{tr("Pamięć podręczna plików:")} {tr(bytes(s.memDetail.cached + s.memDetail.buffers))}{#if adv}{tr(' ')}{tr("· współdzielona")} {tr(bytes(s.memDetail.shared))}{/if}</p>{/if}
				<p>{tr("Plik wymiany:")} {tr(s.mem.swapTotal ? `${bytes(s.mem.swapTotal - s.mem.swapFree)} z ${bytes(s.mem.swapTotal)}` : 'brak')}</p>
			</div>
			<div class="card small info">
				<h3>{tr("Dyski")}</h3>
				{#each s.drives ?? [] as d}
					<p><b>{tr(d.name)}</b>{#if d.model}{tr(' ')}{tr(d.model)}{/if} · {tr(d.ssd ? 'SSD' : 'HDD')} · {tr(bytes(d.size))} {tr("· odczyt")} {tr(rate(d.readBps))} {tr("· zapis")} {tr(rate(d.writeBps))}</p>
				{/each}
				{#each r.disks as d}<p>{tr(d.mount)}{tr(": wolne")} {tr(bytes(d.avail))} {tr("z")} {tr(bytes(d.used + d.avail))} ({tr(d.pct)}{tr("% zajęte)")}{#if adv}{tr(' ')}· {tr(d.path)}{/if}</p>{/each}
			</div>
			<div class="card small info">
				<h3>{tr("Sieć")}</h3>
				{#each ifaces as i}
					<p><b>{tr(i.name)}</b> {tr(i.wifi ? '(Wi‑Fi)' : /^wg/.test(i.name) ? '(WireGuard)' : '')} · {tr(i.state === 'up' ? 'połączona' : i.state === 'unknown' ? 'aktywna' : 'rozłączona')}{#if i.ip}{tr(' ')}· {tr(i.ip)}{/if}{#if i.mbit}{tr(' ')}{tr("· łącze")} {tr(i.mbit)} {tr("Mb/s")}{/if} · ↑ {tr(rate(i.txBps))} ↓ {tr(rate(i.rxBps))}</p>
				{:else}
					<p class="mute">{tr("Starszy agent nie podaje kart sieciowych.")}</p>
				{/each}
			</div>
			{#if s.power?.batteries?.length}
				<div class="card small info">
					<h3>{tr("Zasilanie")}</h3>
					<p>{tr(s.power.ac === false ? 'Na baterii' : 'Na zasilaczu')} {tr("· bateria")} {tr(s.power.batteries[0].percent)}% ({tr(s.power.batteries[0].status)})</p>
					{#if s.batteryHealth?.percent != null}<p>{tr("Stan baterii:")} {tr(s.batteryHealth.percent)}{tr("% pierwotnej pojemności")}{#if s.batteryHealth.cycles}{tr(' ')}· {tr(s.batteryHealth.cycles)} {tr("cykli ładowania")}{/if}</p>{/if}
				</div>
			{/if}
			{#if s.top}
				<div class="card small info">
					<h3>{tr("Programy, które zużywają najwięcej")} <Help text="Procesor: średnio od uruchomienia programu. Pamięć: ile RAM zajmuje teraz." /></h3>
					<table class="top">
						<thead><tr><th>{tr("Procesor")}</th><th></th><th>{tr("Pamięć")}</th><th></th></tr></thead>
						<tbody>
							{#each s.top.cpu.slice(0, 5) as p, i}
								<tr><td>{tr(p.name)}{#if adv}{tr(' ')}<span class="mute">({tr(p.pid)})</span>{/if}</td><td>{tr(p.cpu)}%</td><td>{tr(s.top.mem[i]?.name ?? '')}</td><td>{tr(s.top.mem[i] ? bytes(s.top.mem[i].rss) : '')}</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</div>
		{/if}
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
	.fact { display: flex; flex-direction: column; gap: 6px; min-height: 150px; }
	.lab { display: flex; align-items: center; gap: 6px; color: var(--ink-3); font-size: var(--t-sm); font-weight: 500; }
	.v { display: flex; align-items: center; gap: 6px; font-size: var(--t-num); font-weight: 700; letter-spacing: -0.02em; line-height: 1.15; }
	.note { font-size: var(--t-xs); color: var(--ink-3); }
	.grid-4 :global(.spark.mini) { margin-top: auto; }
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
	.info p { margin: 4px 0; }
	.grid { margin-top: 0; }
	.cores { display: grid; grid-template-columns: repeat(auto-fill, minmax(90px, 1fr)); gap: 6px; margin: 6px 0; }
	.core .bar { height: 6px; margin-bottom: 2px; }
	.top td, .top th { padding: 4px 8px 4px 0; }
	.top td:nth-child(2), .top td:nth-child(4) { text-align: right; padding-right: 14px; white-space: nowrap; }
	@media (max-width: 640px) { .kv { grid-template-columns: 1fr; } .kv dd { margin-bottom: 6px; } }
</style>
