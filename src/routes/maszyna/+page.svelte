<script>
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import Spark from '#lib/components/Spark.svelte';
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
	let logBusy = $state(false);

	/** @param {number|null|undefined} sec */
	function uptime(sec) {
		if (sec == null) return '?';
		const d = Math.floor(sec / 86400);
		const hh = Math.floor((sec % 86400) / 3600);
		const mm = Math.floor((sec % 3600) / 60);
		return d ? `${d} d ${hh} h` : hh ? `${hh} h ${mm} min` : `${mm} min`;
	}
	const rate = (/** @type {number|null|undefined} */ v) => (v == null ? '?' : `${bytes(v)}/s`);
	const lvl = (/** @type {number|null} */ v, /** @type {number} */ warn, bad = 97) => (v == null ? 'info' : v >= bad ? 'bad' : v >= warn ? 'warn' : 'ok');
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
		<Verdict v={{ level: r.level, title: r.items[0].title, text: r.items[0].text }} />
		{#if r.items.length > 1}
			<ul class="items">
				{#each r.items.slice(1) as it}<li class="lvl-{it.level}"><span aria-hidden="true">{LEVEL_ICON[it.level]}</span> <b>{it.title}.</b> <span class="small">{it.text}</span></li>{/each}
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
		<header><h2>Teraz</h2></header>
		<div class="tiles">
			<div class="card tile lvl-{lvl(s.cpu, data.limits.cpu, 101)}">
				<span class="k">Procesor <Help text="Jak bardzo procesor jest zajęty (średnio ze wszystkich rdzeni). Dużo przy transkodowaniu filmów i przy aktualizacji to normalne." /></span>
				<b class="v">{Math.round(s.cpu)}%</b>
				<span class="small mute">{s.cores} {s.cores === 1 ? 'rdzeń' : 'rdzenie'}{#if adv} · obciążenie {s.load.join(' / ')}{/if}</span>
			</div>
			<div class="card tile lvl-{lvl(r.mem, data.limits.mem)}">
				<span class="k">Pamięć RAM <Help text="Ile pamięci zajmują programy. Gdy jest jej za mało, maszyna zaczyna używać dysku (plik wymiany) i bardzo zwalnia." /></span>
				<b class="v">{r.mem}%</b>
				<span class="small mute">{bytes(s.mem.total - s.mem.available)} z {bytes(s.mem.total)}{#if s.mem.swapTotal && (adv || r.swap > 10)} · wymiana {r.swap}%{/if}</span>
			</div>
			{#each r.disks as d}
				<div class="card tile lvl-{lvl(d.pct, data.limits.disk)}">
					<span class="k">Dysk {d.mount === '/' ? 'systemowy' : d.mount} <Help text="Zajęte miejsce na dysku. Na nim są filmy, baza danych serwera i system. Powyżej 90% warto zrobić miejsce." /></span>
					<b class="v">{d.pct}%</b>
					<span class="small mute">wolne {bytes(d.avail)} z {bytes(d.used + d.avail)}</span>
					<span class="bar" style="--p: {d.pct}%"></span>
				</div>
			{/each}
			<div class="card tile lvl-{r.temp == null ? 'info' : lvl(r.temp, data.limits.temp, data.limits.tempBad)}">
				<span class="k">Temperatura <Help text="Temperatura procesora. Do ok. 80°C jest dobrze. Powyżej 90°C laptop zwalnia, żeby się nie przegrzać." /></span>
				<b class="v">{r.temp == null ? '–' : `${Math.round(r.temp)}°C`}</b>
				<span class="small mute">{r.temp == null ? 'maszyna nie podaje temperatury' : 'procesor'}{#if s.fans?.length} · wentylator {s.fans[0]} obr./min{/if}</span>
			</div>
			<div class="card tile lvl-ok">
				<span class="k">Działa od <Help text="Ile czasu minęło od ostatniego włączenia maszyny." /></span>
				<b class="v">{uptime(s.uptime)}</b>
				<span class="small mute">{s.power?.batteries?.length ? (s.power.ac === false ? `na baterii ${s.power.batteries[0].percent}%` : `zasilacz, bateria ${s.power.batteries[0].percent}%`) : 'bez przerwy'}</span>
			</div>
			<div class="card tile lvl-info">
				<span class="k">Sieć <Help text="Ile danych maszyna teraz wysyła (np. filmy do aplikacji) i pobiera. Średnia z ostatniej minuty." /></span>
				<b class="v">↑ {rate(last?.tx)}</b>
				<span class="small mute">↓ {rate(last?.rx)}</span>
			</div>
		</div>
	</section>

	<section class="section">
		<header><h2>Serwer LisekMovie</h2><Help text="Program serwera, z którym łączą się aplikacje. „Działa” znaczy, że proces jest uruchomiony. Czy odpowiada aplikacjom, widać w zakładce Serwer." /></header>
		<div class="card svc">
			<p>
				{#if s.service.running}<span class="pill lvl-ok">działa</span>{:else}<span class="pill lvl-bad">nie działa</span>{/if}
				{#if s.service.seconds != null} od {uptime(s.service.seconds)}{/if}
				{#if s.service.rss != null} · zajmuje {bytes(s.service.rss)} RAM{/if}
				{#if s.service.cpu != null && adv} · CPU {s.service.cpu}% (średnio){/if}
			</p>
			{#if s.code?.commit}<p class="small mute">Wersja kodu: {s.code.subject} ({adv ? s.code.commit + ', ' : ''}{ago(s.code.date)})</p>{/if}
			<p class="small mute">Ostatnia aktualizacja z panelu: {UPD[s.update.state] ?? s.update.state}{#if s.update.state === 'done'}{' '}{ago(new Date(s.update.finished * 1000).toISOString())}, {s.update.exit === 0 ? 'udana' : `błąd (kod ${s.update.exit})`}{/if}</p>
			{#if adv}<p class="small mute">Usługa: {s.service.name} ({s.service.manager === 'none' ? 'bez systemd' : `systemd, ${s.service.manager}`}{#if s.service.pid}, PID {s.service.pid}{/if})</p>{/if}

			{#if form?.actError}<p class="err">{form.actError}</p>{/if}
			{#if form?.actOk}<p class="okmsg">{form.actOk}</p>{/if}
			{#if data.actionsEnabled}
				<div class="acts">
					{#each data.actions as a}
						<Confirm action="?/act" label={a.label} text={a.confirm} fields={{ action: a.key }} danger disabled={(a.key === 'update' && s.update.state === 'running') || (a.key === 'restart' && !s.service.canRestart)} />
					{/each}
				</div>
				{#if !s.service.canRestart}<p class="small mute">Restart jest niedostępny: agent nie ma uprawnienia do restartu usługi. Jak to włączyć: docs/HOST-MONITOR.md, „Restart”.</p>{/if}
			{:else}
				<p class="small mute">Restart i aktualizacja są wyłączone. Włącza je PANEL_ACTIONS=1 w pliku .env.</p>
			{/if}
			<div class="acts">
				{#each [['logs', 'Dziennik serwera'], ['update-log', 'Dziennik aktualizacji']] as [which, label]}
					<form method="POST" action="?/log" use:enhance={() => { logBusy = true; return async ({ update }) => { await update({ reset: false, invalidateAll: false }); logBusy = false; }; }}>
						<input type="hidden" name="which" value={which} /><button disabled={logBusy}>{label}</button>
					</form>
				{/each}
			</div>
			{#if form?.logError}<p class="err">{form.logError}</p>{/if}
			{#if form?.log}<pre class="log">{form.log.text || '(pusto)'}</pre>{/if}
		</div>
	</section>

	<section class="section">
		<header><h2>Ostatnie 24 godziny</h2><Help text="Średnie z 5 minut. Panel zbiera je tylko wtedy, gdy jest włączony, więc przerwy na wykresie to czas, gdy panel albo maszyna były wyłączone. Najedź na wykres, żeby zobaczyć wartość." /></header>
		<div class="grid">
			<div class="card"><h3>Procesor</h3><Spark points={series('cpu')} max={100} unit="%" label="Procesor" /></div>
			<div class="card"><h3>Pamięć RAM</h3><Spark points={series('mem')} max={100} unit="%" label="Pamięć RAM" limit={data.limits.mem} /></div>
			<div class="card"><h3>Temperatura</h3><Spark points={series('temp')} max={100} unit="°C" label="Temperatura" limit={data.limits.temp} /></div>
			<div class="card"><h3>Wysyłanie (sieć)</h3><Spark points={series('tx')} label="Wysyłanie" fmt={(v) => `${bytes(v)}/s`} /></div>
		</div>
	</section>

	{#if adv}
		<section class="section">
			<header><h2>Szczegóły</h2></header>
			<div class="card small">
				<p>{s.hostname} · {s.os} · jądro {s.kernel}</p>
				<p>{s.cpuModel} · {s.cores} rdzenie</p>
				{#if s.temps?.length}<p>Czujniki: {s.temps.map((/** @type {any} */ t) => `${t.label || t.chip} ${t.c}°C`).join(' · ')}</p>{/if}
				<p>Agent w wersji {s.agent} · połączenie: {h.target}</p>
			</div>
		</section>
	{/if}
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
	.log { max-height: 420px; overflow: auto; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; padding: 10px; font-size: 12px; white-space: pre-wrap; word-break: break-word; }
	h3 { margin: 0; font-size: 15px; }
</style>
