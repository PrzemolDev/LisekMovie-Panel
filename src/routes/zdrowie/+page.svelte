<script>
	import { useTr } from '#lib/i18n.js';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Status from '#lib/components/Status.svelte';
	import CheckNow from '#lib/components/look/CheckNow.svelte';
	import Facts from '#lib/components/look/Facts.svelte';
	import Head from '#lib/components/look/Head.svelte';
	import Ring from '#lib/components/look/Ring.svelte';

	/** @type {{ data: any }} */
	let { data } = $props();
	const adv = $derived(data.mode === 'advanced');
	const bad = $derived(data.repos.filter((/** @type {any} */ r) => r.health?.level === 'bad').length);
	const warn = $derived(data.repos.filter((/** @type {any} */ r) => r.health?.level === 'warn').length);
	const verdict = $derived(
		bad
			? { level: 'bad', title: `${bad} ${bad === 1 ? 'repozytorium ma' : 'repozytoria mają'} ważne alerty bezpieczeństwa`, text: 'Któraś biblioteka ma znaną dziurę. Szczegóły są niżej.', next: 'Co dalej: pokaż to Claude’owi albo programiście („zaktualizuj biblioteki w …”).' }
			: warn
				? { level: 'warn', title: 'Kilka rzeczy do uporządkowania', text: 'Nic pilnego, ale warto to kiedyś poprawić.', next: 'Lista jest przy każdym repozytorium niżej.' }
				: { level: 'ok', title: 'Repozytoria są w dobrej formie', text: 'Brak ważnych alertów bezpieczeństwa i braków w dokumentach.', next: 'Nic nie musisz robić.' }
	);
	/** @param {any} a */
	const alertText = (a) => (!a ? '—' : a.unknown === 'permission' ? 'brak dostępu' : a.unknown ? 'wyłączone' : a.total ? `${a.critical + a.high} ważnych / ${a.total}` : 'brak');
	// Modern look: cards for the apps, one list of things to do for everything (the same thing in several repos is one row).
	const apps = $derived(data.repos.filter((/** @type {any} */ r) => r.kind !== 'plugin'));
	const checked = $derived(data.repos.filter((/** @type {any} */ r) => r.health?.score != null));
	const average = $derived(checked.length ? Math.round(checked.reduce((/** @type {number} */ n, /** @type {any} */ r) => n + r.health.score, 0) / checked.length) : null);
	const known = $derived(checked.filter((/** @type {any} */ r) => r.health.alerts && !r.health.alerts.unknown));
	const found = $derived(known.reduce((/** @type {number} */ n, /** @type {any} */ r) => n + r.health.alerts.total, 0));
	// "None" only when GitHub really checks every repository.
	const alertSum = $derived(!checked.length ? '—' : found ? String(found) : known.length === checked.length ? 'brak' : known.length ? `brak, sprawdzane ${known.length} z ${checked.length}` : 'niesprawdzane');
	const alertLevel = $derived(found ? (bad ? 'bad' : 'warn') : known.length && known.length === checked.length ? 'ok' : 'info');
	const todo = $derived.by(() => {
		/** @type {Map<string, any>} */
		const by = new Map();
		for (const r of data.repos) for (const it of r.health?.items ?? []) {
			const t = by.get(it.title + it.text) ?? { ...it, apps: [] };
			t.apps.push(r.label);
			by.set(it.title + it.text, t);
		}
		const rank = /** @type {Record<string, number>} */ ({ bad: 0, warn: 1 });
		return [...by.values()].sort((a, b) => (rank[a.level] ?? 2) - (rank[b.level] ?? 2) || b.apps.length - a.apps.length);
	});
	const tr = useTr();
</script>

<svelte:head><title>{tr("Zdrowie · LisekMovie Panel")}</title></svelte:head>

