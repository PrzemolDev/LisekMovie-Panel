<!-- "Zablokuj wszystkie akcje": one click makes the whole panel read-only, a second check takes it back. -->
<script>
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { useTr } from '#lib/i18n.js';
	import { canDo } from '#lib/roles.js';
	import { toast } from '#lib/toast.svelte.js';
	import Confirm from '../Confirm.svelte';
	import Icon from '../Icon.svelte';
	/** @type {{ off: boolean }} off: actions are switched off in the .env file anyway */
	let { off } = $props();
	const tr = useTr();
	const locked = $derived(!!page.data.locked);
	const may = $derived(canDo(page.data.user?.role, 'admin'));
</script>

<section class="card" class:locked id="blokada">
	<Icon name="lock" size={22} />
	<div class="t">
		<h2>{tr(locked ? 'Wszystkie akcje są zablokowane' : 'Zablokuj wszystkie akcje')}</h2>
		<p>{tr(off ? 'Akcje są i tak wyłączone (PANEL_ACTIONS w pliku .env), więc panel tylko pokazuje dane.'
			: locked ? 'Panel tylko pokazuje dane: nic nie zmieni na maszynie, na komputerach ani na GitHubie. Włączysz akcje z powrotem kluczem albo kodem.'
			: 'Panel od razu przechodzi w tryb tylko do odczytu: nic nie zmieni na maszynie, na komputerach ani na GitHubie, a otwarte terminale się zamkną. Włączysz akcje z powrotem kluczem albo kodem.')}</p>
	</div>
	{#if off}<!-- nothing to switch -->
	{:else if !may}<p class="small mute">{tr('To może zrobić administrator.')}</p>
	{:else if locked}
		<Confirm action="/ustawienia?/lock" totp primary icon="check" label="Odblokuj akcje" fields={{ on: '0' }} text="Panel znowu będzie mógł zmieniać rzeczy na maszynie, na komputerach i na GitHubie. Każda ważna akcja nadal zapyta o potwierdzenie." />
	{:else}
		<form method="POST" action="/ustawienia?/lock" use:enhance={() => async ({ result, update }) => { await update({ reset: false }); if (result.type === 'success') toast('ok', String(result.data?.lockOk)); }}>
			<input type="hidden" name="on" value="1" /><button><Icon name="lock" size={16} />{tr('Zablokuj akcje')}</button>
		</form>
	{/if}
</section>

<style>
	section { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 18px; }
	section > :global(svg) { flex: none; color: var(--gold-ink); }
	.locked { border-color: var(--warn-ink); }
	.locked > :global(svg) { color: var(--warn-ink); }
	.t { flex: 1 1 320px; }
	h2 { margin: 0; font-size: var(--t-lg); }
	p { margin: 4px 0 0; color: var(--ink-2); }
	button { margin: 0; }
</style>
