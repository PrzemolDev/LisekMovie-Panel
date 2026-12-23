<!-- Shown in place of the terminal, the files or the power buttons until they may be used: says plainly what is
     missing (role, switch, confirmation) and gives the one thing to do about it. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import Icon from './Icon.svelte';
	import Verdict from './Verdict.svelte';
	import SecondCheck from './SecondCheck.svelte';
	import { toast } from '#lib/toast.svelte.js';
	/** @type {{ gate: any, what: string, icon?: string, inline?: boolean, children?: import('svelte').Snippet }} */
	let { gate, what, icon = 'lock', inline = false, children } = $props();
	const tr = useTr();
	const root = $derived(`/komputer/${page.params.pc}/bezpieczenstwo`);
	let code = $state('');
	let ready = $state(false);
	let asking = $state(false);
	let busy = $state(false);
	let error = $state('');
</script>

{#if !gate.admin}
	<Verdict v={{ level: 'info', title: 'To jest tylko dla administratora', text: 'Twoja rola pozwala oglądać stan komputera, ale nie sterować nim.' }} />
{:else if gate.blocked}
	<Verdict v={{ level: gate.reach.level === 'public' ? 'bad' : 'info', title: gate.reach.level === 'public' ? 'Zablokowane, bo panel widać z internetu' : 'Na razie wyłączone', text: gate.blocked }}><a class="btn primary" href={root}><Icon name="shield" size={16} />{tr(gate.reach.level === 'public' ? 'Zobacz, co zrobić' : 'Przejdź do ustawień')}</a></Verdict>
{:else}
	<article class="card" class:inline>
		<h2><Icon name={icon} size={18} />{tr(what)}</h2>
		<p class="small mute">{tr('Potwierdź, że to ty. Panel zapyta ponownie po 15 minutach bez używania.')}</p>
		<form method="POST" action="{root}?/unlock" use:enhance={() => {
			busy = true;
			error = '';
			return async ({ result, update }) => {
				busy = false;
				code = '';
				if (result.type === 'failure') error = String(result.data?.error ?? '');
				else if (result.type === 'error') toast('bad', 'Panel nie odpowiedział. Spróbuj jeszcze raz.');
				await update({ reset: true });
			};
		}}>
			{@render children?.()}
			<SecondCheck bind:code bind:ready bind:busy={asking} label="Kod z aplikacji 2FA" />
			<button class="primary" disabled={asking || busy || !ready}><Icon name={busy ? 'spinner' : 'key'} size={16} class={busy ? 'spin' : ''} />{tr('Otwórz')}</button>
		</form>
		{#if error}<p class="small badc" role="alert">{tr(error)}</p>{/if}
	</article>
{/if}

<style>
	.badc { color: var(--bad-ink); }
	h2 { display: flex; gap: 8px; align-items: center; margin: 0 0 6px; }
	h2 :global(.ico) { color: var(--gold-ink); }
	form { display: grid; gap: 4px; justify-items: start; }
	.inline { border: 0; padding: 16px; }
</style>