{#snippet items(/** @type {any} */ r)}
	{#if !r.health}
					<p class="mute small">{tr("Jeszcze sprawdzam…")}</p>
				{:else if r.health.items.length}
					<ul>
						{#each r.health.items as it}
							<li class="lvl-{it.level}"><span class="ii"><Icon name={it.level in { ok: 1, warn: 1, bad: 1 } ? it.level : 'info'} size={16} /></span><div><b>{tr(it.title)}</b><div class="small">{tr(it.text)}</div></div></li>
						{/each}
					</ul>
				{:else}
					<p class="okline"><Icon name="ok" size={16} />{tr("Nic do poprawy.")}</p>
				{/if}
{/snippet}

{#snippet table()}
	<table class="stack">
			<thead>
				<tr>
					<th>{tr("Repozytorium")}</th>
					<th>{tr("Ocena")} <Help text="100 = nic do poprawy. Ważny alert bezpieczeństwa odejmuje dużo, brak drobnego pliku mało." /></th>
					<th>{tr("Alerty bezpieczeństwa")} <Help text="Dependabot to automat GitHuba, który sprawdza, czy biblioteki używane przez program mają znane dziury. Ważne = krytyczne i wysokie." /></th>
					<th>{tr("Aktualizacje bibliotek")} <Help text="Gotowe zmiany od Dependabota (pull requesty) podnoszące wersje bibliotek." /></th>
					<th>{tr("Licencja")}</th>
					{#if adv}<th>{tr("GitHub %")} <Help text="Ocena „Community profile” liczona przez GitHuba (README, licencja, zasady współpracy itp.)." /></th>{/if}
				</tr>
			</thead>
			<tbody>
				{#each data.repos as r (r.full_name)}
					<tr>
						<td><a href="#h-{r.label}"><Icon name={r.icon} size={16} /> {tr(r.label)}</a></td>
						<td><span class="sc lvl-{r.health?.level ?? 'info'}"><Icon name={r.health?.level ?? 'info'} size={15} /><b class="num">{tr(r.health?.score ?? '—')}</b></span></td>
						<td>{#if r.health?.alerts?.url && r.health.alerts.total}<a href={r.health.alerts.url} target="_blank" rel="noopener">{tr(alertText(r.health.alerts))}</a>{:else}{tr(alertText(r.health?.alerts))}{/if}</td>
						<td>{tr(r.health?.depPrs ? r.health.depPrs : 'brak')}</td>
						<td>{tr(r.license ?? '—')}</td>
						{#if adv}<td>{tr(r.health?.percent ?? '—')}</td>{/if}
					</tr>
				{/each}
			</tbody>
		</table>
{/snippet}

{#if data.look === 'classic'}
	<section class="section">
		<header><h1>{tr("Zdrowie repozytoriów")}</h1><Help text="Zdrowie to rzeczy poza samym kodem: czy używane biblioteki nie mają znanych dziur, czy GitHub proponuje ich aktualizacje, czy jest licencja i opis. Panel sprawdza to co 10 minut." /></header>
		<Verdict hero v={verdict} />
	</section>

	<section class="section">
		<div class="card flat scroll tbl">
			{@render table()}
		</div>
	</section>

	<section class="section">
		<header><h2>{tr("Do zrobienia")}</h2></header>
		<div class="grid">
			{#each data.repos as r (r.full_name)}
				<div class="card" id="h-{r.label}">
					<div class="hd"><Icon name={r.icon} size={18} /><b>{tr(r.label)}</b>{#if r.health}<Status s={r.health.level} text={r.health.level === 'ok' ? 'w formie' : r.health.level === 'bad' ? 'pilne' : 'do poprawy'} />{/if}<a class="btn ghost" href="/app/{r.full_name}">{tr("Szczegóły")}<Icon name="chevron" size={15} /></a></div>
					{@render items(r)}
				</div>
			{/each}
		</div>
	</section>
{:else}
	<div class="lk">
		<Head title="Zdrowie repozytoriów" text="Bezpieczeństwo, aktualne biblioteki i dokumenty każdej aplikacji." help="Zdrowie to rzeczy poza samym kodem: czy używane biblioteki nie mają znanych dziur, czy GitHub proponuje ich aktualizacje, czy jest licencja i opis. Panel sprawdza to co 10 minut."><CheckNow /></Head>
		<Facts items={[
			['gauge', 'Średnia ocena', average == null ? '—' : `${average} na 100`, bad ? 'bad' : warn ? 'warn' : 'ok'],
			['shield', 'Alerty bezpieczeństwa', alertSum, alertLevel],
			['list', 'Do zrobienia', todo.length]
		]} />
		<Verdict hero v={{ ...verdict, next: undefined }} />
		<div class="lk-h"><h2>{tr("Ocena")}</h2><Help text="100 = nic do poprawy. Ważny alert bezpieczeństwa odejmuje dużo, brak drobnego pliku mało." /></div>
		<div class="lk-3">
			{#each apps as r (r.full_name)}
				<section class="card lk-card" id="h-{r.label}">
					<div class="lk-t"><Icon name={r.icon} /><h3>{tr(r.label)}</h3>{#if r.health}<Status s={r.health.level} text={r.health.level === 'ok' ? 'w formie' : r.health.level === 'bad' ? 'pilne' : 'do poprawy'} />{/if}</div>
					{#if r.health}
						<Ring pct={r.health.score ?? 0} value={String(r.health.score ?? '—')} note="na 100 punktów" level={r.health.level} />
						<div class="lk-pair"><span>{tr("Alerty bezpieczeństwa")}</span><span>{#if r.health.alerts?.url && r.health.alerts.total}<a href={r.health.alerts.url} target="_blank" rel="noopener">{tr(alertText(r.health.alerts))}</a>{:else}{tr(alertText(r.health.alerts))}{/if}</span></div>
						<div class="lk-pair"><span>{tr("Aktualizacje bibliotek")}</span><span>{tr(r.health.depPrs ? `czeka ${r.health.depPrs}` : 'nic nie czeka')}</span></div>
						<div class="lk-pair"><span>{tr("Licencja")}</span><span>{tr(r.license ?? '—')}</span></div>
						{#if adv}<div class="lk-pair"><span>{tr("GitHub %")}</span><span>{tr(r.health.percent ?? '—')}</span></div>{/if}
					{:else}<p class="mute small">{tr("Jeszcze sprawdzam…")}</p>{/if}
					<div class="lk-links"><a href="/app/{r.full_name}">{tr("Szczegóły")}</a></div>
				</section>
			{/each}
		</div>
		<div class="lk-h"><h2>{tr("Co poprawi ocenę")}</h2><span class="small mute">{tr("od najważniejszej")}</span></div>
		<section class="card">
			<ul class="lk-list">
				{#each todo as t}
					<li class="lvl-{t.level}"><span class="lk-tile"><Icon name={t.level in { ok: 1, warn: 1, bad: 1 } ? t.level : 'info'} size={18} /></span><div class="b"><b>{tr(t.title)}</b><span class="d">{tr(t.text)}</span><span class="d who">{tr("Dotyczy:")} {t.apps.map((/** @type {string} */ a) => tr(a)).join(', ')}</span></div></li>
				{:else}<li><p class="lk-empty"><Icon name="ok" size={18} />{tr("Nic do poprawy.")}</p></li>{/each}
			</ul>
		</section>
		<details class="card"><summary>{tr("Wszystkie repozytoria w jednej tabeli")}</summary><div class="scroll">{@render table()}</div></details>
	</div>
{/if}

<style>
	.tbl { padding: 0; }
	.tbl td:first-child, .tbl th:first-child { padding-left: 16px; }
	.sc { display: inline-flex; gap: 6px; align-items: center; color: var(--ci); font-size: var(--t-md); }
	ul { list-style: none; padding: 0; margin: 10px 0 0; display: grid; gap: 10px; }
	li { display: flex; gap: 8px; align-items: flex-start; }
	.ii { color: var(--ci); display: inline-flex; margin-top: 2px; flex: none; }
	.hd { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
	.hd a { margin-left: auto; min-height: 36px; padding: 0 6px; }
	.hd { flex-wrap: nowrap; }
	.okline { display: flex; gap: 6px; align-items: center; color: var(--ok-ink); margin-top: 10px; }
	td a { color: var(--ink); display: inline-flex; gap: 6px; align-items: center; }
	.lk-list { margin: 0; display: block; }
	.who { color: var(--ink-2); }
</style>
