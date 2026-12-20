<!-- A log from the server machine, live: new lines appear as they are written. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { onMount, tick } from 'svelte';
	import Icon from './Icon.svelte';
	import { toast } from '#lib/toast.svelte.js';
	/** @type {{ which: 'server'|'update'|'job', onLine?: (line: string) => void }} */
	let { which, onLine } = $props();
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
	const BAD = /error|fail|fatal|panic|denied|critical|exception|killed|no space/i;
	const WARN = /warn/i;
	const shown = $derived(lines.filter((l) => (!errorsOnly || ERR.test(l)) && (!q || l.toLowerCase().includes(q.toLowerCase()))));
	/** Colour by level: errors red, warnings amber, the rest plain. @param {string} l */
	const lvl = (l) => (BAD.test(l) ? 'bad' : WARN.test(l) ? 'warn' : '');
	/** The line cut around the search text, so the match can be marked. @param {string} l */
	function parts(l) {
		if (!q) return [[l, false]];
		const out = [];
		const low = l.toLowerCase(), k = q.toLowerCase();
		let i = 0;
		for (let j = low.indexOf(k); j >= 0; j = low.indexOf(k, i)) {
			if (j > i) out.push([l.slice(i, j), false]);
			out.push([l.slice(j, j + k.length), true]);
			i = j + k.length;
		}
		if (i < l.length) out.push([l.slice(i), false]);
		return out;
	}
	async function copy() {
		try {
			await navigator.clipboard.writeText(shown.join('\n'));
			toast('ok', `Skopiowano ${shown.length} linii`);
		} catch {
			toast('bad', 'Przeglądarka nie pozwoliła skopiować', 'Użyj „Pobierz plik”.');
		}
	}
	function download() {
		const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = `lisekmovie-${{ update: 'aktualizacja', job: 'zadanie', server: 'serwer' }[which]}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`;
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
			const line = JSON.parse(/** @type {MessageEvent} */ (e).data);
			lines = [...lines, line].slice(-1000);
			onLine?.(line);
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
	const tr = useTr();
</script>

<div class="ll">
	<div class="tools small">
		{#if connected}<span class="on"><span class="pulse"></span>{tr("na żywo")}</span>{:else if err}<span class="err"><Icon name="bad" size={14} />{tr(err)}</span>{:else}<span class="mute"><Icon name="spinner" size={14} class="spin" />{tr("łączę…")}</span>{/if}
		<span class="q"><Icon name="search" size={15} /><input type="search" bind:value={q} placeholder={tr("Szukaj w logu…")} aria-label={tr("Szukaj w logu")} /></span>
		<label class="chk"><input type="checkbox" bind:checked={errorsOnly} /> {tr("tylko błędy i ostrzeżenia")}</label>
		<span class="grow"></span>
		<button class="ghost" onclick={copy} disabled={!shown.length} title={tr("Skopiuj widoczne linie")}><Icon name="copy" size={15} />{tr("Kopiuj")}</button>
		<button class="ghost" onclick={download} disabled={!lines.length} title={tr("Zapisz cały log jako plik .txt")}><Icon name="download" size={15} />{tr("Pobierz plik")}</button>
	</div>
	<div class="box">
		<pre bind:this={box} onscroll={onScroll} aria-live="off">{#each shown as l}<span class="ln {lvl(l)}">{#each parts(l) as [t, hit]}{#if hit}<mark>{tr(t)}</mark>{:else}{tr(t)}{/if}{/each}</span>{:else}<span class="empty">{tr(connected ? (lines.length ? '(nic nie pasuje do filtra)' : '(pusto)') : '')}</span>{/each}</pre>
		{#if !follow}<button class="down small" onclick={() => { follow = true; box?.scrollTo({ top: box.scrollHeight }); }}><Icon name="down" size={14} />{tr("Na dół")}</button>{/if}
	</div>
</div>

<style>
	.tools { display: flex; gap: 10px; align-items: center; min-height: 28px; flex-wrap: wrap; }
	.tools span { display: inline-flex; gap: 6px; align-items: center; }
	.q { position: relative; flex: 0 1 260px; min-width: 180px; color: var(--ink-3); }
	.q :global(svg) { position: absolute; left: 10px; }
	.q input { padding-left: 32px; min-height: 36px; }
	.grow { flex: 1; }
	.chk { display: inline-flex; gap: 6px; align-items: center; margin: 0; font-weight: 500; }
	.on { color: var(--ok-ink); font-weight: 600; }
	.pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); animation: pulse 1s ease-in-out infinite; }
	@keyframes pulse { 50% { opacity: 0.3; } }
	.box { position: relative; }
	pre { height: 360px; overflow: auto; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 10px 0; font: 12.5px/1.6 var(--mono); margin: 8px 0 0; }
	.ln { display: block; padding: 0 12px; white-space: pre-wrap; word-break: break-word; border-left: 3px solid transparent; }
	.ln.bad { color: var(--bad-ink); border-left-color: var(--bad); background: color-mix(in srgb, var(--bad) 7%, transparent); }
	.ln.warn { color: var(--warn-ink); border-left-color: var(--warn); }
	.empty { display: block; padding: 0 12px; color: var(--ink-3); }
	mark { background: var(--gold-soft); color: var(--ink); border-radius: 2px; outline: 1px solid var(--gold); }
	.down { position: absolute; right: 16px; bottom: 12px; min-height: 32px; box-shadow: var(--shadow); }
</style>
