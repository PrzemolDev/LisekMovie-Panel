<script>
	import { useTr } from '#lib/i18n.js';
	import Overview from '#lib/components/look/Overview.svelte';

	/** @type {{ data: any }} */
	let { data } = $props();
	/** Where the button on an alert leads. @param {any} a */
	const action = (a) =>
		a.button ? [a.href, a.button] : a.href ? [a.href, 'Zobacz w Maszynie'] : a.kind === 'access' ? ['/ustawienia?zakladka=repozytoria#repozytoria', 'Otwórz ustawienia'] : a.kind === 'ci' ? [`/app/${a.repo}`, 'Zobacz przyczynę'] : a.kind === 'health' ? ['/zdrowie', 'Otwórz Zdrowie'] : a.kind === 'version' || a.kind === 'release' ? ['/wydania', 'Otwórz Wydania'] : a.repo ? [`/app/${a.repo}`, 'Szczegóły'] : null;
	const tr = useTr();
</script>

<svelte:head><title>{tr("Przegląd · LisekMovie Panel")}</title></svelte:head>

<Overview {data} {action} />
