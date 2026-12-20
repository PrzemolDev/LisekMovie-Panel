<!-- Recent happenings across all repos, newest first, grouped by day ("Dziś", "Wczoraj", date), with filters. -->
<script>
	import { useTr, dateLocale } from '#lib/i18n.js';
	import Icon from './Icon.svelte';
	import { ago, when } from '#lib/format.js';
	/** @type {{ events: any[], repos: {full_name: string, label: string}[], limit?: number, filters?: boolean }} */
	let { events, repos, limit = 30, filters = true } = $props();

	let repo = $state('');
	let type = $state('');
	let range = $state('7');
	let who = $state('');
	let q = $state('');
	let shown = $state(30);
	$effect(() => {
		shown = limit;
	});

	const TYPES = { release: 'Nowe wersje', commit: 'Zmiany w kodzie', ci: 'Wyniki testów' };
	const filtered = $derived(
		events
			.filter((e) => {
				if (!filters) return true;
				if (repo && e.repo !== repo) return false;
				if (type && e.type !== type) return false;
				if (range && Date.now() - new Date(e.at).getTime() > Number(range) * 864e5) return false;
				if (who === 'claude' && !(e.type === 'commit' && e.byClaude)) return false;
				if (who === 'human' && !(e.type === 'commit' && !e.byClaude)) return false;
				if (q && !(e.title + ' ' + e.text + ' ' + e.label).toLowerCase().includes(q.toLowerCase())) return false;
				return true;
			})
			.sort((a, b) => +new Date(b.at) - +new Date(a.at))
	);
	const dayOf = (/** @type {string} */ iso) => new Date(iso).toLocaleDateString('sv-SE');
	/** "Dziś", "Wczoraj" or "środa, 16 grudnia". */
	function dayLabel(/** @type {string} */ iso) {
		const d = dayOf(iso);
		if (d === dayOf(new Date().toISOString())) return 'Dziś';
		if (d === dayOf(new Date(Date.now() - 864e5).toISOString())) return 'Wczoraj';
		return new Date(iso).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
	}
	const icon = (/** @type {any} */ e) => (e.type === 'release' ? 'tag' : e.type === 'commit' ? (e.byClaude ? 'bot' : 'commit') : e.level);
	const tone = (/** @type {any} */ e) => (e.type === 'release' ? 'gold' : e.type === 'commit' ? 'plain' : 'lvl-' + e.level);
	const hhmm = (/** @type {string} */ iso) => new Date(iso).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
	const tr = useTr();
</script>

{#if filters}
	<div class="filters">
		<select bind:value={repo} aria-label={tr("Aplikacja")}><option value="">{tr("Wszystkie aplikacje")}</option>{#each repos as r}<option value={r.full_name}>{tr(r.label)}</option>{/each}</select>
		<select bind:value={type} aria-label={tr("Rodzaj")}><option value="">{tr("Wszystko")}</option>{#each Object.entries(TYPES) as [k, v]}<option value={k}>{tr(v)}</option>{/each}</select>
		<select bind:value={range} aria-label={tr("Okres")}><option value="1">{tr("Ostatnia doba")}</option><option value="7">{tr("Ostatni tydzień")}</option><option value="30">{tr("Ostatni miesiąc")}</option><option value="">{tr("Cały czas")}</option></select>
		<select bind:value={who} aria-label={tr("Autor")}><option value="">{tr("Każdy autor")}</option><option value="human">{tr("Ludzie")}</option><option value="claude">{tr("Claude")}</option></select>
		<input type="search" bind:value={q} placeholder={tr("Szukaj…")} aria-label={tr("Szukaj")} />
	</div>
{/if}

{#if !filtered.length}
	<div class="empty"><Icon name="calendar" size={22} /><p>{tr("Nic nie pasuje do filtrów. Zmień okres albo wyczyść wyszukiwanie.")}</p></div>
{:else}
	<ol class="tl">
		{#each filtered.slice(0, shown) as e, i}
			{#if i === 0 || dayOf(filtered[i - 1].at) !== dayOf(e.at)}<li class="day" aria-hidden="false"><h3>{tr(dayLabel(e.at))}</h3></li>{/if}
			<li class="ev">
				<span class="ic {tone(e)}" aria-hidden="true"><Icon name={icon(e)} size={15} stroke={2.2} /></span>
				<div class="b">
					<a href={e.url} target="_blank" rel="noopener">{tr(e.title)}</a>
					<div class="meta"><b>{tr(e.label)}</b> · {tr(e.text)}</div>
				</div>
				<time class="num" datetime={e.at} title={tr(`${when(e.at)} (${ago(e.at)})`)}>{tr(hhmm(e.at))}</time>
			</li>
		{/each}
	</ol>
	{#if filtered.length > shown}<button onclick={() => (shown += 50)}>{tr("Pokaż więcej (")}{tr(filtered.length - shown)})</button>{/if}
{/if}

<style>
	.filters { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin-bottom: 14px; }
	.tl { list-style: none; padding: 0; margin: 0 0 12px; display: flex; flex-direction: column; }
	.day h3 { margin: 14px 0 4px; font-size: var(--t-xs); font-weight: 600; color: var(--ink-3); text-transform: uppercase; letter-spacing: 0.05em; }
	.day:first-child h3 { margin-top: 0; }
	.ev { display: flex; gap: 12px; padding: 8px 0; align-items: flex-start; }
	.ic { flex: none; width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; background: var(--cs, var(--surface-2)); color: var(--ci, var(--ink-2)); }
	.ic.gold { background: var(--gold-soft); color: var(--gold-ink); }
	.b { flex: 1; line-height: 1.4; }
	.b a { color: var(--ink); text-decoration: none; font-weight: 500; }
	.b a:hover { color: var(--gold-ink); text-decoration: underline; }
	.meta { font-size: var(--t-xs); color: var(--ink-3); margin-top: 2px; }
	.meta b { color: var(--ink-2); font-weight: 600; }
	time { font-size: var(--t-xs); color: var(--ink-3); padding-top: 3px; }
	.empty { display: flex; gap: 12px; align-items: center; color: var(--ink-2); padding: 16px 0; }
	.empty p { margin: 0; }
</style>
