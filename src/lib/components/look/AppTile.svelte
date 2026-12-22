<!-- One app in the modern look: version, state of its tests and what waits for a release. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { ago } from '#lib/format.js';
	import Icon from '../Icon.svelte';
	import Status from '../Status.svelte';
	import WorkflowStrip from '../WorkflowStrip.svelte';
	/** @type {{ r: any, mode: string }} */
	let { r, mode } = $props();
	const href = $derived(`/app/${r.full_name}`);
	const version = $derived(r.release?.tag ?? (r.versions?.code ? 'v' + r.versions.code : null));
	const TONE = /** @type {Record<string, string>} */ ({ desktop: 'lk-blue', android: 'lk-mint', ios: 'lk-grey' });
	const tr = useTr();
</script>

<article class="card lk-card {TONE[r.kind] ?? ''}">
	<div class="lk-t"><Icon name={r.icon} size={18} /><h3><a {href}>{tr(r.label)}</a></h3><Status s={r.error ? 'warn' : (r.ci?.level ?? 'info')} text={r.error ? 'brak dostępu' : undefined} title={r.ci?.text} /></div>
	{#if r.error}
		<p class="small">{tr(r.error)}</p>
		<p class="small">{tr('Co dalej: sprawdź nazwę w')} <a href="/ustawienia?zakladka=repozytoria">{tr('Ustawieniach')}</a> {tr('albo czy token ma dostęp do tego repozytorium.')}</p>
	{:else}
		<div class="ver"><b class="lk-big">{tr(version ?? 'brak')}</b><span class="xs mute">{tr(r.release ? `wydana ${ago(r.release.date)}` : r.versions?.code ? 'jeszcze niewydana' : 'brak wydań')}{tr(r.release?.pre ? ' · testowa' : '')}</span></div>
		<div class="lk-pair"><span>{tr('Testy')}</span><span>{tr(r.ci?.title ?? '—')}</span></div>
		<div class="lk-pair"><span>{tr('Czeka na wydanie')}</span><span>{tr(r.ahead ? String(r.ahead) : 'nic')}</span></div>
		<div class="lk-pair"><span>{tr('Ostatnia zmiana')}</span><span>{tr(ago(r.pushed))}</span></div>
		{#if mode === 'advanced' && r.workflows?.length}
			{#each r.workflows as w}<WorkflowStrip {w} repo={r.full_name} />{/each}
			<p class="xs mute mono">{tr('kod:')} {tr(r.versions?.code ?? '—')}{tr(r.versions?.build ? ` (build ${r.versions.build})` : '')} {tr('· tag:')} {tr(r.versions?.tag ?? '—')} {tr('· gałąź:')} {tr(r.branch)}</p>
		{/if}
		<div class="lk-links"><a {href}>{tr('Szczegóły')}</a><a href={r.url} target="_blank" rel="noopener">{tr('GitHub')}</a>{#if r.release}<a href={r.release.url} target="_blank" rel="noopener">{tr('Pobierz')}</a>{/if}</div>
	{/if}
</article>

<style>
	h3 a { color: var(--ink); text-decoration: none; }
	h3 a:hover { color: var(--gold-ink); }
	.ver { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
	p { margin: 0; }
</style>
