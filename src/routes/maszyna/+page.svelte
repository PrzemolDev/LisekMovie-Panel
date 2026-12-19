<script>
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import Spark from '#lib/components/Spark.svelte';
	import LiveLog from '#lib/components/LiveLog.svelte';
	import CopyText from '#lib/components/CopyText.svelte';
	import { ago, bytes, LEVEL_ICON } from '#lib/format.js';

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
	const lvl = (/** @type {number|null} */ v, /** @type {number} */ warn, bad = 97) => (v == null ? 'info' : v >= bad ? 'bad' : v >= warn ? 'warn' : 'ok');
	const VENDOR = /** @type {Record<string, string>} */ ({ '0x8086': 'Intel (zintegrowana)', '0x1002': 'AMD', '0x10de': 'NVIDIA' });
	const gpuName = (/** @type {any} */ g) => g.name || VENDOR[g.vendor] || g.driver || 'karta graficzna';
	const mhz = (/** @type {number|null|undefined} */ v) => (v == null ? '?' : v >= 1000 ? `${(v / 1000).toFixed(1).replace('.', ',')} GHz` : `${v} MHz`);
	const when = (/** @type {number} */ sec) => new Date(sec * 1000).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' });
	const ifaces = $derived((s?.ifaces ?? []).filter((/** @type {any} */ i) => adv || i.state === 'up' || i.ip));
	const UPD = /** @type {Record<string, string>} */ ({ never: 'jeszcze nie uruchamiana z panelu', running: 'trwa', done: 'zakończona', lost: 'przerwana (np. maszyna się wyłączyła)' });
</script>

<svelte:head><title>Maszyna · LisekMovie Panel</title></svelte:head>

