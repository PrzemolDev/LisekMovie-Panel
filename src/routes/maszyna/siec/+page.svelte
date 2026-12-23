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
	import { plural } from '#lib/format.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const adv = $derived(data.mode === 'advanced');
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const N = later(() => data.net);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const R = later(() => data.netRoot);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const S = later(() => data.sec);
	/** @type {any} */
	const net = $derived(/** @type {any} */ (N.value));
	/** @type {any} */
	const root = $derived(/** @type {any} */ (R.value));
	/** @type {any} */
	const sec = $derived(/** @type {any} */ (S.value));
	const noRoot = $derived(data.root ? null : data.root === null ? 'Panel czeka na pierwszą odpowiedź maszyny.' : 'Wymaga pomocnika administratora: npm run host-setup -- --root');

	// Interfaces that carry an address, without the loopback and the container bridges.
	const ifaces = $derived(
		(net?.addr ?? [])
			.filter((/** @type {any} */ i) => i.ifname !== 'lo' && !/^(docker|br-|veth|virbr)/.test(i.ifname) && (i.addr_info ?? []).some((/** @type {any} */ a) => a.scope === 'global'))
			.map((/** @type {any} */ i) => ({
				name: i.ifname,
				up: i.operstate === 'UP' || i.operstate === 'UNKNOWN',
				mac: i.address,
				kind: /^w/.test(i.ifname) ? 'Wi-Fi' : /^(e|en)/.test(i.ifname) ? 'kabel' : 'inne',
				v4: i.addr_info.filter((/** @type {any} */ a) => a.family === 'inet').map((/** @type {any} */ a) => a.local),
				v6: i.addr_info.filter((/** @type {any} */ a) => a.family === 'inet6' && a.scope === 'global').map((/** @type {any} */ a) => a.local)
			}))
	);
	const vpns = $derived((net?.wireguard ?? []).map((/** @type {string} */ v) => ({ kind: v.split(':')[0], name: v.split(':')[1] })));
	const vpnAddr = (/** @type {string} */ n) => (net?.addr ?? []).find((/** @type {any} */ i) => i.ifname === n)?.addr_info?.map((/** @type {any} */ a) => a.local).join(', ') ?? '';
	const gw = $derived(net?.route?.[0] ?? null);
	const dns = $derived(String(net?.dns ?? '').trim().split(/\s+/).filter(Boolean));
	const t = $derived(form?.netTest ?? null);
	const testV = $derived(
		!t
			? null
			: !t.dns
				? { level: 'bad', title: 'Brak internetu: nie działa tłumaczenie nazw (DNS)', text: 'Maszyna nie zamienia nazw stron na adresy. Sprawdź router i kabel / Wi-Fi.' }
				: !t.http
					? { level: 'bad', title: 'Brak internetu', text: 'Nazwy działają, ale żadna strona nie odpowiada. Sprawdź router.' }
					: { level: 'ok', title: 'Internet działa', text: `Odpowiedź po ${Math.round(t.latencyMs)} ms.${t.mbps != null ? ` Pobieranie: ${t.mbps.toFixed(1)} Mb/s.` : ''}`, next: 'Test mierzy pobieranie. Do oceny oglądania poza domem potrzebny jest pomiar wysyłania z serwera.' }
	);

	const ports = $derived(
		[...(root?.ports ?? [])]
			.filter((/** @type {any} */ p) => adv || !p.local || p.port === data.serverPort)
			.sort((/** @type {any} */ a, /** @type {any} */ b) => Number(a.local) - Number(b.local) || a.port - b.port)
	);
	const hidden = $derived((root?.ports ?? []).length - ports.length);
	const fw = $derived(
		/** @type {Record<string, string[]>} */ ({ 'ufw-on': ['ok', 'włączona (ufw)'], 'ufw-off': ['warn', 'wyłączona (ufw zainstalowany)'], nft: ['ok', 'reguły nftables'], none: ['warn', 'brak'] })[root?.firewall] ?? ['info', root?.firewall ?? '?']
	);
	const wol = $derived((root?.wol ?? []).filter((/** @type {any} */ w) => w.mac));

	const ssh = $derived(Object.fromEntries((sec?.sshd ?? []).map((/** @type {string} */ l) => l.split(' '))));
	const pwOn = $derived(ssh.passwordauthentication === 'yes');
	const todo = $derived(sec?.todo ?? []);
	/** "user pts/0 192.168.1.20 Fri Dec 19 10:01:02 2026 - ..." -> parts. @param {string} l */
	const login = (l) => {
		const m = l.match(/^(\S+)\s+(\S+)\s+(\S+)\s+(\w{3} \w{3} +\d+ [\d:]+ \d{4})(.*)$/);
		return m ? { user: m[1], tty: m[2], from: m[3], at: new Date(m[4]), rest: m[5].trim() } : { user: l, tty: '', from: '', at: null, rest: '' };
	};
	const fmt = (/** @type {Date|null} */ d) => (d && !isNaN(+d) ? d.toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
	const logins = $derived((sec?.logins ?? []).filter((/** @type {string} */ l) => !/^(reboot|shutdown)\s/.test(l)).slice(0, adv ? 15 : 6).map(login));
	const tr = useTr();
</script>

<svelte:head><title>{tr("Sieć i bezpieczeństwo · Maszyna · LisekMovie Panel")}</title></svelte:head>

{#if !data.configured}
	<p class="mute section">{tr("Maszyna nie jest podłączona. Zobacz zakładkę Przegląd.")}</p>
{:else}
	<section class="section">
		<header><h1>{tr("Sieć i bezpieczeństwo")}</h1><Help text="Jak maszyna łączy się z siecią i z internetem, co jest na niej otwarte dla innych urządzeń i kto się na nią logował." /></header>
	{#if modern() && data.configured}
		<MachineFacts items={[
			['network','Interfejsy',net?.addr ? ifaces.length : null],
			['shield','Do poprawy',sec?.todo ? todo.length : null],
			['down','Pobieranie',t?.mbps != null ? t.mbps.toFixed(1)+' Mb/s' : null]
		]}/>
	{/if}
		{#if data.root === false}<p class="small notice"><Icon name="lock" size={14} /> {tr("Bez pomocnika administratora część informacji (porty, zapora, logowania) jest niedostępna. Zainstaluj go raz: w folderze panelu")} <code>{tr("npm run host-setup -- --root")}</code>.</p>{/if}

		<article class="card">
			<div class="hd"><h2><Icon name="shield" size={18} />{tr("Do poprawy")}</h2><Help text="Lista rzeczy, które warto poprawić, od najważniejszej. Nic się samo nie zmienia." /></div>
			{#if !S.ready}
				<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Sprawdzam zabezpieczenia maszyny…")}</p>
			{:else if sec?.error}
				<Verdict compact v={{ level: 'bad', title: 'Nie udało się sprawdzić zabezpieczeń', text: sec.error }} />
			{:else if !todo.length}
				<Verdict compact v={{ level: 'ok', title: 'Nic pilnego do poprawy', text: 'Logowanie, otwarte porty i łatki wyglądają w porządku.' }} />
			{:else}
				<ul class="todo">
					{#each todo as x}<li><Verdict compact v={x} /></li>{/each}
				</ul>
			{/if}
		</article>

		<article class="card">
			<div class="hd"><h2><Icon name="wifi" size={18} />{tr("Połączenie")}</h2><Help text="Adres maszyny w sieci domowej, router (brama), serwery nazw (DNS) i VPN. Adres przyda się, gdy łączysz aplikację ręcznie." /></div>
			{#if !N.ready}
				<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Pytam maszynę o sieć…")}</p>
			{:else if net?.error}
				<Verdict compact v={{ level: 'bad', title: 'Nie udało się odczytać sieci', text: net.error }} />
			{:else}
				<dl class="kv">
					<dt>{tr("Nazwa maszyny")}</dt><dd class="mono">{tr(net.hostname)}</dd>
					{#each ifaces as i}
						<dt>{tr(i.kind === 'Wi-Fi' ? 'Wi-Fi' : i.kind === 'kabel' ? 'Kabel sieciowy' : 'Karta')} <span class="mono small mute">{tr(i.name)}</span></dt>
						<dd><span class="mono">{tr(i.v4.join(', ') || '—')}</span> {#if !i.up}<Status s="bad" text="rozłączona" />{/if}{#if adv && i.v6.length}<br /><span class="mono small mute">{tr(i.v6.join(', '))}</span>{/if}</dd>
					{:else}
						<dt>{tr("Adres")}</dt><dd><Status s="bad" text="brak adresu w sieci" /></dd>
					{/each}
					<dt>{tr("Router (brama)")}</dt><dd class="mono">{tr(gw?.gateway ?? '—')}{#if adv && gw?.dev} <span class="small mute">{tr("przez")} {tr(gw.dev)}</span>{/if}</dd>
					<dt>{tr("DNS")}</dt><dd class="mono">{tr(dns.join(', ') || '—')}</dd>
					<dt>{tr("VPN")}</dt>
					<dd>{#each vpns as v}<span class="chip"><Icon name="lock" size={13} />{tr(v.kind === 'tailscale' ? 'Tailscale' : 'WireGuard')} <span class="mono small">{tr(v.name)}</span>{#if vpnAddr(v.name)} <span class="mono small mute">{tr(vpnAddr(v.name))}</span>{/if}</span>{:else}<span class="mute">{tr("brak (dostęp tylko z sieci domowej)")}</span>{/each}</dd>
				</dl>
			{/if}
			{#if data.actionsEnabled}
				<div class="acts">
					<Confirm action="?/test" icon="zap" label="Sprawdź internet i prędkość" text="Maszyna sprawdzi, czy widzi internet, i pobierze ok. 25 MB z serwera testowego Cloudflare, żeby zmierzyć prędkość. Trwa do 30 sekund." />
				</div>
			{/if}
			{#if testV}<Verdict compact v={testV} />{/if}
		</article>

		<article class="card">
			<div class="hd"><h2><Icon name="network" size={18} />{tr("Otwarte porty")}</h2><Help text="Port to „drzwi”, przez które inne urządzenia rozmawiają z programem na maszynie. „Tylko ta maszyna” znaczy, że z zewnątrz nikt się nie połączy." /></div>
			{#if !R.ready}
				<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Sprawdzam porty i zaporę…")}</p>
			{:else if root?.error}
				<Verdict compact v={{ level: noRoot ? 'info' : 'bad', title: noRoot ? 'Potrzebny pomocnik administratora' : 'Nie udało się sprawdzić portów', text: noRoot ?? root.error }} />
			{:else}
				<p class="small"><b>{tr("Zapora sieciowa:")}</b> <Status s={fw[0]} text={fw[1]} /></p>
				<div class="card flat tbl">
					<table class="stack">
						<thead><tr><th>{tr("Port")}</th><th>{tr("Co to jest")}</th><th>{tr("Kto może się połączyć")}</th>{#if adv}<th>{tr("Program")}</th>{/if}</tr></thead>
						<tbody>
							{#each ports as p}
								<tr><td data-l="Port" class="mono">{tr(p.port)}{#if adv}/{tr(p.proto)}{/if}</td><td data-l="Co to jest">{tr(p.what)}</td><td data-l="Kto">{#if p.local}<span class="small mute">{tr("tylko ta maszyna")}</span>{:else}<span class="small">{tr(p.reach)}</span>{/if}</td>{#if adv}<td data-l="Program" class="mono small">{tr(p.prog)} {tr(p.host)}</td>{/if}</tr>
							{/each}
						</tbody>
					</table>
				</div>
				{#if hidden > 0}<p class="small mute">{tr(hidden === 1 ? 'Ukryto 1 port dostępny tylko z tej maszyny. Pokazuje go tryb zaawansowany.' : `Ukryto ${hidden} ${plural(hidden, 'port dostępny', 'porty dostępne', 'portów dostępnych')} tylko z tej maszyny. Pokazuje je tryb zaawansowany.`)}</p>{/if}
				{#if wol.length}
					<h3 class="sub3"><Icon name="power" size={16} />{tr("Wake-on-LAN")}</h3>
					<p class="small mute">{tr("Włączanie maszyny przez sieć: inne urządzenie w domu wysyła „magiczny pakiet” na adres MAC karty. Działa tylko po kablu i gdy jest włączone w BIOS-ie.")}</p>
					<ul class="plain">
						{#each wol as w}<li><span class="mono">{tr(w.iface)}</span> {tr("· MAC")} <span class="mono">{tr(w.mac)}</span> · {#if w.wol === 'g'}<Status s="ok" text="włączone" />{:else if w.wol}<Status s="warn" text="wyłączone" />{:else}<span class="small mute">{tr("karta nie mówi")}</span>{/if}</li>{/each}
					</ul>
				{/if}
			{/if}
		</article>

		<article class="card">
			<div class="hd"><h2><Icon name="key" size={18} />{tr("Logowanie na maszynę (SSH)")}</h2><Help text="SSH to zdalne logowanie na maszynę. Przez nie łączy się ten panel (swoim kluczem) i Ty, gdy wpisujesz komendy." /></div>
			{#if !S.ready}
				<p class="mute loading"><Icon name="spinner" size={16} class="spin" />{tr("Czytam ustawienia SSH…")}</p>
			{:else if !sec?.error}
				<dl class="kv">
					<dt>{tr("Logowanie hasłem")}</dt><dd>{#if pwOn}<Status s="warn" text="włączone" />{:else}<Status s="ok" text="wyłączone (tylko klucze)" />{/if}</dd>
					<dt>{tr("Konto root")}</dt><dd>{#if ssh.permitrootlogin === 'yes'}<Status s="bad" text="może logować się hasłem" />{:else if ssh.permitrootlogin === 'no'}<Status s="ok" text="nie może się logować" />{:else}<Status s="ok" text="tylko kluczem" />{/if}</dd>
					<dt>{tr("Nieudane próby (7 dni)")}</dt><dd>{tr(sec.sshFails7d ?? 0)}{#if sec.sshFailTop?.length} <span class="small mute">{tr("najczęściej z:")} {tr(sec.sshFailTop.map((/** @type {string} */ x) => x.replace(' ', ' × ')).join(', '))}</span>{/if}</dd>
					{#if adv}<dt>{tr("Port SSH")}</dt><dd class="mono">{tr(ssh.port)}</dd>{/if}
				</dl>
				{#if data.actionsEnabled}
					<div class="acts">
						{#if pwOn}
							<Confirm action="?/sshPassword" icon="lock" label="Wyłącz logowanie hasłem" totp fields={{ on: 'off' }} blocked={noRoot}
								text="Na maszynę da się wejść tylko kluczem. Panel dalej działa, bo ma swój klucz. Uwaga: „npm run host-setup” i Twoje logowanie hasłem przestaną działać, dopóki nie włączysz tego z powrotem (tutaj, jednym kliknięciem)." />
						{:else}
							<Confirm action="?/sshPassword" icon="key" label="Włącz logowanie hasłem" totp fields={{ on: 'on' }} blocked={noRoot}
								text="Maszyna znów przyjmie hasło przez SSH, np. żeby uruchomić „npm run host-setup”. Po instalacji warto wyłączyć je z powrotem." />
						{/if}
					</div>
				{/if}
				{#if logins.length}
					<h3 class="sub3"><Icon name="user" size={16} />{tr("Ostatnie logowania")}</h3>
					<div class="card flat tbl">
						<table class="stack">
							<thead><tr><th>{tr("Kto")}</th><th>{tr("Skąd")}</th><th>{tr("Kiedy")}</th>{#if adv}<th>{tr("Szczegóły")}</th>{/if}</tr></thead>
							<tbody>
								{#each logins as l}<tr><td data-l="Kto">{tr(l.user)}</td><td data-l="Skąd" class="mono small">{tr(l.from === '0.0.0.0' ? 'przy maszynie' : l.from)}</td><td data-l="Kiedy" class="small">{tr(fmt(l.at))}</td>{#if adv}<td data-l="Szczegóły" class="mono small mute">{tr(l.tty)} {tr(l.rest)}</td>{/if}</tr>{/each}
							</tbody>
						</table>
					</div>
				{/if}
				{#if adv && sec.failedLogins?.length}
					<h3 class="sub3"><Icon name="ban" size={16} />{tr("Nieudane logowania")}</h3>
					<pre class="log small">{tr(sec.failedLogins.join('\n'))}</pre>
				{/if}
			{/if}
			{#if form?.actError}<p class="err small">{tr(form.actError)}</p>{/if}
		</article>
	</section>
{/if}

<style>
	.loading { display: flex; gap: 8px; align-items: center; margin: 10px 0; }
	.card { margin-top: 14px; }
	.hd { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-bottom: 8px; }
	.hd h2 { margin: 0; display: inline-flex; gap: 8px; align-items: center; font-size: var(--t-lg); }
	.sub3 { display: flex; gap: 8px; align-items: center; margin: 18px 0 6px; font-size: var(--t-md); }
	.notice { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
	.acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-start; margin: 12px 0; }
	.todo { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
	.kv { display: grid; grid-template-columns: minmax(140px, max-content) 1fr; gap: 8px 18px; margin: 8px 0; }
	.kv dt { color: var(--ink-3); }
	.kv dd { margin: 0; overflow-wrap: anywhere; }
	.chip { display: inline-flex; gap: 6px; align-items: center; margin-right: 10px; }
	.plain { list-style: none; padding: 0; margin: 6px 0; display: grid; gap: 6px; }
	.log { max-height: 220px; overflow: auto; background: var(--surface-2); padding: 10px; border-radius: var(--radius); }
	@media (max-width: 560px) { .kv { grid-template-columns: 1fr; gap: 2px; } .kv dd { margin-bottom: 8px; } }
</style>
