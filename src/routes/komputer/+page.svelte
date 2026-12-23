<script>
	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import Icon from '#lib/components/Icon.svelte';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import { ago, bytes, uptime } from '#lib/format.js';
	/** @type {{ data: any }} */
	let { data } = $props();
	let checking = $state(false);
	const tr = useTr();
	const bad = $derived(data.machines.filter((/** @type {any} */ m) => m.verdict.level === 'bad' || m.verdict.level === 'warn'));
	const seen = $derived(data.machines.filter((/** @type {any} */ m) => m.ok));
	const sum = $derived(
		bad.length ? { ...bad[0].verdict, title: data.machines.length > 1 && !bad[0].verdict.title.startsWith(bad[0].name) ? `${bad[0].name}: ${bad[0].verdict.title}` : bad[0].verdict.title }
			: seen.length === data.machines.length && seen.length ? { level: 'ok', title: 'Wszystkie maszyny działają normalnie', text: 'Nic nie wymaga uwagi.' }
				: { level: 'info', title: `Widoczne maszyny: ${seen.length} z ${data.machines.length}`, text: 'Pozostałe są rozłączone albo jeszcze się odzywają pierwszy raz.' });
	/** @param {any} m */
	const badge = (m) => (m.off ? ['info', 'rozłączony'] : m.ok ? ['ok', 'online'] : m.checkedAt ? ['bad', 'offline'] : ['info', 'sprawdzam']);
</script>

<svelte:head><title>{tr("Komputer · LisekMovie Panel")}</title></svelte:head>

