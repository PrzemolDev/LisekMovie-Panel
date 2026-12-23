<script>
	import { useTr, dateLocale } from '#lib/i18n.js';
	import { bytes } from '#lib/format.js';
	import Icon from './Icon.svelte';
	import Help from './Help.svelte';

	/** pc: one of the owner's computers, which has no server services and lists its programs elsewhere.
	 * @type {{host:any, report:any, limits:any, adv:boolean, fresh:any, uptime:Function, rate:Function, mhz:Function, pc?:boolean}} */
	let { host, report, limits, adv, fresh, uptime, rate, mhz, pc = false } = $props();
	const tr = useTr();
	const s = $derived(host.status);
	const sys = $derived(s.system);
	const mem = $derived(fresh?.mem?.total ? fresh.mem : s.mem);
	const used = $derived(mem.total - mem.available);
	const cores = $derived(fresh?.cores ?? s.coreUse ?? []);
	const temp = $derived(fresh?.temp ?? report.temp);
	const fan = $derived(fresh?.fan ?? s.fans?.[0]);
	const batteryState = /** @type {Record<string, string>} */ ({
		Full: 'naładowana', Charging: 'ładuje się', Discharging: 'rozładowuje się',
		'Not charging': 'nie ładuje się', Unknown: 'nieznany stan'
	});
	const battery = $derived(s.power?.batteries?.[0]);
	const ifaces = $derived((s.ifaces ?? []).filter((/** @type {any} */ i) => (adv && !pc) || (pc ? i.state !== 'down' && i.ip && (adv || !i.virtual) : i.state === 'up' || i.ip)));
	const clamp = (/** @type {number} */ n) => Math.min(100, Math.max(0, n));
	const size = (/** @type {number} */ n) => n === 0 ? '0 B' : Number.isFinite(n) ? bytes(n) : '—';
	const tone = (/** @type {number} */ n, /** @type {number} */ warn, bad = 101) =>
		n >= bad ? 'bad' : n >= warn ? 'warn' : '';
</script>

