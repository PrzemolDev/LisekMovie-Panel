<!-- "Do dodania": films already lying on the machine in the folder for uploads. The panel recognised and checked them;
     one click puts them in their places. -->
<script>
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { useTr } from '#lib/i18n.js';
	import { STATES } from '#lib/add-plan.js';
	import { ago, bytes } from '#lib/format.js';
	import { roleBlock } from '#lib/roles.js';
	import { toast } from '#lib/toast.svelte.js';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';

	/** @type {{ actions: boolean, review: (files: { path: string, size: number, at: string }[]) => void }} */
	let { actions, review } = $props();
	const tr = useTr();
	/** @type {any} */
	let box = $state.raw(null);
	let busy = $state(false), moved = false;
	const get = () => fetch('/maszyna/pliki/skrzynka').then((r) => r.json()).then((r) => {
		if (moved && !r.moving) invalidateAll();
		moved = !!r.moving;
		box = r;
	}).catch(() => {});
	const post = (/** @type {any} */ b) => fetch('/maszyna/pliki/skrzynka', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json()).catch(() => ({ ok: false, message: 'Panel nie odpowiedział.' }));
	onMount(() => {
		get();
		// While files are being put in their places look often, otherwise now and then.
		let n = 0;
		const t = setInterval(() => { if (box?.moving || box?.looking || n++ % 6 === 0) get(); }, 2500);
		return () => clearInterval(t);
	});
	const opWhy = $derived(roleBlock(page.data.user?.role, 'operator')), adminWhy = $derived(roleBlock(page.data.user?.role, 'admin'));
	/** @type {any[]} */
	const found = $derived(box?.found ?? []);
	const ready = $derived(found.filter((f) => f.state === 'ready' && f.files.length));
	async function lookNow() {
		busy = true;
		const r = await post({ look: true });
		if (r.found) box = r;
		busy = false;
	}
	async function put() {
		busy = true;
		const r = await post({ place: ready.flatMap((f) => f.files) });
		busy = false;
		if (r.ok) toast('ok', `Układam pliki w bibliotece: ${ready.length}.`);
		else toast('bad', r.message ?? 'Nie udało się');
		moved = true;
		get();
	}
	const open = () => review((box?.files ?? []).map((/** @type {any} */ f) => ({ path: f.path, size: f.size, at: `${box.dir}/${f.path}` })));
	async function auto(/** @type {boolean} */ on) {
		const r = await post({ auto: on });
		toast(r.ok ? 'ok' : 'bad', r.ok ? (on ? 'Pewne filmy będą dodawane same.' : 'Automatyczne dodawanie wyłączone.') : r.message);
		get();
	}
</script>

