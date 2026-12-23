<!-- Three steps to connect another Windows computer. -->
<script>
	import { page } from '$app/state';
	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import CopyText from '#lib/components/CopyText.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const tr = useTr();
	let busy = $state(false);
</script>

<svelte:head><title>{tr('Podłącz komputer · LisekMovie Panel')}</title></svelte:head>

<section class="section">
	<p class="back"><a href="/komputer"><Icon name="undo" size={16} />{tr('Wszystkie maszyny')}</a></p>
	<header><h1>{tr('Podłącz komputer')}</h1></header>
	{#if !data.admin}
		<Verdict v={{ level: 'info', title: 'To jest tylko dla administratora', text: 'Twoja rola pozwala oglądać stan komputera, ale nie sterować nim.' }} />
	{:else if !data.command}
		<Verdict v={{ level: 'warn', title: 'Teraz nie da się podłączyć komputera', text: data.error || (page.data.locked ? 'Wszystkie akcje są zablokowane. Odblokuje je administrator w Ustawieniach.' : 'Akcje są wyłączone. Włącza je administrator (PANEL_ACTIONS=1 w pliku .env).') }} />
	{:else}
		<Verdict v={{ level: 'info', title: 'Komputera z panelem nie musisz podłączać', text: 'Widać go od razu. Tutaj dodasz drugi komputer z Windows 10 albo 11 w tej samej sieci lub w VPN.' }} />
		<ol>
			<li class="card"><h2>{tr('Otwórz PowerShell na tamtym komputerze')}</h2>
				<p>{tr('Menu Start, wpisz „PowerShell”, kliknij prawym przyciskiem i wybierz „Uruchom jako administrator”.')}</p></li>
			<li class="card"><h2>{tr('Wklej tę komendę i naciśnij Enter')}</h2>
				<CopyText text={data.command} />
				<p class="small mute">{tr('Trwa to do kilku minut. Komenda dodaje serwer SSH z Windows i osobne konto bez praw administratora. Panel nie dostaje terminala, plików ani haseł z tamtego komputera.')}</p></li>
			<li class="card"><h2>{tr('Wklej tu kod, który się pojawi')}</h2>
				<form method="POST" use:enhance={() => { busy = true; return async ({ update }) => { await update({ reset: false }); busy = false; }; }}>
					<label>{tr('Kod z tamtego komputera')}<textarea name="code" rows="4" required placeholder="LISEK-…" spellcheck="false" autocomplete="off"></textarea></label>
					{#if form?.error}<p class="badc" role="alert">{tr(form.error)}</p>{/if}
					<button class="primary" disabled={busy}><Icon name={busy ? 'spinner' : 'link'} size={16} class={busy ? 'spin' : ''} />{tr(busy ? 'Łączę…' : 'Podłącz')}</button>
				</form></li>
		</ol>
	{/if}
</section>

<style>
	.back { margin: 0 0 8px; }
	.back a { display: inline-flex; gap: 8px; align-items: center; min-height: 44px; }
	ol { list-style: none; counter-reset: k; margin: 14px 0 0; padding: 0; display: grid; gap: 14px; }
	li { counter-increment: k; display: grid; gap: 10px; min-width: 0; }
	h2 { display: flex; gap: 12px; align-items: center; margin: 0; }
	h2::before { content: counter(k); flex: none; display: grid; place-items: center; width: 32px; height: 32px; border-radius: 50%; background: var(--gold-soft); color: var(--gold-ink); font-size: var(--t-md); }
	p { margin: 0; }
	form { display: grid; gap: 10px; justify-items: start; }
	label { display: grid; gap: 6px; width: 100%; font-weight: 600; font-size: var(--t-sm); }
	.badc { color: var(--bad-ink); }
	textarea { width: 100%; font-family: var(--mono); overflow-wrap: anywhere; }
</style>
