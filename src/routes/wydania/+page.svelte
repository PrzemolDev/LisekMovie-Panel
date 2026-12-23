<script>
	import { useTr } from '#lib/i18n.js';
	import Help from '#lib/components/Help.svelte';
	import Release from '#lib/components/Release.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Confirm from '#lib/components/Confirm.svelte';
	import { invalidateAll } from '$app/navigation';
	import { ago, plural } from '#lib/format.js';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	import Icon from '#lib/components/Icon.svelte';
	import Status from '#lib/components/Status.svelte';
	import Bars from '#lib/components/look/Bars.svelte';
	import CheckNow from '#lib/components/look/CheckNow.svelte';
	import Facts from '#lib/components/look/Facts.svelte';
	import Head from '#lib/components/look/Head.svelte';
	import Ring from '#lib/components/look/Ring.svelte';
	const adv = $derived(data.mode === 'advanced');
	let repo = $state('');
	$effect(() => { repo = data.initialRepo || data.repos.find((/** @type {any} */ r) => r.kind !== 'plugin')?.full_name || ''; });
	const r = $derived(data.repos.find((/** @type {any} */ x) => x.full_name === repo));
	const rd = $derived(r?.readiness);
	const versions = $derived(r ? [...new Set([...r.releases.filter((/** @type {any} */ x) => !x.draft && !x.helper).map((/** @type {any} */ x) => x.tag), ...r.tags])].filter((t) => /^v?\d/.test(t)) : []);

	// Verdict for the whole page: which apps have changes waiting and whether any version numbers disagree.
	const waiting = $derived(data.repos.filter((/** @type {any} */ x) => x.ahead > 0));
	const mismatched = $derived(data.repos.filter((/** @type {any} */ x) => x.versionIssues.some((/** @type {any} */ i) => i.level === 'warn')));
	const pageV = $derived(
		mismatched.length
			? { level: 'warn', title: `Numery wersji się nie zgadzają: ${mismatched.map((/** @type {any} */ x) => x.label).join(', ')}`, text: 'Numer w kodzie różni się od wydanego. Szczegóły niżej, po wybraniu aplikacji.' }
			: waiting.length
				? { level: 'info', title: `Zmiany czekają na wydanie: ${waiting.map((/** @type {any} */ x) => x.label).join(', ')}`, text: 'Te aplikacje mają nowy kod, którego ludzie jeszcze nie dostali. Wybierz aplikację, żeby sprawdzić, czy jest gotowa do wydania.' }
				: { level: 'ok', title: 'Wszystko wydane', text: 'Każda aplikacja ma wydaną najnowszą wersję kodu. Nic nie czeka.' }
	);
	let base = $state(''), head = $state('');
	/** @type {any} */
	let cmp = $state(null);
	let cmpErr = $state('');
	$effect(() => { if (r) { head = r.branch; base = versions[0] ?? ''; cmp = null; cmpErr = ''; } });
	async function compare() {
		cmp = null; cmpErr = '';
		const res = await fetch(`/api/compare?repo=${encodeURIComponent(repo)}&base=${encodeURIComponent(base)}&head=${encodeURIComponent(head)}`);
		if (res.ok) cmp = await res.json(); else cmpErr = (await res.json().catch(() => ({}))).message ?? 'Nie udało się porównać.';
	}
	// Modern look.
	const plugins = $derived(data.repos.filter((/** @type {any} */ x) => x.kind === 'plugin'));
	const published = $derived((r?.releases ?? []).filter((/** @type {any} */ x) => !x.draft && !x.helper));
	const current = $derived(published.find((/** @type {any} */ x) => x.tag.replace(/^v/, '') === String(r?.versions.release ?? '').replace(/^v/, '')));
	const downloads = (/** @type {any} */ x) => x.assets.reduce((/** @type {number} */ n, /** @type {any} */ a) => n + a.downloads, 0);
	const okChecks = $derived(rd ? rd.checks.filter((/** @type {any} */ c) => c.level === 'ok').length : 0);
	const tr = useTr();
</script>

<svelte:head><title>{tr("Wersje i wydania · LisekMovie Panel")}</title></svelte:head>

