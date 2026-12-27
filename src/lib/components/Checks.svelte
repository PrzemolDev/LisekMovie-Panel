<!-- What was really checked about an added file. What nobody could check is said too, never hidden. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import Icon from './Icon.svelte';
	/** @type {{ checks: import('#lib/server/transfers.js').Checks }} */
	let { checks } = $props();
	const tr = useTr();
	/** @type {{ s: 'ok'|'bad'|'info', text: string }[]} */
	const list = $derived([
		checks.content === 'all' ? { s: /** @type {const} */ ('ok'), text: 'Zawartość zgodna z oryginałem' } : checks.tracks === true ? { s: /** @type {const} */ ('ok'), text: 'Długość i ścieżki zgodne z oryginałem' } : checks.tracks === false ? { s: /** @type {const} */ ('bad'), text: 'Długość albo ścieżki inne niż w oryginale' } : { s: /** @type {const} */ ('info'), text: 'Rozmiar się zgadza. Nie udało się potwierdzić całej zawartości' },
		...(checks.opens === undefined ? [] : [checks.opens ? { s: /** @type {const} */ ('ok'), text: 'Film się otwiera' } : checks.opens === false ? { s: /** @type {const} */ ('bad'), text: 'Film się nie otwiera' } : { s: /** @type {const} */ ('info'), text: 'Nie udało się sprawdzić, czy film się otwiera' }]),
		...(checks.server ? [{ s: /** @type {const} */ ('ok'), text: 'Serwer go pokazuje' }] : []),
		...(checks.pictures == null ? [] : [checks.pictures ? { s: /** @type {const} */ ('ok'), text: 'Ma plakat i baner' } : { s: /** @type {const} */ ('info'), text: 'Brakuje plakatu albo banera' }])
	]);
</script>

<ul class="checks small">{#each list as c}<li class="lvl-{c.s}"><Icon name={c.s} size={14} />{tr(c.text)}</li>{/each}</ul>

<style>
	.checks { list-style: none; margin: 2px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 2px 14px; }
	li { display: inline-flex; gap: 5px; align-items: center; color: var(--ink-2); }
	li :global(.ico) { flex: none; color: var(--ci); }
</style>
