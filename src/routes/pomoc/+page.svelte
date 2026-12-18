<script>
	import Status from '#lib/components/Status.svelte';
	import { FAQ, GLOSSARY } from '#lib/glossary.js';
	let q = $state('');
	const g = $derived(GLOSSARY.filter(([t, d, e]) => !q || (t + d + e).toLowerCase().includes(q.toLowerCase())));
</script>

<svelte:head><title>Pomoc · LisekMovie Panel</title></svelte:head>

<section class="section">
	<h1>Pomoc</h1>
	<p class="lede">Wszystko, co trzeba wiedzieć, żeby korzystać z panelu, bez znajomości programowania.</p>
</section>

<section class="section">
	<h2>Co znaczą kolory i znaczki</h2>
	<dl class="legend">
		<dt>✅ <Status s="ok" /></dt><dd>Wszystko OK, nic nie musisz robić.</dd>
		<dt>⚠️ <Status s="cancelled" /></dt><dd>Uwaga, ale to nie błąd w programie (np. GitHub nie dał maszyny). Zwykle wystarczy ponowić.</dd>
		<dt>❌ <Status s="bad" /></dt><dd>Coś się zepsuło, trzeba sprawdzić. Przy każdym błędzie jest opis i podpowiedź, co dalej.</dd>
		<dt>⏳ <Status s="run" /></dt><dd>Właśnie trwa. Panel sam pokaże wynik.</dd>
		<dt><Status s="queued" /></dt><dd>Czeka na wolną maszynę GitHuba.</dd>
		<dt><Status s="skipped" /></dt><dd>Niepotrzebne tym razem, np. pakowanie, gdy nie ma wydania.</dd>
		<dt>🤖 / 👤</dt><dd>Zmianę w kodzie zrobił Claude / człowiek.</dd>
		<dt>?</dt><dd>Najedź myszką albo dotknij, żeby zobaczyć wyjaśnienie.</dd>
	</dl>
</section>

<section class="section">
	<h2>Najczęstsze pytania</h2>
	{#each FAQ as [qq, a]}<details class="card"><summary>{qq}</summary><p>{a}</p></details>{/each}
</section>

<section class="section">
	<header><h2>Słowniczek</h2><input class="search" bind:value={q} placeholder="Szukaj pojęcia…" aria-label="Szukaj pojęcia" /></header>
	<dl class="gl">
		{#each g as [t, d, e]}<dt>{t}</dt><dd>{d}<br /><span class="mute small">Przykład z LisekMovie: {e}</span></dd>{/each}
	</dl>
</section>

<style>
	.legend, .gl { display: grid; grid-template-columns: minmax(0, 13em) minmax(0, 1fr); gap: 10px 18px; margin: 0; }
	dt { font-weight: 600; } dd { margin: 0; }
	details { margin-bottom: 8px; padding: 12px 16px; }
	summary { cursor: pointer; font-weight: 600; }
	.search { max-width: 280px; }
	@media (max-width: 600px) { .legend, .gl { grid-template-columns: 1fr; } dd { margin-bottom: 10px; } }
</style>
