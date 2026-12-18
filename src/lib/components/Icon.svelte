<!-- Simple line icons for the kinds of apps. -->
<script>
	/** @type {{ name: string, size?: number }} */
	let { name, size = 28 } = $props();
	const P = /** @type {Record<string, string>} */ ({
		server: 'M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01',
		desktop: 'M3 4h18v12H3zM8 20h8M12 16v4',
		phone: 'M7 2h10v20H7zM11 18h2',
		apple: 'M16 13c0 3 2 4 2 4s-1.5 4-4 4c-1 0-1.5-.6-2.5-.6S10 21 9 21c-2.5 0-5-4.5-5-8 0-3 2-5 4.5-5 1.2 0 2.2.8 3 .8s1.8-.8 3.2-.8c1.2 0 2.6.6 3.3 2-2 1-2 3-2 3zM13 5c.5-1.5 2-3 3.5-3-.2 1.7-1.5 3.2-3.5 3z',
		puzzle: 'M10 3h4v3a2 2 0 1 0 4 0V3h3v7h-3a2 2 0 1 0 0 4h3v7h-7v-3a2 2 0 1 0-4 0v3H3v-7h3a2 2 0 1 0 0-4H3V3z',
		box: 'M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10'
	});
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={P[name] ?? P.box} /></svg>
