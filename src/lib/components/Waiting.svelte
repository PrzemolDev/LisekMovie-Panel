<!-- A dangerous action in its last 30 seconds, on every page: what will happen, how long is left, and "call off". -->
<script>
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { useTr } from '#lib/i18n.js';
	import { canDo } from '#lib/roles.js';
	import { toast } from '#lib/toast.svelte.js';
	import Icon from './Icon.svelte';
	/** @type {{ waiting: { id: number, label: string, who: string, left: number } }} */
	let { waiting } = $props();
	const ALL = 30;
	const tr = useTr();
	const end = $derived(Date.now() + waiting.left);
	let now = $state(Date.now());
	let busy = $state(false);
	const left = $derived(Math.max(0, Math.ceil((end - now) / 1000)));
	const mayStop = $derived(canDo(page.data.user?.role, 'admin'));
	$effect(() => {
		const id = waiting.id;
		const t = setInterval(() => (now = Date.now()), 250);
		// How it ended comes a moment after the time is up.
		let tries = 0;
		/** @type {ReturnType<typeof setTimeout>} */
		let ask;
		const look = async () => {
			const r = await fetch('/api/waiting').then((x) => x.json()).catch(() => null);
			if (r?.last?.id === id) {
				toast(r.last.ok ? 'ok' : 'bad', r.last.text);
				return invalidateAll();
			}
			if (r && r.waiting?.id !== id && tries > 20) return invalidateAll();
			if (++tries < 60) ask = setTimeout(look, 1500);
		};
		ask = setTimeout(look, waiting.left + 700);
		return () => {
			clearInterval(t);
			clearTimeout(ask);
		};
	});
	async function cancel() {
		busy = true;
		const r = await fetch('/api/waiting', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cancel: waiting.id }) }).then((x) => x.json()).catch(() => null);
		busy = false;
		toast(r?.ok ? 'ok' : 'bad', r?.ok ? 'Anulowane. Nic się nie stało.' : 'Już za późno, akcja ruszyła.');
		await invalidateAll();
	}
</script>

<section class="card" aria-label={tr('Akcja czeka na wykonanie')}>
	<div class="top">
		<h2 role="timer">{tr(left ? `${waiting.label}: za ${left} s` : `${waiting.label}: teraz`)}</h2>
		{#if mayStop}<button class="primary" onclick={cancel} disabled={busy || !left}><Icon name="x" size={16} />{tr('Anuluj akcję')}</button>{/if}
	</div>
	<progress max={ALL} value={ALL - left} aria-label={tr('Ile czasu minęło')}></progress>
	<p>{tr('Możesz jeszcze się rozmyślić. Zamknięcie tej strony nie zatrzyma odliczania.')}</p>
</section>

<style>
	section { display: grid; gap: 10px; margin-bottom: 14px; border-color: var(--danger-line); }
	.top { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; justify-content: space-between; }
	h2 { margin: 0; font-size: var(--t-lg); font-variant-numeric: tabular-nums; }
	p { margin: 0; color: var(--ink-2); }
	progress { width: 100%; height: 8px; appearance: none; border: 0; border-radius: 4px; overflow: hidden; background: var(--surface-2); }
	progress::-webkit-progress-bar { background: var(--surface-2); }
	progress::-webkit-progress-value { background: var(--warn-ink); }
	progress::-moz-progress-bar { background: var(--warn-ink); }
</style>