{#snippet title(icon = 'server', label = '')}
	<h3><Icon name={icon} size={18}/>{tr(label)}</h3>
{/snippet}
{#snippet pair(label = '', value = /** @type {string|number|null} */ (null))}
	<div class="pair"><span>{tr(label)}</span><strong>{value ?? '—'}</strong></div>
{/snippet}
{#snippet bar(n = 0)}
	<div class="track" aria-hidden="true"><i style:width={clamp(n) + '%'}></i></div>
{/snippet}
{#snippet meter(n = /** @type {number|null} */ (null), warn = 100, caption = '')}
	<div class="meter {tone(n ?? 0, warn)}">
		<svg viewBox="0 0 64 64" aria-hidden="true">
			<circle cx="32" cy="32" r="28"/>
			{#if n != null}<circle class="fill" cx="32" cy="32" r="28" pathLength="100" stroke-dasharray="{clamp(n)} 100"/>{/if}
		</svg>
		<div><b>{n == null ? '—' : n + '%'}</b><span>{tr(caption)}</span></div>
	</div>
{/snippet}

<div class="hardware">
<div class="tiles" class:pc>
	<div class="card system">
		<div class="identity">
			<div class="logo"><Icon name="server" size={24}/></div>
			<div><h3>{[s.machine?.vendor, s.machine?.version || s.machine?.product].filter(Boolean).join(' ') || s.hostname}</h3>
			<span>{s.hostname} · {s.os}</span></div>
		</div>
		<div class="facts">
			<div>{tr('Czas pracy')}<strong>{uptime(s.uptime)}</strong></div>
			<div>{tr('Procesy')}<strong>{sys?.procs ?? '—'}</strong></div>
			{#if !pc}
				<div>{tr('Zalogowani')}<strong>{sys?.users ?? '—'}</strong></div>
				<div class:bad={sys?.failedUnits > 0}>{tr('Usługi z błędem')}<strong>{sys?.failedUnits ?? '—'}</strong></div>
			{/if}
		</div>
		{#if sys?.rebootRequired || sys?.securityUpdates > 0}
			<strong class="warn">{sys.rebootRequired ? tr('Wymaga ponownego uruchomienia') : tr('Aktualizacje bezpieczeństwa') + ' · ' + sys.securityUpdates}</strong>
		{/if}
		<details><summary>{tr('Szczegóły systemu')}</summary>
			{@render pair('Jądro', s.kernel)}
			{#if sys?.bootTime}{@render pair('Uruchomiono', new Date(sys.bootTime * 1000).toLocaleString(dateLocale()))}{/if}
			{#if !pc}
				{@render pair('Aktualizacje systemu', sys?.updates ?? tr('nie wiadomo'))}
				{@render pair('Aktualizacje bezpieczeństwa', sys?.securityUpdates)}
			{/if}
			{#if adv}
				{@render pair('Model', s.machine?.product)}
				{@render pair('BIOS', s.machine?.bios)}
			{/if}
			{#if !pc}
				{@render pair('Agent', s.agent)}
				{@render pair('Połączenie', host.target)}
			{/if}
		</details>
	</div>

	<div class="card">
		{@render title('cpu', 'Procesor')}
		{@render meter(fresh?.cpu ?? s.cpu, limits.cpu, s.cpuModel || 'CPU')}
		{@render pair('Taktowanie', [s.cpuMhz, s.cpuMaxMhz].filter(Boolean).map(n => mhz(n)).join(' / ') || '—')}
		{#if s.load}{@render pair('Obciążenie (1 / 5 / 15 min)', s.load.join(' / '))}{/if}
		{#if adv && s.governor}{@render pair('Tryb', s.governor)}{/if}
		{#if cores.length}
			<div class="cores">{#each cores as c, i}
				<div><span>#{i + 1} · {c}%</span>{@render bar(c)}</div>
			{/each}</div>
		{:else}{@render pair('Procesory logiczne', s.cores)}{/if}
	</div>
	<div class="card blue">
		{@render title('ram', 'Pamięć RAM')}
		{@render meter(mem.total ? Math.round(100 * used / mem.total) : null, limits.mem, size(used) + ' / ' + size(mem.total))}
		{@render pair('Dostępna pamięć', size(mem.available))}
		{#if s.memDetail}
			{@render pair('Pamięć podręczna', size(s.memDetail.cached + s.memDetail.buffers))}
			{#if adv}{@render pair('Współdzielona', size(s.memDetail.shared))}{/if}
		{/if}
		{@render pair('Plik wymiany', s.mem.swapTotal ? size(s.mem.swapTotal - s.mem.swapFree) + ' / ' + size(s.mem.swapTotal) : tr('brak'))}
	</div>
	<div class="card blue">
		{@render title('network', 'Sieć')}
		{#each ifaces as i}
			<div class="interface">
				<div class="line"><strong>{i.name} {i.wifi && !/wi-?fi/i.test(i.name) ? 'Wi-Fi' : /^wg/.test(i.name) || /WireGuard/.test(i.about ?? '') ? 'WireGuard' : ''}</strong>
					<span class:online={i.state === 'up' || (i.state === 'unknown' && (i.rxBps > 0 || i.txBps > 0))}>● {tr(i.state === 'up' ? 'połączona' : i.state === 'unknown' ? (i.rxBps > 0 || i.txBps > 0 ? 'wykryto ruch' : 'stan nieznany') : 'rozłączona')}</span></div>
				<div>{[i.ip, i.mbit ? i.mbit + ' Mb/s' : ''].filter(Boolean).join(' · ')}</div>
				<div class="rates"><Icon name="up" label={tr('Wysyłanie')} size={15}/>{rate(i.txBps)} <Icon name="down" label={tr('Pobieranie')} size={15}/>{rate(i.rxBps)}</div>
			</div>
		{:else}{tr('Brak danych')}{/each}
	</div>
	<div class="card mint">
		{@render title('fan', 'Chłodzenie')}
		<div class="thermal {tone(temp, limits.temp, limits.tempBad)}">
			<div class="line"><b>{temp == null ? '—' : Math.round(temp) + '°C'}</b>
			<strong>{temp == null ? tr('Brak danych') : temp >= limits.tempBad ? tr('Temperatura krytyczna') : temp >= limits.temp ? tr('Wysoka temperatura') : tr('Poniżej progu')}</strong></div>
			{#if temp != null}{@render bar(temp / 110 * 100)}{/if}
		</div>
		{#if pc && temp == null}<p class="why">{tr('Ten komputer nie podaje temperatury zwykłym programom. Pokaże ją np. aplikacja producenta.')}</p>{/if}
		{#if !pc || fan != null}{@render pair('Wentylator', fan == null ? '—' : [fan, ...(s.fans ?? []).slice(1)].join(', ') + ' ' + tr('obr./min'))}{/if}
		{@render pair('Próg ostrzegawczy', limits.temp + '°C')}
		{#if s.temps?.length}
			<details><summary>{tr('Czujniki')} ({s.temps.length})</summary>
				{#each s.temps as t}{@render pair(t.label || t.chip, t.c == null ? '—' : Math.round(t.c) + '°C')}{/each}
			</details>
		{/if}
	</div>
	{#if battery}
		<div class="card">
			{@render title('battery', 'Zasilanie')}
			<div class="line"><b>{battery.percent == null ? '—' : battery.percent + '%'}</b>
			<strong>{tr(s.power.ac == null ? 'Brak danych' : s.power.ac ? 'Na zasilaczu' : 'Na baterii')}</strong></div>
			{#if battery.percent != null}{@render bar(battery.percent)}{/if}
			{@render pair('Ładowanie', tr(batteryState[battery.status] ?? battery.status ?? '—'))}
			{#if s.batteryHealth?.percent != null}{@render pair('Kondycja baterii', s.batteryHealth.percent + '%')}{/if}
			{#if s.batteryHealth?.cycles != null}{@render pair('Cykle ładowania', s.batteryHealth.cycles)}{/if}
		</div>
	{/if}
	{#if s.top && !pc}
		<div class="card processes" class:wide={!battery}>
			<h3><Icon name="activity"/>{tr('Najbardziej obciążające procesy')} <Help text="Procesor: średnio od uruchomienia programu. Pamięć: ile RAM zajmuje teraz." /></h3>
			<div class="rank">
				{#each ['cpu', 'mem'] as key}
					<div>
						<h4>{tr(key === 'cpu' ? 'Procesor' : 'Pamięć RAM')}</h4>
						{#each (s.top[key] ?? []).slice(0, 5) as p}
							<div class="pair"><span>{p.name} {#if adv && p.pid}<small>({p.pid})</small>{/if}</span><strong>{key === 'cpu' ? p.cpu + '%' : size(p.rss)}</strong></div>
						{:else}{tr('Brak danych')}{/each}
					</div>
				{/each}
			</div>
		</div>
	{/if}
</div>
</div>

<style>
	.hardware { container-type:inline-size; }
	.tiles { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:14px; font-size:var(--t-sm); font-variant-numeric:tabular-nums; color:var(--ink-3); overflow-wrap:anywhere; }
	.card { --accent:var(--gold-ink); min-width:0; display:flex; flex-direction:column; gap:9px; padding:18px 20px; }
	.blue { --accent:var(--run-ink); }
	.mint { --accent:var(--ok-ink); }
	h3, .identity, .facts, .rates, .line, .meter, .pair, .system.card { display:flex; align-items:center; gap:10px; }
	h3, h4 { margin:0; font-size:var(--t-md); color:var(--ink); }
	h3 :global(svg), .rates :global(svg), .logo { color:var(--accent); }
	h4 { color:var(--gold-ink); font-size:var(--t-sm); margin-bottom:5px; }
	strong { font-weight:550; color:var(--ink); }
	b { font-size:28px; color:var(--ink); line-height:1.2; letter-spacing:-.03em; }
	.system.card { flex-flow:row wrap; gap:14px 28px; background:linear-gradient(105deg,var(--gold-soft),transparent 46%),var(--surface); }
	.system, .wide { grid-column:1/-1; }
	.identity { flex:1 1 270px; }
	.logo { background:var(--gold-soft); border-radius:var(--radius); display:grid; place-items:center; width:46px; height:46px; flex:none; }
	.facts { gap:22px; flex-wrap:wrap; }
	.facts strong { display:block; font-size:var(--t-lg); }
	.system details[open] { width:100%; }
	summary { cursor:pointer; padding:10px 0; color:var(--gold-ink); font-weight:550; }
	.pair, .line { justify-content:space-between; }
	.pair strong, .line strong:last-child { text-align:right; }
	.line { margin:4px 0; }
	.meter { gap:14px; margin:4px 0; }
	.meter b { display:block; margin-bottom:3px; }
	.meter svg { width:66px; flex:none; fill:none; stroke:var(--line-strong); stroke-width:5; transform:rotate(-90deg); }
	.fill { stroke:var(--accent); }
	.cores { display:grid; grid-template-columns:repeat(auto-fit,minmax(66px,1fr)); gap:8px; font-size:var(--t-xs); }
	.track { height:7px; background:var(--line-strong); border-radius:9px; overflow:hidden; }
	.track i { display:block; height:100%; background:var(--accent); border-radius:inherit; }
	.cores .track { margin-top:4px; height:4px; }
	.thermal .track { margin:10px 0; }
	.interface + .interface { border-top:1px solid var(--line); padding-top:9px; }
	.rates { gap:6px; margin-top:4px; color:var(--ink-2); flex-wrap:wrap; }
	.online { color:var(--ok-ink); }
	.warn { --accent:var(--warn-ink); }
	.bad { --accent:var(--bad-ink); }
	:is(.warn,.bad) b, :is(.warn,.bad) .line strong, .facts .bad strong, strong.warn { color:var(--accent); }
	.processes { grid-column:span 2; }
	.processes.wide { grid-column:1/-1; }
	.rank { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:24px; }
	.rank .pair { padding:4px 0; color:var(--ink-2); }
	.rank .pair + .pair { border-top:1px solid var(--line); }
	small { color:var(--ink-3); }
	.why { margin:0; }
	/* A computer has five tiles: the last row stretches, so no empty place is left. */
	.tiles.pc { display:flex; flex-wrap:wrap; }
	.pc > .card { flex:1 1 max(280px, 30%); }
	.pc > .system { flex-basis:100%; }
	@container (max-width:970px) {
		.tiles { grid-template-columns:repeat(2,minmax(0,1fr)); }
		.processes { grid-column:1/-1; }
	}
	@container (max-width:640px) {
		.tiles, .rank { grid-template-columns:1fr; }
		.card { padding:16px; }
		.facts { display:grid; grid-template-columns:1fr 1fr; width:100%; gap:10px; }
	}
</style>