{#if box?.able}
	<article class="card">
		<header>
			<h2><Icon name="download" size={18} />{tr('Do dodania')}{#if found.length}{' '}({found.length}){/if}</h2>
			<Help text="Filmy wrzucone na maszynę do folderu „Wgrane pliki” w dowolny sposób, na przykład z dysku USB. Panel zagląda tam co 2 minuty, rozpoznaje je i sprawdza. Plik, który jeszcze się kopiuje, czeka." />
			<span class="btns">
				{#if found.length}
					<button disabled={!!opWhy || !actions || !!box.moving} onclick={open}><Icon name="eye" size={16} />{tr('Przejrzyj')}</button>
					{#if ready.length}<button class="primary" disabled={!!opWhy || !actions || busy || !!box.moving} onclick={put}><Icon name="check" size={16} />{tr(`Dodaj gotowe (${ready.length})`)}</button>{/if}
				{/if}
				<button class="ghost icon" aria-label={tr('Zajrzyj teraz')} title={tr('Zajrzyj teraz')} disabled={busy || !!opWhy} onclick={lookNow}><Icon name={busy || box.looking ? 'spinner' : 'refresh'} size={16} class={busy || box.looking ? 'spin' : ''} /></button>
			</span>
		</header>
		{#if box.moving}<p class="small meta" role="status"><Icon name="spinner" size={16} class="spin" />{tr(`Układam w bibliotece: ${box.moving.done} z ${box.moving.all}`)} · {tr(box.moving.title)}</p>{/if}
		{#each box.failed as f}<p class="small meta lvl-bad"><Icon name="bad" size={14} />{tr(f.title)}: {tr(f.text)}</p>{/each}
		{#if box.error}<p class="small meta lvl-warn"><Icon name="warn" size={14} />{tr(box.error)}</p>{/if}
		{#if found.length}
			<ul>
				{#each found.slice(0, 30) as f (f.path)}
					{@const s = STATES[f.state]}
					<li>
						<span class="nm"><b>{f.nice}</b><span class="from">{f.path}</span>{#each f.notes as n}<span class="small meta lvl-{n.level}"><Icon name={n.level} size={14} /><span>{tr(n.text)}</span></span>{/each}</span>
						<span class="small meta lvl-{s.level}"><Icon name={s.icon} size={14} /><b>{tr(s.text)}</b>{#if f.library}{' · '}{tr(f.library)}{/if}</span>
					</li>
				{/each}
			</ul>
			{#if found.length > 30}<p class="small mute">{tr(`I jeszcze ${found.length - 30}. Zobaczysz je po naciśnięciu „Przejrzyj”.`)}</p>{/if}
		{:else if !box.error}<p class="small mute">{tr('Nic nie czeka. Wrzuć filmy do folderu')} <span class="from">{box.dir ?? 'Wgrane pliki'}</span>{tr(', a panel je tu pokaże.')}{#if box.files.length}{' '}{tr(`Leżą tam inne pliki: ${box.files.length} (${bytes(box.files.reduce((/** @type {number} */ n, /** @type {any} */ x) => n + x.size, 0))}).`)}{/if}</p>{/if}
		{#if box.waiting}<p class="small meta"><Icon name="clock" size={14} />{tr(`Jeszcze się kopiują albo dopiero co przyszły: ${box.waiting}. Panel poczeka, aż będą gotowe.`)}</p>{/if}
		<label class="auto small"><input type="checkbox" checked={box.auto} disabled={!!adminWhy || !actions} onchange={(e) => auto(e.currentTarget.checked)} /><span>{tr('Dodawaj pewne filmy bez pytania')}<span class="mute">{tr('Tylko gdy film, numer i folder nie budzą wątpliwości. Reszta zawsze czeka na Ciebie.')}</span></span></label>
		{#if box.at}<p class="xs mute">{tr('Ostatnio sprawdzone:')} {tr(ago(box.at))}</p>{/if}
	</article>
{/if}

<style>
	.card { margin-top: 14px; display: grid; gap: 10px; }
	header { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; }
	h2 { display: flex; gap: 8px; align-items: center; font-size: var(--t-lg); }
	.btns { margin-left: auto; display: flex; flex-wrap: wrap; gap: 8px; }
	ul { list-style: none; margin: 0; padding: 0; }
	li { display: flex; flex-wrap: wrap; gap: 4px 14px; justify-content: space-between; padding: 10px 0; border-top: 1px solid var(--line); }
	.nm { flex: 1 1 260px; display: grid; gap: 3px; min-width: 0; }
	.from { font: 12px/1.5 var(--mono); color: var(--ink-3); overflow-wrap: anywhere; }
	.meta { display: flex; gap: 6px; align-items: center; color: var(--ink-2); margin: 0; }
	.meta :global(.ico) { flex: none; color: var(--ci); }
	.auto { display: flex; gap: 10px; align-items: center; min-height: 44px; margin: 0; padding-top: 6px; border-top: 1px solid var(--line); }
	.auto input { width: auto; margin: 0; }
	.auto > span { display: grid; }
	p { margin: 0; }
</style>