<section class="section">
	<header>
		<h1>Maszyna serwera</h1>
		<Help text="Komputer, na którym działa serwer LisekMovie (laptop kolegi). Panel łączy się z nim raz na minutę przez SSH, specjalnym kluczem, który pozwala tylko odczytać stan maszyny, zrestartować serwer i uruchomić jego aktualizację. Hasła panel nie zna i nie zapisuje." />
	</header>
	{#if !h.configured}
		<div class="card">
			<p><b>Maszyna nie jest jeszcze podłączona do panelu.</b></p>
			<ol class="small">
				<li>Upewnij się, że na tym komputerze działa WireGuard (maszyna jest widoczna tylko przez niego).</li>
				<li>W pliku <code>.env</code> panelu wpisz <code>LISEK_HOST_SSH=użytkownik@adres</code>, np. <code>LISEK_HOST_SSH=lemon@192.168.1.20</code>.</li>
				<li>W folderze panelu uruchom <code>npm run host-setup</code>. Raz zapyta o hasło do maszyny (wpisujesz je tylko tam, panel go nie zapisuje).</li>
				<li>Uruchom panel ponownie.</li>
			</ol>
			<p class="small mute">Szczegóły i jak to cofnąć: <code>docs/HOST-MONITOR.md</code>.</p>
		</div>
	{:else}
		<Verdict v={{ level: r.level === 'ok' ? r.items[0].level : r.level, title: r.items[0].title, text: r.items[0].text }} />
		{#if r.items[0].href}<p><a class="fix" href={r.items[0].href}>{r.items[0].fixLabel ?? 'Napraw'} →</a></p>{/if}
		{#if r.items.length > 1}
			<ul class="items">
				{#each r.items.slice(1) as it}<li class="lvl-{it.level}"><span aria-hidden="true">{LEVEL_ICON[it.level]}</span> <b>{it.title}.</b> <span class="small">{it.text}</span>{#if it.href}{' '}<a class="fix" href={it.href}>{it.fixLabel ?? 'Napraw'} →</a>{/if}</li>{/each}
			</ul>
		{/if}
		<div class="small mute meta">
			<span>{h.name || s?.hostname || h.target}{#if h.checkedAt}{' · '}sprawdzono {ago(h.checkedAt)}{/if}</span>
			<form method="POST" action="?/check" use:enhance={() => { checking = true; return async ({ update }) => { await update(); checking = false; }; }}><button class="ghost" disabled={checking}>{checking ? 'Sprawdzam…' : 'Sprawdź teraz'}</button></form>
		</div>
	{/if}
</section>

{#if h.configured && s}
	<section class="section">
		<header><h2>Teraz</h2>
			{#if fresh}<span class="livebadge small"><span class="pulse"></span>na żywo, co sekundę</span>{:else if lvErr}<span class="small mute">{lvErr}</span>{:else}<span class="small mute">łączę na żywo…</span>{/if}
		</header>
		<div class="tiles">
			<div class="card tile lvl-{lvl(cpuNow, data.limits.cpu, 101)}">
				<span class="k">Procesor <Help text="Jak bardzo procesor jest zajęty (średnio ze wszystkich rdzeni). Dużo przy transkodowaniu filmów i przy aktualizacji to normalne." /></span>
				<b class="v">{Math.round(cpuNow)}%</b>
				<span class="small mute">{s.cores} {s.cores === 1 ? 'rdzeń' : 'rdzenie'}{#if s.cpuMhz}{' '}· {mhz(s.cpuMhz)}{/if}{#if adv}{' '}· obciążenie {s.load.join(' / ')}{/if}</span>
				<Spark mini points={lvSeries((x) => x.cpu)} max={100} label="Procesor" />
			</div>
			<div class="card tile lvl-{lvl(memNow, data.limits.mem)}">
				<span class="k">Pamięć RAM <Help text="Ile pamięci zajmują programy. Gdy jest jej za mało, maszyna zaczyna używać dysku (plik wymiany) i bardzo zwalnia." /></span>
				<b class="v">{memNow}%</b>
				<span class="small mute">{bytes(memUsed)} z {bytes(s.mem.total)}{#if s.mem.swapTotal && (adv || r.swap > 10)}{' '}· wymiana {r.swap}%{/if}</span>
			</div>
			{#each r.disks as d}
				<div class="card tile lvl-{lvl(d.pct, data.limits.disk)}">
					<span class="k">Dysk {d.mount === '/' ? 'systemowy' : d.mount} <Help text="Zajęte miejsce na dysku. Na nim są filmy, baza danych serwera i system. Powyżej 90% warto zrobić miejsce." /></span>
					<b class="v">{d.pct}%</b>
					<span class="small mute">wolne {bytes(d.avail)} z {bytes(d.used + d.avail)}</span>
					<span class="bar" style="--p: {d.pct}%"></span>
				</div>
			{/each}
			<div class="card tile lvl-{tempNow == null ? 'info' : lvl(tempNow, data.limits.temp, data.limits.tempBad)}">
				<span class="k">Temperatura <Help text="Temperatura procesora. Do ok. 80°C jest dobrze. Powyżej 90°C laptop zwalnia, żeby się nie przegrzać." /></span>
				<b class="v">{tempNow == null ? '–' : `${Math.round(tempNow)}°C`}</b>
				<span class="small mute">{tempNow == null ? 'maszyna nie podaje temperatury' : 'procesor'}{#if fanNow != null}{' '}· wentylator {fanNow} obr./min{/if}</span>
			</div>
			<div class="card tile lvl-ok">
				<span class="k">Działa od <Help text="Ile czasu minęło od ostatniego włączenia maszyny." /></span>
				<b class="v">{uptime(s.uptime)}</b>
				<span class="small mute">{s.power?.batteries?.length ? (s.power.ac === false ? `na baterii ${s.power.batteries[0].percent}%` : `zasilacz, bateria ${s.power.batteries[0].percent}%`) : 'bez przerwy'}</span>
			</div>
			{#each s.gpus ?? [] as g0, gi}
				{@const g = gi === 0 && fresh && fresh.gpu != null ? { ...g0, busy: fresh.gpu, mhz: fresh.gpuMhz ?? g0.mhz } : g0}
				<div class="card tile lvl-{g.busy == null ? 'info' : lvl(g.busy, 95, 101)}">
					<span class="k">Grafika (GPU) <Help text="Karta graficzna. Serwer może jej używać do szybszego transkodowania filmów (sprzętowo, np. Intel Quick Sync). Procent to czas, przez który karta pracowała w ostatniej sekundzie." /></span>
					<b class="v">{g.busy == null ? '–' : `${g.busy}%`}</b>
					<span class="small mute">{gpuName(g)}{#if g.mhz}{' '}· {mhz(g.mhz)}{#if g.maxMhz}{' '}z {mhz(g.maxMhz)}{/if}{/if}{#if g.temp != null}{' '}· {g.temp}°C{/if}{#if g.vramTotal}{' '}· pamięć {bytes(g.vramUsed)} z {bytes(g.vramTotal)}{/if}</span>
					{#if gi === 0}<Spark mini points={lvSeries((x) => x.gpu)} max={100} label="Grafika" />{/if}
				</div>
			{/each}
			{#if s.system?.clients != null}
				<div class="card tile lvl-info">
					<span class="k">Połączenia z serwerem <Help text="Ile otwartych połączeń mają teraz aplikacje z serwerem LisekMovie (port {s.system.port}). Jedno oglądanie to zwykle 1–3 połączenia." /></span>
					<b class="v">{s.system.clients}</b>
					<span class="small mute">port {s.system.port}</span>
				</div>
			{/if}
			<div class="card tile lvl-info">
				<span class="k">Sieć <Help text="Ile danych maszyna teraz wysyła (np. filmy do aplikacji) i pobiera. Na żywo: pomiar z ostatniej sekundy." /></span>
				<b class="v">↑ {rate(fresh ? fresh.tx : last?.tx)}</b>
				<span class="small mute">↓ {rate(fresh ? fresh.rx : last?.rx)}{#if fresh}{' '}· dysk: odczyt {rate(fresh.read)}, zapis {rate(fresh.write)}{/if}</span>
				<Spark mini points={lvSeries((x) => x.tx)} label="Wysyłanie" />
			</div>
		</div>
	</section>

	<section class="section">
		<header><h2>Serwer LisekMovie</h2><Help text="Program serwera, z którym łączą się aplikacje. „Działa” znaczy, że proces jest uruchomiony. Czy odpowiada aplikacjom, widać w zakładce Serwer." /></header>
		<div class="card svc">
			<p>
				{#if s.service.running}<span class="pill lvl-ok">działa</span>{:else}<span class="pill lvl-bad">nie działa</span>{/if}
				{#if s.service.seconds != null}{' '}od {uptime(s.service.seconds)}{/if}
				{#if s.service.rss != null}{' '}· zajmuje {bytes(s.service.rss)} RAM{/if}
				{#if s.service.cpu != null && adv}{' '}· CPU {s.service.cpu}% (średnio){/if}
			</p>
			{#if s.code?.commit}<p class="small mute">Wersja kodu: {s.code.subject} ({adv ? s.code.commit + ', ' : ''}{ago(s.code.date)})</p>{/if}
			<p class="small mute">Ostatnia aktualizacja z panelu: {UPD[s.update.state] ?? s.update.state}{#if s.update.state === 'done'}{' '}{ago(new Date(s.update.finished * 1000).toISOString())}, {s.update.exit === 0 ? 'udana' : `błąd (kod ${s.update.exit})`}{/if}</p>
			{#if adv}<p class="small mute">Usługa: {s.service.name} ({s.service.manager === 'none' ? 'bez systemd' : `systemd, ${s.service.manager}`}{#if s.service.pid}, PID {s.service.pid}{/if})</p>{/if}

			{#if data.diagnosis}
				<div class="diag lvl-warn" id="aktualizacja">
					<p><b>Dlaczego ostatnia aktualizacja się nie udała: {data.diagnosis.title}</b></p>
					<p class="small">{data.diagnosis.text}</p>
					<p class="small mute">Serwer dalej działa na poprzedniej wersji.</p>
					{#if data.diagnosis.lines.length}<pre class="log short">{data.diagnosis.lines.join('\n')}</pre>{/if}
					<div class="acts">
						{#if data.diagnosis.fix === 'cleanup'}<a class="btn" href="/maszyna/dysk">Zwolnij miejsce na dysku →</a>{/if}
						{#if data.diagnosis.fix === 'git-stash' && data.actionsEnabled}<Confirm action="?/stash" label="Odłóż lokalne zmiany" text="Panel zapisze zmiany zrobione ręcznie na maszynie w schowku gita (git stash). Nic nie ginie: da się je przywrócić. Potem uruchom aktualizację jeszcze raz." />{/if}
						<CopyText text={`Aktualizacja serwera LisekMovie na maszynie nie udała się (${data.diagnosis.title}). Końcówka logu:\n\n${data.diagnosis.tail}`} label="Skopiuj dla Claude’a" />
					</div>
					{#if adv}<details><summary class="small">Ostatnie 40 linii logu</summary><pre class="log">{data.diagnosis.tail}</pre></details>{/if}
				</div>
			{/if}
			{#if form?.actError}<p class="err">{form.actError}</p>{/if}
			{#if form?.actOk}<p class="okmsg">{form.actOk}</p>{/if}
			{#if data.actionsEnabled}
				<div class="acts">
					{#each data.actions.filter((/** @type {any} */ a) => (a.key === 'server-start' ? !s.service.running : a.key === 'server-stop' ? s.service.running && s.rootHelper : a.key === 'update-lowmem' ? adv || data.diagnosis?.fix === 'lowmem' : true)) as a}
						<Confirm action="?/act" label={a.label} text={a.confirm} fields={{ action: a.key }} onDone={(res) => res?.type === 'success' && (logTab = a.key === 'update' ? 'update' : 'server')} danger disabled={(/update/.test(a.key) && s.update.state === 'running') || (a.key === 'restart' && !s.service.canRestart) || (a.key === 'server-start' && !s.rootHelper && !s.service.canRestart)} />
					{/each}
				</div>
				{#if !s.service.canRestart}<p class="small mute">Restart jest niedostępny: agent nie ma uprawnienia do restartu usługi. Jak to włączyć: docs/HOST-MONITOR.md, „Restart”.</p>{/if}
			{:else}
				<p class="small mute">Restart i aktualizacja są wyłączone. Włącza je PANEL_ACTIONS=1 w pliku .env.</p>
			{/if}
			<div class="acts tabs" role="tablist">
				{#each [['server', 'Dziennik serwera na żywo'], ['update', 'Dziennik aktualizacji na żywo']] as [k, label]}
					<button role="tab" aria-selected={logTab === k} class:on={logTab === k} onclick={() => (logTab = logTab === k ? null : /** @type {any} */ (k))}>{label}</button>
				{/each}
			</div>
			{#key logTab}{#if logTab}<LiveLog which={logTab} />{/if}{/key}
		</div>
	</section>

	<section class="section">
		<header><h2>Ostatnie 24 godziny</h2><Help text="Średnie z 5 minut. Panel zbiera je tylko wtedy, gdy jest włączony, więc przerwy na wykresie to czas, gdy panel albo maszyna były wyłączone. Najedź na wykres, żeby zobaczyć wartość." /></header>
		<div class="grid">
			<div class="card"><h3>Procesor</h3><Spark points={series('cpu')} max={100} unit="%" label="Procesor" /></div>
			<div class="card"><h3>Pamięć RAM</h3><Spark points={series('mem')} max={100} unit="%" label="Pamięć RAM" limit={data.limits.mem} /></div>
			<div class="card"><h3>Temperatura</h3><Spark points={series('temp')} max={100} unit="°C" label="Temperatura" limit={data.limits.temp} /></div>
			{#if s.gpus?.length}<div class="card"><h3>Grafika (GPU)</h3><Spark points={series('gpu')} max={100} unit="%" label="Grafika" /></div>{/if}
			<div class="card"><h3>Wysyłanie (sieć)</h3><Spark points={series('tx')} label="Wysyłanie" fmt={(v) => `${bytes(v)}/s`} /></div>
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
					<div class="cores">{#each coresNow as c, i}<div class="core" title="Rdzeń {i + 1}: {c}%"><span class="bar" style="--p: {c}%"></span><span class="mute">{i + 1}: {c}%</span></div>{/each}</div>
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
					<table>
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
	.items { list-style: none; padding: 0; margin: 10px 0 0; display: grid; gap: 6px; }
	.meta { margin-top: 8px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
	.meta form { display: inline; }
	.tiles { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr)); }
	.tile { display: grid; gap: 2px; border-left: 4px solid var(--c, var(--line)); position: relative; }
	.k { color: var(--mute); display: flex; gap: 4px; align-items: center; }
	.v { font-size: 28px; line-height: 1.2; }
	.bar { display: block; height: 6px; border-radius: 3px; background: var(--line); margin-top: 6px; overflow: hidden; }
	.bar::after { content: ''; display: block; height: 100%; width: var(--p); background: var(--c, var(--gold)); border-radius: 3px; }
	.svc p { margin: 4px 0; }
	.pill { display: inline-block; padding: 2px 10px; border-radius: 999px; font-weight: 600; background: color-mix(in srgb, var(--c) 18%, transparent); color: var(--c); }
	.acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-start; margin-top: 10px; }
	.okmsg { color: var(--ok); }
	.fix { font-weight: 600; color: var(--gold2); white-space: nowrap; }
	.diag { border: 1px solid color-mix(in srgb, var(--c) 55%, transparent); background: color-mix(in srgb, var(--c) 7%, transparent); border-radius: 12px; padding: 10px 14px; margin: 10px 0; }
	.diag p { margin: 4px 0; }
	.log.short { max-height: 200px; }
	.btn { display: inline-flex; align-items: center; padding: 8px 14px; border-radius: 10px; background: var(--gold); color: #1a1205; font-weight: 600; text-decoration: none; }
	.tabs button.on { border-color: var(--gold); color: var(--gold2); }
	.log { max-height: 420px; overflow: auto; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; padding: 10px; font-size: 12px; white-space: pre-wrap; word-break: break-word; }
	h3 { margin: 0; font-size: 15px; }
	.info p { margin: 4px 0; }
	.livebadge { display: inline-flex; align-items: center; gap: 6px; color: var(--ok); }
	.pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); animation: pulse 1s ease-in-out infinite; }
	@keyframes pulse { 50% { opacity: 0.3; } }
	@media (prefers-reduced-motion: reduce) { .pulse { animation: none; } }
	.info h3 { margin-bottom: 6px; display: flex; gap: 4px; align-items: center; }
	.cores { display: grid; grid-template-columns: repeat(auto-fill, minmax(90px, 1fr)); gap: 6px; margin: 6px 0; }
	.core .bar { margin: 0 0 2px; --c: var(--gold); }
	table { width: 100%; border-collapse: collapse; }
	th { text-align: left; color: var(--mute); font-weight: 500; }
	td, th { padding: 2px 6px 2px 0; }
	td:nth-child(2), td:nth-child(4) { text-align: right; padding-right: 14px; white-space: nowrap; }
</style>
