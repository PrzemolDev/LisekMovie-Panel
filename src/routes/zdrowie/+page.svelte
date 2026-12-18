<script>
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import { LEVEL_ICON } from '#lib/format.js';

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
	<Verdict v={verdict} />
</section>

<section class="section">
	<div class="scroll">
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
					<tr class="lvl-{r.health?.level ?? 'info'}">
						<td><a href="#h-{r.label}"><Icon name={r.icon} size={16} /> {r.label}</a></td>
						<td><b class="score">{r.health?.score ?? '—'}</b></td>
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
				<div class="row"><Icon name={r.icon} size={18} /><b>{r.label}</b><a class="small" href="/app/{r.full_name}">szczegóły</a></div>
				{#if !r.health}
					<p class="mute small">Jeszcze sprawdzam…</p>
				{:else if r.health.items.length}
					<ul>
						{#each r.health.items as it}
							<li class="lvl-{it.level}"><span aria-hidden="true">{LEVEL_ICON[it.level] ?? 'ℹ️'}</span> <b>{it.title}</b><br /><span class="small">{it.text}</span></li>
						{/each}
					</ul>
				{:else}
					<p class="ok">✅ Nic do poprawy.</p>
				{/if}
			</div>
		{/each}
	</div>
</section>

<style>
	.score { color: var(--c); font-size: 18px; }
	ul { list-style: none; padding: 0; margin: 8px 0 0; display: grid; gap: 8px; }
	li b { color: var(--c); }
	.row { display: flex; gap: 8px; align-items: center; }
	.row a { margin-left: auto; }
	td a { color: var(--ink); }
</style>