<section class="section first">
	<header class="ph">
		<div>
			<h1>{tr("Moje maszyny")}</h1>
			<p class="lede">{tr("Serwer i twoje komputery w jednym miejscu.")}<Help text="Komputer, na którym działa panel, widać od razu, bez instalowania czegokolwiek. Gdy go wyłączysz albo uśpisz, panel też się zatrzyma i zacznie znowu zbierać dane po włączeniu." /></p>
		</div>
		<div class="ha"><a class="btn" href="/komputer/dodaj"><Icon name="plus" size={16} />{tr('Podłącz komputer')}</a>
		<form method="POST" action="?/check" use:enhance={() => { checking = true; return async ({ update }) => { await update(); checking = false; }; }}><button disabled={checking}><Icon name={checking ? 'spinner' : 'refresh'} size={16} class={checking ? 'spin' : ''} />{tr(checking ? 'Sprawdzam…' : 'Sprawdź teraz')}</button></form></div>
	</header>
	{#if data.machines.length}<Verdict hero v={sum} />{/if}
</section>

<div class="machines">
	{#each data.machines as m (m.id)}
		{@const [lvl, word] = badge(m)}
		<article class="card">
			<header>
				<span class="logo"><Icon name={m.kind === 'server' ? 'server' : 'desktop'} size={24} /></span>
				<div><h2>{m.name}</h2><span class="small mute">{tr(m.kind === 'server' ? 'Serwer LisekMovie' : m.here ? 'Ten komputer (tu działa panel)' : 'Komputer')}</span></div>
				<span class="chip lvl-{lvl}"><Icon name={lvl} size={14} />{tr(word)}</span>
			</header>
			{#if !m.ok && m.okAt}<p class="stale small"><Icon name="clock" size={14} />{tr("Dane nieaktualne. Ostatnio widziany:")} {tr(ago(m.okAt))}</p>{/if}
			<div class="nums" class:old={!m.ok}>
				{#each [['cpu', 'Procesor', m.cpu, '%'], ['ram', 'Pamięć RAM', m.mem, '%'], ['disk', m.disk ? `Dysk ${m.disk.mount}` : 'Dysk', m.disk?.pct, '%'], ['temp', 'Temperatura', m.temp, '°C']] as [icon, label, v, unit]}
					<div><span><Icon name={icon} size={15} />{tr(label)}</span><b class="num">{v == null ? '—' : Math.round(v) + unit}</b></div>
				{/each}
			</div>
			<dl>
				<div><dt>{tr("System")}</dt><dd>{m.os ?? '—'}</dd></div>
				<div><dt>{tr("Adres w sieci")}</dt><dd>{m.ip ?? '—'}</dd></div>
				<div><dt>{tr("Działa od")}</dt><dd>{m.uptime == null ? '—' : uptime(m.uptime)}</dd></div>
				<div><dt>{tr("Wolne miejsce")}</dt><dd>{m.disk ? `${m.disk.mount} ${bytes(m.disk.avail)}` : '—'}</dd></div>
				<div><dt>{tr("Ostatnio widziany")}</dt><dd>{tr(m.okAt ? ago(m.okAt) : 'jeszcze nie')}</dd></div>
			</dl>
			<footer>
				<a class="btn primary" href={m.href}>{tr("Otwórz")}<Icon name="chevron" size={16} /></a>
				{#if m.wake}<Confirm action="?/wake" icon="zap" label="Obudź" fields={{ id: m.id }} text="Panel wyśle w sieci domowej sygnał, który włącza ten komputer. Działa, gdy komputer jest podłączony kablem i ma w BIOS-ie włączone „Wake on LAN”. Przez VPN sygnał zwykle nie dociera." />{/if}
				{#if m.off}
					<Confirm action="?/connect" icon="link" label="Połącz" fields={{ id: m.id, on: '1' }} text="Panel zacznie znowu sprawdzać tę maszynę co minutę i ostrzegać o problemach." />
				{:else}
					<Confirm action="?/connect" icon="power" label="Rozłącz" fields={{ id: m.id, on: '0' }} text="Panel przestanie pytać tę maszynę o stan i ostrzegać o jej problemach. Sama maszyna działa dalej, a połączysz ją jednym kliknięciem." />
				{/if}
			</footer>
		</article>
	{/each}
	{#if data.serverMissing}
		<article class="card missing">
			<span class="logo"><Icon name="server" size={24} /></span>
			<h2>{tr("Serwer nie jest podłączony")}</h2>
			<p>{tr("Kliknij dwa razy plik podlacz-serwer w folderze panelu i podaj adres, login i hasło do maszyny.")}</p>
			<a class="btn" href="/maszyna">{tr("Jak to zrobić")}<Icon name="chevron" size={16} /></a>
		</article>
	{/if}
	{#if data.localMissing}
		<article class="card missing">
			<span class="logo"><Icon name="desktop" size={24} /></span>
			<h2>{tr("Tego komputera panel nie pokaże")}</h2>
			<p>{tr("Panel działa w kontenerze albo na systemie, którego nie umie odczytać. Własny komputer widać, gdy panel działa bezpośrednio na Windows albo Linuksie.")}</p>
		</article>
	{/if}
</div>

<style>
	.first { margin-top: var(--s4); }
	.ph { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
	.lede { margin-bottom: 0; }
	.ha { display: flex; flex-wrap: wrap; gap: 8px; }
	.machines { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr)); gap: 14px; margin-top: 16px; }
	article { display: flex; flex-direction: column; gap: 14px; padding: 20px; min-width: 0; }
	article header { display: flex; align-items: center; gap: 12px; }
	article header > div { flex: 1; min-width: 0; }
	h2 { margin: 0; font-size: var(--t-lg); overflow-wrap: anywhere; }
	.logo { flex: none; display: grid; place-items: center; width: 46px; height: 46px; border-radius: var(--radius); background: var(--gold-soft); color: var(--gold-ink); }
	.nums { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
	.nums > div { padding: 10px 12px; border-radius: var(--radius); background: var(--surface-2); min-width: 0; }
	.nums span { display: flex; align-items: center; gap: 5px; font-size: var(--t-xs); color: var(--ink-3); }
	.nums b { font-size: var(--t-lg); }
	.old { opacity: 0.55; }
	.stale { display: flex; gap: 6px; align-items: center; margin: 0; color: var(--warn-ink); }
	dl { margin: 0; display: grid; gap: 6px; font-size: var(--t-sm); }
	dl div { display: flex; justify-content: space-between; gap: 12px; }
	dt { color: var(--ink-3); }
	dd { margin: 0; text-align: right; overflow-wrap: anywhere; }
	footer { display: flex; gap: 8px; flex-wrap: wrap; margin-top: auto; }
	.missing p { margin: 0; color: var(--ink-2); }
	.missing .btn { margin-top: auto; align-self: flex-start; }
	@media (max-width: 560px) { .nums { grid-template-columns: 1fr 1fr; } }
</style>
