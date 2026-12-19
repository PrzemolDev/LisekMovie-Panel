<script>
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Status from '#lib/components/Status.svelte';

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
</script>

<svelte:head><title>Zdrowie · LisekMovie Panel</title></svelte:head>

<section class="section">
	<header><h1>Zdrowie repozytoriów</h1><Help text="Zdrowie to rzeczy poza samym kodem: czy używane biblioteki nie mają znanych dziur, czy GitHub proponuje ich aktualizacje, czy jest licencja i opis. Panel sprawdza to co 10 minut." /></header>
	<Verdict hero v={verdict} />
</section>

<section class="section">
	<div class="card flat scroll tbl">
		<table class="stack">
			<thead>
				<tr>
					<th>Repozytorium</th>
					<th>Ocena <Help text="100 = nic do poprawy. Ważny alert bezpieczeństwa odejmuje dużo, brak drobnego pliku mało." /></th>
					<th>Alerty bezpieczeństwa <Help text="Dependabot to automat GitHuba, który sprawdza, czy biblioteki używane przez program mają znane dziury. Ważne = krytyczne i wysokie." /></th>
					<th>Aktualizacje bibliotek <Help text="Gotowe zmiany od Dependabota (pull requesty) podnoszące wersje bibliotek." /></th>
					<th>Licencja</th>
					{#if adv}<th>GitHub % <Help text="Ocena „Community profile” liczona przez GitHuba (README, licencja, zasady współpracy itp.)." /></th>{/if}
				</tr>
			</thead>
			<tbody>
				{#each data.repos as r (r.full_name)}
					<tr>
						<td><a href="#h-{r.label}"><Icon name={r.icon} size={16} /> {r.label}</a></td>
						<td><span class="sc lvl-{r.health?.level ?? 'info'}"><Icon name={r.health?.level ?? 'info'} size={15} /><b class="num">{r.health?.score ?? '—'}</b></span></td>
						<td>{#if r.health?.alerts?.url && r.health.alerts.total}<a href={r.health.alerts.url} target="_blank" rel="noopener">{alertText(r.health.alerts)}</a>{:else}{alertText(r.health?.alerts)}{/if}</td>
						<td>{r.health?.depPrs ? r.health.depPrs : 'brak'}</td>
						<td>{r.license ?? '—'}</td>
						{#if adv}<td>{r.health?.percent ?? '—'}</td>{/if}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

<section class="section">
	<header><h2>Do zrobienia</h2></header>
	<div class="grid">
		{#each data.repos as r (r.full_name)}
			<div class="card" id="h-{r.label}">
				<div class="hd"><Icon name={r.icon} size={18} /><b>{r.label}</b>{#if r.health}<Status s={r.health.level} text={r.health.level === 'ok' ? 'w formie' : r.health.level === 'bad' ? 'pilne' : 'do poprawy'} />{/if}<a class="btn ghost" href="/app/{r.full_name}">Szczegóły<Icon name="chevron" size={15} /></a></div>
				{#if !r.health}
					<p class="mute small">Jeszcze sprawdzam…</p>
				{:else if r.health.items.length}
					<ul>
						{#each r.health.items as it}
							<li class="lvl-{it.level}"><span class="ii"><Icon name={it.level in { ok: 1, warn: 1, bad: 1 } ? it.level : 'info'} size={16} /></span><div><b>{it.title}</b><div class="small">{it.text}</div></div></li>
						{/each}
					</ul>
				{:else}
					<p class="okline"><Icon name="ok" size={16} />Nic do poprawy.</p>
				{/if}
			</div>
		{/each}
	</div>
</section>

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
</style>
