<script>
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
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
	const when = (/** @type {number} */ sec) => new Date(sec * 1000).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' });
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
</script>

<svelte:head><title>Maszyna · LisekMovie Panel</title></svelte:head>

<section class="section first">
	<header class="ph">
		<div>
			<h1>Maszyna serwera</h1>
			<p class="lede">Komputer, na którym działa serwer LisekMovie{#if h.configured}: {h.name || s?.hostname || h.target}{/if}.<Help text="Panel łączy się z nim przez SSH specjalnym kluczem, który pozwala tylko odczytać stan maszyny i wykonać kilka dozwolonych akcji (restart, aktualizacja, sprzątanie). Hasła panel nie zna i nie zapisuje." /></p>
		</div>
		{#if h.configured}
			<div class="row meta small">
				<span class="mute"><Icon name="clock" size={14} />{#if h.checkedAt}sprawdzono {ago(h.checkedAt)}{:else}jeszcze nie sprawdzono{/if}</span>
				<form method="POST" action="?/check" use:enhance={() => { checking = true; return async ({ update }) => { await update(); checking = false; }; }}><button disabled={checking}><Icon name={checking ? 'spinner' : 'refresh'} size={16} class={checking ? 'spin' : ''} />{checking ? 'Sprawdzam…' : 'Sprawdź teraz'}</button></form>
			</div>
		{/if}
	</header>
	{#if !h.configured}
		<div class="card empty">
			<span class="et" aria-hidden="true"><Icon name="cpu" size={28} /></span>
			<h2>Maszyna nie jest jeszcze podłączona</h2>
			<ol>
				<li>Upewnij się, że na tym komputerze działa WireGuard (maszyna jest widoczna tylko przez niego).</li>
				<li>W pliku <code>.env</code> panelu wpisz <code>LISEK_HOST_SSH=użytkownik@adres</code>, np. <code>LISEK_HOST_SSH=lisek@192.168.1.20</code>.</li>
				<li>W folderze panelu uruchom <code>npm run host-setup</code>. Raz zapyta o hasło do maszyny (wpisujesz je tylko tam, panel go nie zapisuje).</li>
				<li>Uruchom panel ponownie.</li>
			</ol>
			<p class="small mute">Szczegóły i jak to cofnąć: <code>docs/HOST-MONITOR.md</code>.</p>
		</div>
	{:else}
		<Verdict hero v={{ level: r.level === 'ok' ? r.items[0].level : r.level, title: r.items[0].title, text: r.items[0].text }}>
			{#if r.items[0].href}<a class="btn primary" href={r.items[0].href}>{r.items[0].fixLabel ?? 'Napraw'}<Icon name="chevron" size={16} /></a>{/if}
		</Verdict>
		{#if r.items.length > 1}
			<div class="alerts">
				{#each r.items.slice(1) as it}
					<Verdict compact v={{ level: it.level, title: it.title, text: it.text }}>
						{#if it.href}<a class="btn" href={it.href}>{it.fixLabel ?? 'Napraw'}<Icon name="chevron" size={16} /></a>{/if}
					</Verdict>
				{/each}
			</div>
		{/if}
		{#if s && h.checkedAt && !h.ok}<p class="stale small"><Icon name="clock" size={14} />Maszyna teraz nie odpowiada. Liczby niżej to ostatni znany stan sprzed {ago(h.checkedAt).replace(/ temu$/, '')}.</p>{/if}
	{/if}
</section>

{#if h.configured && s}
	<section class="section">
		<header><h2>Teraz</h2>
			{#if fresh}<span class="chip lvl-ok"><span class="pulse"></span>na żywo, co sekundę</span>{:else if lvErr}<span class="chip lvl-warn"><Icon name="warn" size={14} />{lvErr}</span>{:else}<span class="chip"><Icon name="spinner" size={14} class="spin" />łączę na żywo…</span>{/if}
		</header>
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
				help="Temperatura procesora. Do ok. {data.limits.temp}°C jest dobrze. Powyżej {data.limits.tempBad}°C laptop zwalnia, żeby się nie przegrzać."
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
				<span class="lab"><Icon name="power" size={15} />Działa od<Help text="Ile czasu minęło od ostatniego włączenia maszyny." /></span>
				<b class="v num">{uptime(s.uptime)}</b>
				<span class="note">{s.power?.batteries?.length ? (s.power.ac === false ? `na baterii ${s.power.batteries[0].percent}%` : `zasilacz, bateria ${s.power.batteries[0].percent}%`) : 'bez przerwy'}</span>
			</article>
			{#if s.system?.clients != null}
				<article class="card fact">
					<span class="lab"><Icon name="eye" size={15} />Połączenia z serwerem<Help text="Ile otwartych połączeń mają teraz aplikacje z serwerem LisekMovie (port {s.system.port}). Jedno oglądanie to zwykle 1–3 połączenia." /></span>
					<b class="v num">{s.system.clients}</b>
					<span class="note">{s.system.clients ? 'ktoś prawdopodobnie ogląda' : 'nikt teraz nie ogląda'}{adv ? ` · port ${s.system.port}` : ''}</span>
				</article>
			{/if}
			<article class="card fact">
				<span class="lab"><Icon name="network" size={15} />Sieć<Help text="Ile danych maszyna teraz wysyła (np. filmy do aplikacji) i pobiera. Na żywo: pomiar z ostatniej sekundy." /></span>
				<b class="v num"><Icon name="up" size={18} />{rate(fresh ? fresh.tx : last?.tx)}</b>
				<span class="note">pobiera {rate(fresh ? fresh.rx : last?.rx)}{#if fresh && adv}{' '}· dysk: odczyt {rate(fresh.read)}, zapis {rate(fresh.write)}{/if}</span>
				<Spark mini points={lvSeries((x) => x.tx)} label="Wysyłanie, ostatnia minuta" />
			</article>
		</div>
	</section>

	<section class="section">
		<header><h2>Serwer LisekMovie</h2><Help text="Program serwera, z którym łączą się aplikacje. „Działa” znaczy, że proces jest uruchomiony. Czy odpowiada aplikacjom, widać w zakładce Serwer." /></header>
		<div class="card svc">
			<div class="row">
				{#if s.service.running}<Status s="ok" text="działa" />{:else}<Status s="bad" text="nie działa" />{/if}
				<span class="small">
					{#if s.service.seconds != null}od {uptime(s.service.seconds)}{/if}
					{#if s.service.rss != null}{' '}· zajmuje {bytes(s.service.rss)} RAM{/if}
					{#if s.service.cpu != null && adv}{' '}· CPU {s.service.cpu}% (średnio){/if}
				</span>
			</div>
			<dl class="kv small">
				{#if s.code?.commit}<dt>Wersja kodu</dt><dd>{s.code.subject} <span class="mute">({adv ? s.code.commit + ', ' : ''}{ago(s.code.date)})</span></dd>{/if}
				<dt>Ostatnia aktualizacja z panelu</dt>
				<dd>{#if s.update.state === 'done'}{#if s.update.exit === 0}<Status s="ok" text="udana" />{:else}<Status s="bad" text="błąd (kod {s.update.exit})" />{/if}{' '}<span class="mute">{ago(new Date(s.update.finished * 1000).toISOString())}</span>{:else if s.update.state === 'running'}<Status s="run" text="trwa" />{:else}{UPD[s.update.state] ?? s.update.state}{/if}</dd>
				{#if adv}<dt>Usługa</dt><dd class="mono">{s.service.name} <span class="mute">({s.service.manager === 'none' ? 'bez systemd' : `systemd, ${s.service.manager}`}{#if s.service.pid}, PID {s.service.pid}{/if})</span></dd>{/if}
			</dl>

			{#if data.diagnosis}
				<div class="diag" id="aktualizacja">
					<Verdict compact v={{ level: 'warn', title: `Dlaczego ostatnia aktualizacja się nie udała: ${data.diagnosis.title}`, text: data.diagnosis.text, next: 'Serwer dalej działa na poprzedniej wersji.' }} />
					{#if data.diagnosis.lines.length}<pre class="log short">{data.diagnosis.lines.join('\n')}</pre>{/if}
					<div class="acts">
						{#if data.diagnosis.fix === 'cleanup'}<a class="btn primary" href="/maszyna/dysk"><Icon name="trash" size={16} />Zwolnij miejsce na dysku</a>{/if}
						{#if data.diagnosis.fix === 'git-stash' && data.actionsEnabled}<Confirm action="?/stash" icon="undo" label="Odłóż lokalne zmiany" text="Panel zapisze zmiany zrobione ręcznie na maszynie w schowku gita (git stash). Nic nie ginie: da się je przywrócić. Potem uruchom aktualizację jeszcze raz." />{/if}
						<CopyText text={`Aktualizacja serwera LisekMovie na maszynie nie udała się (${data.diagnosis.title}). Końcówka logu:\n\n${data.diagnosis.tail}`} label="Skopiuj dla Claude’a" />
					</div>
					{#if adv}<details><summary class="small">Ostatnie 40 linii logu</summary><pre class="log">{data.diagnosis.tail}</pre></details>{/if}
				</div>
			{/if}
			{#if form?.actError}<p class="err small"><Icon name="bad" size={14} />{form.actError}</p>{/if}
			{#if data.actionsEnabled}
				<div class="acts">
					{#each shownActions as a}
						<Confirm action="?/act" label={a.label} icon={a.icon} text={a.confirm} interrupts={a.interrupts} fields={{ action: a.key }} danger={!!a.interrupts && !a.key.startsWith('update')} primary={a.key === 'server-start'} blocked={blockedWhy(a.key)} onDone={(res) => res?.type === 'success' && (logTab = a.key.startsWith('update') ? 'update' : 'server')} />
					{/each}
				</div>
				<p class="xs mute legend"><Icon name="pause" size={13} />oznacza akcję, która przerywa oglądanie. Każda akcja najpierw pyta o potwierdzenie i trafia do dziennika aktywności.</p>
			{:else}
				<p class="small mute"><Icon name="lock" size={14} />Restart i aktualizacja są wyłączone. Włącza je PANEL_ACTIONS=1 w pliku .env.</p>
			{/if}
			<div class="seg" role="tablist" aria-label="Dziennik na żywo">
				{#each [['server', 'Dziennik serwera'], ['update', 'Dziennik aktualizacji']] as [k, label]}
					<button role="tab" aria-selected={logTab === k} class:on={logTab === k} onclick={() => (logTab = logTab === k ? null : /** @type {any} */ (k))}><Icon name="log" size={16} />{label}</button>
				{/each}
			</div>
			{#key logTab}{#if logTab}<LiveLog which={logTab} />{/if}{/key}
		</div>
	</section>

	<section class="section">
		<header><h2>{data.range === '24h' ? 'Ostatnie 24 godziny' : `Ostatnie ${data.ranges.find((/** @type {any} */ r) => r.key === data.range)?.label}`}</h2><Help text="Średnie z 5 minut (24 h), z 30 minut (7 dni), z godziny (30 dni) albo dłuższych okresów. Panel zapisuje je tylko wtedy, gdy jest włączony, więc przerwy na wykresie to czas, gdy panel albo maszyna były wyłączone. Dane z 10 minut panel trzyma 15 dni, godzinne ponad rok. Najedź na wykres, żeby zobaczyć wartość." />
			<nav class="ranges" aria-label="Zakres wykresów">
				{#each data.ranges as r}<a href="?zakres={r.key}" data-sveltekit-noscroll data-sveltekit-replacestate class:on={data.range === r.key} aria-current={data.range === r.key ? 'true' : undefined} title={r.has ? '' : 'Jeszcze za mało danych: panel zbiera je od niedawna.'}>{r.label}</a>{/each}
			</nav>
		</header>
		<div class="grid">
			<div class="card"><h3>Procesor</h3><Spark points={series('cpu')} max={100} unit="%" label="Procesor" gap={data.historyGap} /></div>
			<div class="card"><h3>Pamięć RAM</h3><Spark points={series('mem')} max={100} unit="%" label="Pamięć RAM" limit={data.limits.mem} gap={data.historyGap} /></div>
			<div class="card"><h3>Temperatura</h3><Spark points={series('temp')} max={100} unit="°C" label="Temperatura" limit={data.limits.temp} gap={data.historyGap} />{#if data.range !== '24h' && maxOf('tempMax') != null}<p class="small mute">Najwyżej w tym czasie: {Math.round(/** @type {number} */ (maxOf('tempMax')))}°C</p>{/if}</div>
			{#if s.gpus?.length}<div class="card"><h3>Grafika (GPU)</h3><Spark points={series('gpu')} max={100} unit="%" label="Grafika" gap={data.historyGap} /></div>{/if}
			{#if data.range !== '24h'}<div class="card"><h3>Najpełniejszy dysk</h3><Spark points={series('disk')} max={100} unit="%" label="Zajęcie dysku" limit={data.limits.disk} gap={data.historyGap} /></div>{/if}
			<div class="card"><h3>Wysyłanie (sieć)</h3><Spark points={series('tx')} label="Wysyłanie" fmt={(v) => `${bytes(v)}/s`} gap={data.historyGap} /></div>
		</div>
	</section>

	<section class="section">
		<header><h2>Wszystko o maszynie</h2><Help text="Pełne dane z maszyny, odświeżane co minutę. Prędkości (dysk, sieć, rdzenie) to pomiar z jednej sekundy w chwili sprawdzenia." /></header>
		<div class="grid">
			<div class="card small info">
				<h3>Komputer i system</h3>
				{#if s.machine?.product || s.machine?.version}<p><b>{[s.machine.vendor, s.machine.version || s.machine.product].filter(Boolean).join(' ')}</b>{#if adv && s.machine.product}{' '}({s.machine.product}){/if}</p>{/if}
				<p>{s.os} · jądro {s.kernel}</p>
				<p>Nazwa: {s.hostname}{#if s.system?.bootTime}{' '}· włączony {when(s.system.bootTime)}{/if}</p>
				{#if s.system}<p>Procesy: {s.system.procs} · zalogowani: {s.system.users}{#if s.system.failedUnits != null}{' '}· usługi z błędem: {s.system.failedUnits}{/if}</p>
				<p>Aktualizacje systemu: {s.system.updates == null ? 'nie wiadomo' : s.system.updates ? `${s.system.updates} (w tym bezpieczeństwa: ${s.system.securityUpdates ?? 0})` : 'brak'}{#if s.system.rebootRequired}{' '}· <b>wymaga ponownego uruchomienia</b>{/if}</p>{/if}
				{#if s.machine?.bios && adv}<p>BIOS {s.machine.bios}</p>{/if}
				<p class="mute">Agent w wersji {s.agent} · połączenie: {h.target}</p>
			</div>
			<div class="card small info">
				<h3>Procesor</h3>
				<p><b>{s.cpuModel}</b></p>
				<p>{s.cores} rdzenie{#if s.cpuMhz}{' '}· teraz {mhz(s.cpuMhz)}{/if}{#if s.cpuMaxMhz}{' '}· maks. {mhz(s.cpuMaxMhz)}{/if}{#if s.governor && adv}{' '}· tryb {s.governor}{/if}</p>
				<p>Obciążenie (1 / 5 / 15 min): {s.load.join(' / ')}</p>
				{#if coresNow.length}
					<div class="cores">{#each coresNow as c, i}<div class="core" title="Rdzeń {i + 1}: {c}%"><span class="bar"><span style="width: {c}%"></span></span><span class="mute xs num">{i + 1}: {c}%</span></div>{/each}</div>
				{/if}
				{#if s.temps?.length}<p>Czujniki: {s.temps.map((/** @type {any} */ t) => `${t.label || t.chip} ${Math.round(t.c)}°C`).join(' · ')}</p>{/if}
				{#if s.fans?.length}<p>Wentylator: {s.fans.join(', ')} obr./min</p>{/if}
			</div>
			<div class="card small info">
				<h3>Grafika</h3>
				{#each s.gpus ?? [] as g}
					<p><b>{gpuName(g)}</b>{#if adv}{' '}({g.driver}){/if}</p>
					<p>Praca: {g.busy == null ? 'nie wiadomo' : `${g.busy}%`}{#if g.mhz}{' '}· taktowanie {mhz(g.mhz)}{#if g.maxMhz}{' '}z {mhz(g.maxMhz)}{/if}{/if}{#if g.temp != null}{' '}· {g.temp}°C{/if}</p>
					{#if g.vramTotal}<p>Pamięć karty: {bytes(g.vramUsed)} z {bytes(g.vramTotal)}</p>{/if}
				{:else}
					<p class="mute">{(s.agent ?? 0) < 2 ? 'Starszy agent nie podaje karty graficznej. Uruchom „npm run host-setup”.' : 'Maszyna nie pokazuje karty graficznej.'}</p>
				{/each}
			</div>
			<div class="card small info">
				<h3>Pamięć</h3>
				<p>Zajęte {bytes(s.mem.total - s.mem.available)} z {bytes(s.mem.total)} ({r.mem}%) · wolne dla programów {bytes(s.mem.available)}</p>
				{#if s.memDetail}<p>Pamięć podręczna plików: {bytes(s.memDetail.cached + s.memDetail.buffers)}{#if adv}{' '}· współdzielona {bytes(s.memDetail.shared)}{/if}</p>{/if}
				<p>Plik wymiany: {s.mem.swapTotal ? `${bytes(s.mem.swapTotal - s.mem.swapFree)} z ${bytes(s.mem.swapTotal)}` : 'brak'}</p>
			</div>
			<div class="card small info">
				<h3>Dyski</h3>
				{#each s.drives ?? [] as d}
					<p><b>{d.name}</b>{#if d.model}{' '}{d.model}{/if} · {d.ssd ? 'SSD' : 'HDD'} · {bytes(d.size)} · odczyt {rate(d.readBps)} · zapis {rate(d.writeBps)}</p>
				{/each}
				{#each r.disks as d}<p>{d.mount}: wolne {bytes(d.avail)} z {bytes(d.used + d.avail)} ({d.pct}% zajęte){#if adv}{' '}· {d.path}{/if}</p>{/each}
			</div>
			<div class="card small info">
				<h3>Sieć</h3>
				{#each ifaces as i}
					<p><b>{i.name}</b> {i.wifi ? '(Wi‑Fi)' : /^wg/.test(i.name) ? '(WireGuard)' : ''} · {i.state === 'up' ? 'połączona' : i.state === 'unknown' ? 'aktywna' : 'rozłączona'}{#if i.ip}{' '}· {i.ip}{/if}{#if i.mbit}{' '}· łącze {i.mbit} Mb/s{/if} · ↑ {rate(i.txBps)} ↓ {rate(i.rxBps)}</p>
				{:else}
					<p class="mute">Starszy agent nie podaje kart sieciowych.</p>
				{/each}
			</div>
			{#if s.power?.batteries?.length}
				<div class="card small info">
					<h3>Zasilanie</h3>
					<p>{s.power.ac === false ? 'Na baterii' : 'Na zasilaczu'} · bateria {s.power.batteries[0].percent}% ({s.power.batteries[0].status})</p>
					{#if s.batteryHealth?.percent != null}<p>Stan baterii: {s.batteryHealth.percent}% pierwotnej pojemności{#if s.batteryHealth.cycles}{' '}· {s.batteryHealth.cycles} cykli ładowania{/if}</p>{/if}
				</div>
			{/if}
			{#if s.top}
				<div class="card small info">
					<h3>Programy, które zużywają najwięcej <Help text="Procesor: średnio od uruchomienia programu. Pamięć: ile RAM zajmuje teraz." /></h3>
					<table class="top">
						<thead><tr><th>Procesor</th><th></th><th>Pamięć</th><th></th></tr></thead>
						<tbody>
							{#each s.top.cpu.slice(0, 5) as p, i}
								<tr><td>{p.name}{#if adv}{' '}<span class="mute">({p.pid})</span>{/if}</td><td>{p.cpu}%</td><td>{s.top.mem[i]?.name ?? ''}</td><td>{s.top.mem[i] ? bytes(s.top.mem[i].rss) : ''}</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</div>
	</section>
{/if}

<style>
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