{#snippet table()}
	<div class="card flat overview scroll">
		<table class="stack">
			<thead><tr><th>{tr("Aplikacja")}</th><th>{tr("Wydana wersja")}</th><th>{tr("Kiedy")}</th><th>{tr("W kodzie")}</th><th>{tr("Czeka na wydanie")}</th><th>{tr("Proponowana")}</th></tr></thead>
			<tbody>
				{#each data.repos as x}
					<tr class:sel={x.full_name === repo} onclick={() => (repo = x.full_name)}>
						<td><button class="link" aria-pressed={x.full_name === repo} onclick={() => (repo = x.full_name)}>{tr(x.label)}</button></td>
						<td class="num"><b>{tr(x.versions.release ?? x.versions.tag ?? '—')}</b>{#if x.releases[0]?.pre}{tr(' ')}<span class="chip">{tr("testowa")}</span>{/if}</td>
						<td>{tr(x.releases.find((/** @type {any} */ y) => y.tag === x.versions.release) ? ago(x.releases.find((/** @type {any} */ y) => y.tag === x.versions.release).date) : '—')}</td>
						<td class="num">{tr(x.versions.code ?? '—')}{#if x.versionIssues.some((/** @type {any} */ i) => i.level === 'warn')}{tr(' ')}<Status s="warn" text="nie zgadza się" />{/if}</td>
						<td>{#if x.ahead > 0}<Status s="info" text="{x.ahead} {plural(x.ahead, 'zmiana', 'zmiany', 'zmian')}" />{:else}<Status s="ok" text="nic" />{/if}</td>
						<td class="num">{tr(x.ahead > 0 ? 'v' + x.next.version : '—')}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/snippet}

{#snippet issues()}
	{#each r.versionIssues as i}<div class="gap"><Verdict v={{ level: i.level, title: i.level === 'warn' ? 'Numery wersji się nie zgadzają' : 'Dobrze wiedzieć', text: i.text, next: i.level === 'warn' ? 'Pokaż to Claude’owi albo programiście, żeby poprawił numer.' : '' }} compact /></div>{/each}
{/snippet}

{#snippet checks()}
	<ul class="checks">
				{#each rd.checks as c}
					<li class="lvl-{c.level}"><span class="ci"><Icon name={c.level} size={18} /></span><div><b>{tr(c.label)}</b><div class="small mute2">{tr(c.text)}</div></div></li>
				{/each}
			</ul>
{/snippet}

{#snippet release()}
	{#if form?.relError}<p class="err" role="alert">{tr(form.relError)}</p>{/if}
			{#if data.actionsEnabled && rd.tag && (rd.ready || !versions.includes(rd.tag))}
				<Confirm action="?/release" primary totp icon="rocket" blocked={rd.ready ? null : 'Najpierw popraw punkty oznaczone wyżej.'} okText="Tag {rd.tag} utworzony. GitHub buduje wydanie." label="Wydaj {rd.tag}" text="Panel utworzy tag {rd.tag} na najnowszej zmianie ({rd.shaShort}). GitHub sam zbuduje pliki dla wszystkich systemów i opublikuje wydanie, zwykle w 15–40 minut. Ludzie dostaną powiadomienie o aktualizacji. Tego nie da się łatwo cofnąć." fields={{ repo: r.full_name, tag: rd.tag, sha: rd.sha }} onDone={() => setTimeout(invalidateAll, 5000)} />
			{/if}
			{#if rd.ready}
				{#if !data.actionsEnabled}
					<p class="small mute">{tr("Wydanie robi się, wysyłając tag")} {tr(rd.tag)} {tr("(z komputera albo na GitHubie: Releases → Draft a new release). Panel może to zrobić sam, gdy włączysz akcje (instrukcja docs/USER-GUIDE.md, część „Actions”).")}</p>
				{/if}
			{:else if r.ahead > 0}
				<p class="small mute">{tr("Proponowany numer następnej wersji:")} <b>{tr("v")}{tr(r.next.version)}</b> <Help text="Numer wersji ma 3 części: GŁÓWNA.ŚREDNIA.POPRAWKA. Poprawki podnoszą ostatnią cyfrę (0.4.4 → 0.4.5), nowe funkcje środkową (0.4.4 → 0.5.0), a zmiany psujące zgodność pierwszą (przed 1.0 środkową)." />. {tr(r.next.why)}</p>
			{/if}
{/snippet}

{#snippet compareForm()}
	<div class="row">
				<label class="inl">{tr("Od")} <select bind:value={base}>{#each versions as t}<option value={t}>{tr(t)}</option>{/each}</select></label>
				<label class="inl">{tr("do")} <select bind:value={head}><option value={r.branch}>{tr("obecny kod (")}{tr(r.branch)})</option>{#each versions as t}<option value={t}>{tr(t)}</option>{/each}</select></label>
				<button onclick={compare} disabled={!base || base === head}>{tr("Porównaj")}</button>
			</div>
			{#if cmpErr}<p class="err">{tr(cmpErr)}</p>{/if}
			{#if cmp}
				<p>{tr(cmp.ahead)} {tr(plural(cmp.ahead, 'zmiana', 'zmiany', 'zmian'))}{tr(adv ? `, ${cmp.files} zmienionych plików` : '')}. <a href={cmp.url} target="_blank" rel="noopener">{tr("Zobacz na GitHubie")}</a></p>
				<ul class="list">{#each cmp.commits as c}<li><span class="who" title={tr(c.byClaude ? 'Claude' : 'człowiek')}><Icon name={c.byClaude ? 'bot' : 'user'} size={16} /></span><a href={c.url} target="_blank" rel="noopener">{tr(c.message)}</a><span class="small mute">{tr(adv ? c.sha + ' · ' : '')}{tr(c.byClaude ? 'Claude' : c.author)} · {tr(ago(c.date))}</span></li>{/each}</ul>
			{/if}
{/snippet}

{#if data.look === 'classic'}
	<section class="section">
		<h1>{tr("Wersje i wydania")}</h1>
		<p class="lede">{tr("Wydanie (release) to gotowa wersja programu z plikami do pobrania dla ludzi. Tu widać, jaka wersja jest wydana, co czeka na wydanie i czy numery wersji się zgadzają.")}</p>
		<Verdict hero v={pageV} />

		{@render table()}
	</section>

	{#if r}
		<section class="section">
			<header><h2>{tr(r.label)}</h2><a class="btn ghost" href="/app/{r.full_name}">{tr("Szczegóły aplikacji")}<Icon name="chevron" size={16} /></a></header>
			{@render issues()}

			{#if rd}
			<div class="card ready">
				<h3>{tr("Gotowe do wydania?")} <Help text="Lista rzeczy, które warto sprawdzić przed wydaniem nowej wersji. Gdy wszystko jest zielone, można wydawać bez obaw." /></h3>
				<Verdict compact v={{ level: rd.level, title: rd.title }} />
				{@render checks()}
				{@render release()}
			</div>
			{/if}

			<div class="card compare">
				<h3>{tr("Porównaj dwie wersje")} <Help text="Pokazuje listę zmian między dwiema wersjami, np. co nowego jest w 0.4.4 w porównaniu z 0.4.3." /></h3>
				{@render compareForm()}
			</div>

			<h3 class="relh">{tr("Historia wydań")}</h3>
			{#each r.releases as rel, i}<div class="gap"><Release {rel} {adv} open={i === 0} /></div>{:else}<p class="mute">{tr("To repo nie ma jeszcze żadnego wydania.")}</p>{/each}
		</section>
	{/if}
{:else}
	<div class="lk">
		<Head title="Wersje i wydania" text="Co ludzie mają zainstalowane i co czeka na wydanie." help="Wydanie (release) to gotowa wersja programu z plikami do pobrania dla ludzi. Tu widać, jaka wersja jest wydana, co czeka na wydanie i czy numery wersji się zgadzają."><CheckNow /></Head>
		<div class="lk-tabs" role="group" aria-label={tr("Aplikacja")}>
			{#each data.repos.filter((/** @type {any} */ x) => x.kind !== 'plugin') as x (x.full_name)}
				<button class:on={x.full_name === repo} aria-pressed={x.full_name === repo} onclick={() => (repo = x.full_name)}><Icon name={x.icon} size={16} />{tr(x.label)}{#if x.readiness?.ready}<span class="chip lvl-ok"><Icon name="ok" size={13} />{tr("gotowa")}</span>{/if}</button>
			{/each}
			{#if plugins.length}
				<select class="plug" class:on={r?.kind === 'plugin'} aria-label={tr("Pluginy")} value={r?.kind === 'plugin' ? repo : ''} onchange={(e) => { if (e.currentTarget.value) repo = e.currentTarget.value; }}><option value="">{tr("Pluginy…")}</option>{#each plugins as x (x.full_name)}<option value={x.full_name}>{tr(x.label)}</option>{/each}</select>
			{/if}
		</div>
		{#if r}
			<Facts items={[
				['tag', 'Wydana wersja', r.versions.release ?? r.versions.tag ?? 'jeszcze żadna'],
				['commit', 'Czeka na wydanie', r.ahead > 0 ? `${r.ahead} ${plural(r.ahead, 'zmiana', 'zmiany', 'zmian')}` : 'nic', 'run'],
				['download', 'Pobrania tej wersji', current ? downloads(current) : '—', 'ok']
			]} />
			{#if rd}<Verdict hero v={{ level: rd.level, title: `${r.label}: ${rd.title}`, text: form?.relOk ?? '' }} />{/if}
			{@render issues()}
			<div class="lk-split">
				{#if rd}
					<section class="card lk-card">
						<div class="lk-t"><Icon name="rocket" /><h3>{tr("Gotowe do wydania?")}</h3><Help text="Lista rzeczy, które warto sprawdzić przed wydaniem nowej wersji. Gdy wszystko jest zielone, można wydawać bez obaw." /></div>
						<Ring pct={(okChecks / rd.checks.length) * 100} value={`${okChecks} z ${rd.checks.length}`} note="punktów w porządku" level={rd.level} />
						{@render checks()}
						<div class="rel">{@render release()}</div>
					</section>
				{/if}
				<section class="card lk-card">
					<div class="lk-t"><Icon name="download" /><h3>{tr("Pobrania wersji")}</h3><Help text="Ile razy pobrano pliki każdej z ostatnich wersji. GitHub podaje tylko sumę, bez podziału na dni." /></div>
					{#if published.length}
						<Bars rows={published.slice(0, 5).map((/** @type {any} */ x) => ({ label: x.tag, value: String(downloads(x)), n: downloads(x), note: ago(x.date) }))} />
					{:else}<p class="mute small">{tr("To repo nie ma jeszcze żadnego wydania.")}</p>{/if}
					<div class="lk-links"><a href="/app/{r.full_name}">{tr("Szczegóły aplikacji")}</a><a href={r.url} target="_blank" rel="noopener">{tr("GitHub")}</a></div>
				</section>
			</div>
			<section class="card lk-card">
				<div class="lk-t"><Icon name="sort" /><h3>{tr("Porównaj dwie wersje")}</h3><Help text="Pokazuje listę zmian między dwiema wersjami, np. co nowego jest w 0.4.4 w porównaniu z 0.4.3." /></div>
				{@render compareForm()}
			</section>
			<div class="lk-h"><h2>{tr("Historia wydań")}</h2></div>
			{#each r.releases as rel, i (rel.tag + rel.date)}<Release {rel} {adv} open={i === 0} />{:else}<p class="mute">{tr("To repo nie ma jeszcze żadnego wydania.")}</p>{/each}
		{/if}
		<details class="card all"><summary>{tr("Wszystkie aplikacje w jednej tabeli")}</summary>{@render table()}</details>
	</div>
{/if}

<style>
	tr { cursor: pointer; }
	tr.sel td { background: color-mix(in srgb, var(--gold) 10%, transparent); }
	.link { border: 0; background: none; padding: 0; min-height: 40px; color: var(--gold-ink); font-weight: 600; }
	.gap { margin-top: 10px; }
	.compare { margin-top: 14px; display: flex; flex-direction: column; gap: 10px; }
	.inl { display: flex; gap: 8px; align-items: center; margin: 0; font-weight: 400; }
	.inl select { width: auto; }
	.relh { margin: 24px 0 6px; }
	.list { list-style: none; padding: 0; margin: 0; max-height: 400px; overflow: auto; }
	.list li { display: flex; gap: 10px; align-items: baseline; padding: 6px 0; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
	.list a { color: var(--ink); flex: 1 1 240px; text-decoration: none; }
	.overview { padding: 0; margin-top: 16px; }
	.overview td:first-child, .overview th:first-child { padding-left: 16px; }
	.ready { margin: 12px 0; display: grid; gap: 12px; justify-items: start; }
	.ready > :global(.verdict) { justify-self: stretch; }
	.checks { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }
	.checks li { display: flex; gap: 10px; align-items: flex-start; }
	.lk .checks :global(svg) { flex: none; }
	.ci { color: var(--ci); display: inline-flex; margin-top: 2px; }
	.mute2 { color: var(--ink-2); }
	.who { color: var(--ink-3); display: inline-flex; align-self: center; }
	.lk .overview { margin-top: 12px; border: 0; }
	.lk .gap { margin: 0; }
	.rel:empty { display: none; }
	.plug { width: auto; min-height: 44px; border-color: transparent; background: transparent; color: var(--ink-3); }
	.plug.on { background: var(--gold-soft); color: var(--gold-ink); }
	.lk-tabs .chip { height: 22px; padding: 0 8px; }
</style>
