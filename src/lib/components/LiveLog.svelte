<!-- A log from the server machine, live: new lines appear as they are written. -->
<script>
	import { onMount, tick } from 'svelte';
	/** @type {{ which: 'server'|'update' }} */
	let { which } = $props();
	/** @type {string[]} */
	let lines = $state([]);
	/** @type {string|null} */
	let err = $state(null);
	let connected = $state(false);
	let follow = $state(true);
	/** @type {HTMLPreElement|undefined} */
	let box = $state();
	let q = $state('');
	let errorsOnly = $state(false);
	const ERR = /error|fail|fatal|panic|denied|warn|critical|exception|killed|no space/i;
	const shown = $derived(lines.filter((l) => (!errorsOnly || ERR.test(l)) && (!q || l.toLowerCase().includes(q.toLowerCase()))));
	function download() {
		const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = `lisekmovie-${which === 'update' ? 'aktualizacja' : 'serwer'}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(a.href), 5000);
	}

	onMount(() => {
		const es = new EventSource(`/api/host-log?which=${which}`);
		es.addEventListener('reset', () => {
			lines = [];
			connected = true;
		});
		es.addEventListener('line', async (e) => {
			connected = true;
			err = null;
			lines = [...lines, JSON.parse(/** @type {MessageEvent} */ (e).data)].slice(-1000);
			if (follow) {
				await tick();
				box?.scrollTo({ top: box.scrollHeight });
			}
		});
		es.addEventListener('fail', (e) => {
			connected = false;
			err = JSON.parse(/** @type {MessageEvent} */ (e).data);
		});
		return () => es.close();
	});
	function onScroll() {
		if (box) follow = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
	}
</script>

<div class="ll">
	<div class="bar small">
		{#if connected}<span class="on"><span class="pulse"></span>na żywo</span>{:else if err}<span class="err">{err}</span>{:else}<span class="mute">łączę…</span>{/if}
		<input type="search" bind:value={q} placeholder="Szukaj w logu…" aria-label="Szukaj w logu" />
		<label class="chk"><input type="checkbox" bind:checked={errorsOnly} /> tylko błędy i ostrzeżenia</label>
		<button class="ghost" onclick={download} disabled={!lines.length} title="Zapisz cały log jako plik .txt">Pobierz plik</button>
		{#if !follow}<button class="ghost" onclick={() => { follow = true; box?.scrollTo({ top: box.scrollHeight }); }}>Przewiń na dół</button>{/if}
	</div>
	<pre bind:this={box} onscroll={onScroll} aria-live="off">{shown.join('\n') || (connected ? (lines.length ? '(nic nie pasuje do filtra)' : '(pusto)') : '')}</pre>
</div>

<style>
	.bar { display: flex; gap: 10px; align-items: center; min-height: 28px; flex-wrap: wrap; }
	.bar input[type='search'] { min-width: 200px; flex: 0 1 260px; }
	.chk { display: inline-flex; gap: 6px; align-items: center; }
	.on { display: inline-flex; gap: 6px; align-items: center; color: var(--ok); }
	.pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); animation: pulse 1s ease-in-out infinite; }
	@keyframes pulse { 50% { opacity: 0.3; } }
	@media (prefers-reduced-motion: reduce) { .pulse { animation: none; } }
	pre { height: 360px; overflow: auto; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; padding: 10px; font-size: 12px; white-space: pre-wrap; word-break: break-word; margin: 4px 0 0; }
</style>
