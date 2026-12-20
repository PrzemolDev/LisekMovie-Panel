<script>
	import { enhance } from '$app/forms';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import CopyText from '#lib/components/CopyText.svelte';
	import Status from '#lib/components/Status.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { later } from '#lib/later.svelte.js';
	import Containers from './Containers.svelte';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const U = later(() => data.units);
	/** @type {any} */
	const un = $derived(/** @type {any} */ (U.value) ?? { failed: [], root: false });
	const adv = $derived(data.mode === 'advanced');
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const D = later(() => data.docker);
	/** @type {{ readonly value: any, readonly ready: boolean }} */
	const J = later(() => data.job);
	const when = (/** @type {string} */ t) => {
		const d = new Date(String(t).replace(/^[A-Za-z]{3} /, '').replace(/ [A-Z]{2,5}$/, ''));
		return t && !isNaN(+d) ? d.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : t || '';
	};
</script>

<svelte:head><title>Usługi · Maszyna · LisekMovie Panel</title></svelte:head>

<section class="section">
	<header><h1>Usługi systemowe</h1><Help text="Usługi to programy, które system uruchamia sam w tle: serwer LisekMovie, połączenie sieciowe, sprawdzanie aktualizacji i wiele innych. Ta strona pokazuje te, które się wyłączyły z błędem, dlaczego, i co można z nimi zrobić." /></header>
	{#if !data.configured}
		<p class="mute">Maszyna nie jest podłączona. Zobacz zakładkę Przegląd.</p>
	{:else if !U.ready}
		<p class="mute loading"><Icon name="spinner" size={16} class="spin" />Pytam maszynę o usługi…</p>
	{:else if un.error}
		<p class="err">{un.error}</p>
	{:else if !un.failed.length}
		<Verdict hero v={{ level: 'ok', title: 'Wszystkie usługi działają', text: 'Żadna usługa nie wyłączyła się z błędem. Nic nie musisz robić.' }} />
	{:else}
		<Verdict hero v={{ level: un.failed.some((/** @type {any} */ u) => u.isServer) ? 'bad' : 'warn', title: `Usługi z błędem: ${un.failed.length}`, text: 'Niżej każda z nich: do czego służy, dlaczego się wyłączyła i co możesz zrobić.', next: 'Najpierw spróbuj „Uruchom ponownie”. Jeśli usługa jest niepotrzebna (np. drukarki na serwerze), możesz ją wyłączyć.' }} />
		{#if !un.root}<p class="small notice"><Icon name="lock" size={14} /> Na maszynie nie ma jeszcze pomocnika administratora, więc przyciski niżej są wyłączone. Zainstaluj go raz: w folderze panelu <code>npm run host-setup -- --root</code>.</p>{/if}
		<div class="list">
			{#each un.failed as u}
				<article class="card">
					<div class="hd"><h2>{u.info ? u.info[0].toUpperCase() + u.info.slice(1) : u.description || u.unit}</h2><Status s={u.isServer ? 'bad' : 'warn'} text="wyłączona z błędem" /></div>
					<p class="small mute mono">{u.unit}{#if u.info && u.description}{' '}· {u.description}{/if}</p>
					<p>Wyłączyła się {when(u.since)}: <b>{u.why}</b>{#if u.exitCode && u.result === 'exit-code'}{' '}(kod {u.exitCode}){/if}.</p>
					{#if u.reason.length}
						<p class="small">Z logu tej usługi:</p>
						<pre class="log short">{#each u.reason as l}<span class="ln">{l}</span>{/each}</pre>
					{:else if !u.log}
						<p class="small mute">Log tej usługi jest niedostępny bez pomocnika root.</p>
					{/if}
					{#if u.isServer}<p class="small srv"><Icon name="pause" size={14} /><span><b>To serwer LisekMovie.</b> Dopóki nie działa, aplikacje nic nie odtworzą.</span></p>{/if}
					{#if form?.unit === u.unit && form?.err}<p class="err small">{form.err}</p>{/if}
					{#if data.actionsEnabled}
						<div class="acts">
							<Confirm action="?/act" icon="restart" primary label="Uruchom ponownie" blocked={un.root ? null : 'Wymaga pomocnika administratora: npm run host-setup -- --root'} okText="Usługa uruchomiona ponownie" fields={{ a: 'unit-restart', unit: u.unit }} text="System spróbuje uruchomić tę usługę jeszcze raz. Jeśli przyczyna błędu dalej istnieje, usługa znowu się wyłączy, ale nic się nie zepsuje." />
							<Confirm action="?/act" icon="eye" label="Ukryj błąd" blocked={un.root ? null : 'Wymaga pomocnika administratora: npm run host-setup -- --root'} okText="Błąd ukryty" fields={{ a: 'unit-reset', unit: u.unit }} text="Usługa zostanie oznaczona jako sprawdzona i zniknie z listy błędów. Niczego nie uruchamia ani nie wyłącza. Użyj, gdy błąd był jednorazowy." />
							{#if !u.isServer}<Confirm action="?/act" icon="power" label="Wyłącz usługę" danger totp blocked={un.root ? null : 'Wymaga pomocnika administratora: npm run host-setup -- --root'} okText="Usługa wyłączona" fields={{ a: 'unit-disable', unit: u.unit }} text="Usługa zostanie zatrzymana i nie będzie się uruchamiać przy starcie maszyny. Rób to tylko z usługami, których serwer nie potrzebuje (np. drukarki, Bluetooth, modem). Można ją później włączyć z powrotem." />{/if}
						</div>
					{/if}
					<div class="acts">
						<form method="POST" action="?/logs" use:enhance={() => async ({ update }) => update({ reset: false, invalidateAll: false })}>
							<input type="hidden" name="unit" value={u.unit} /><button class="ghost"><Icon name="log" size={16} />Pokaż pełny log</button>
						</form>
						<CopyText text={`Usługa ${u.unit} na maszynie z serwerem LisekMovie wyłączyła się z błędem (${u.why}). Log:\n\n${u.log}`} label="Skopiuj dla Claude’a" />
					</div>
					{#if form?.log != null && form?.unit === u.unit}<pre class="log">{form.log || '(pusto)'}</pre>{/if}
					{#if adv}<details><summary class="small">Szczegóły</summary><pre class="log">{u.log}</pre><p class="small mute">Wynik: {u.result} · autostart: {u.enabled}</p></details>{/if}
				</article>
			{/each}
		</div>
	{/if}
	{#if data.configured && D.value?.present}
		<Containers d={D.value} job={J.value} {form} {adv} actionsEnabled={data.actionsEnabled} root={un.root} />
	{:else if data.configured && D.value?.error}
		<p class="small err">Kontenery Docker: {D.value.error}</p>
	{/if}
</section>

<style>
	.loading { display: flex; gap: 8px; align-items: center; margin-top: 14px; }
	.list { display: grid; gap: 14px; margin-top: 14px; }
	.hd { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
	article h2 { margin: 0; font-size: var(--t-lg); }
	article p { margin: 6px 0; }
	.notice { display: flex; gap: 8px; align-items: center; margin-top: 12px; }
	.srv { display: flex; gap: 6px; align-items: center; color: var(--warn-ink); }
	.acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-start; margin-top: 10px; }
	.log { max-height: 360px; overflow: auto; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 10px; font: 12px/1.6 var(--mono); white-space: pre-wrap; word-break: break-word; }
	.log.short { max-height: 160px; }
	.ln { display: block; color: var(--bad-ink); }
</style>
