<script>
	import MachineFacts from '#lib/components/MachineFacts.svelte';
	import { getContext } from 'svelte';
	const modern = /** @type {() => boolean} */ (getContext('machineLayout'));

	import { useTr } from '#lib/i18n.js';
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import Help from '#lib/components/Help.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { accept, hints } from '#lib/terminal-hints.js';
	import '@xterm/xterm/css/xterm.css';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const t = $derived(data.term);
	const ready = $derived(t.enabled && t.key && t.configured && data.actionsEnabled);

	// ---- size of the terminal, decided before it opens (the machine's terminal keeps it) ----
	/** @type {HTMLElement|undefined} */
	let box = $state();
	let cols = $state(100), rows = $state(28);
	$effect(() => {
		if (!box) return;
		const w = box.clientWidth - 24;
		cols = Math.max(40, Math.min(240, Math.floor(w / 8.43)));
		rows = window.innerWidth < 700 ? 20 : 28;
	});

	// ---- the live session ----
	/** @type {import('@xterm/xterm').Terminal|null} */
	let term = null;
	/** @type {EventSource|null} */
	let es = null;
	/** @type {HTMLElement|undefined} */
	let screen = $state();
	let ended = $state(/** @type {string|null} */ (null));
	let left = $state(0);
	let secret = $state(false);
	let tail = '';
	const PROMPT = /(password|passphrase|hasło)[^\n]{0,80}:\s*$/i;
	/** @type {ReturnType<typeof setInterval>|undefined} */
	let clock;

	const sessionId = $derived(data.session?.id ?? form?.opened ?? null);

	$effect(() => {
		const id = sessionId;
		if (!id || !screen) return;
		let alive = true;
		ended = null;
		(async () => {
			const { Terminal } = await import('@xterm/xterm');
			if (!alive) return;
			term = new Terminal({ cols, rows, fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, monospace', fontSize: 14, cursorBlink: true, scrollback: 5000, theme: { background: '#0a0a0a', foreground: '#e5e5e5', cursor: '#bda24d', selectionBackground: '#bda24d55' } });
			term.open(/** @type {HTMLElement} */ (screen));
			term.onData((d) => send(d));
			es = new EventSource(`/maszyna/terminal/io?id=${id}`);
			const dec = (/** @type {string} */ b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
			const show = (/** @type {Uint8Array} */ u) => {
				term?.write(u);
				tail = (tail + new TextDecoder().decode(u)).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').slice(-200);
				secret = PROMPT.test(tail);
			};
			es.addEventListener('hello', (e) => {
				const h = JSON.parse(/** @type {MessageEvent} */ (e).data);
				term?.reset();
				if (h.history) show(dec(h.history));
				ends = h.ends;
			});
			es.addEventListener('out', (e) => show(dec(JSON.parse(/** @type {MessageEvent} */ (e).data))));
			es.addEventListener('end', (e) => {
				ended = JSON.parse(/** @type {MessageEvent} */ (e).data).why;
				es?.close();
				term?.write(`\r\n\x1b[33m— Sesja zakończona: ${ended}. —\x1b[0m\r\n`);
				invalidateAll();
			});
			es.onerror = () => {
				if (es?.readyState === EventSource.CLOSED && !ended) ended = 'połączenie z panelem przerwane';
			};
			await tick();
			bar?.focus();
		})();
		return () => {
			alive = false;
			es?.close();
			term?.dispose();
			term = null;
		};
	});
	let ends = $state(0);
	$effect(() => {
		ends = data.session?.ends ?? ends;
	});
	$effect(() => {
		clock = setInterval(() => (left = Math.max(0, Math.round((ends - Date.now()) / 1000))), 1000);
		return () => clearInterval(clock);
	});
	const mmss = (/** @type {number} */ s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

	// Keys go out in order, a few at a time.
	let queue = '';
	let sending = false;
	/** @param {string} d */
	async function send(d) {
		if (!sessionId || ended) return;
		queue += d;
		if (sending) return;
		sending = true;
		while (queue) {
			const chunk = queue;
			queue = '';
			const r = await fetch(`/maszyna/terminal/io?id=${sessionId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ d: chunk }) }).catch(() => null);
			if (!r || r.status === 404) {
				ended ??= 'sesja wygasła';
				break;
			}
		}
		sending = false;
	}

	// ---- command bar with hints ----
	/** @type {HTMLInputElement|undefined} */
	let bar = $state();
	let line = $state('');
	let pick = $state(0);
	let cycling = $state(/** @type {string|null} */ (null));
	let histPos = $state(-1);
	const HKEY = 'lmp_term_history';
	/** @type {string[]} */
	let history = $state([]);
	$effect(() => {
		try {
			history = JSON.parse(localStorage.getItem(HKEY) ?? '[]').filter((/** @type {any} */ x) => typeof x === 'string').slice(0, 200);
		} catch {}
	});
	const values = $derived({ unit: [...new Set([data.unit, 'lisekmovie-server', 'postgresql', 'ssh', 'docker', 'cron'].filter(Boolean))] });
	/** The base line the hints are for: while Tab cycles, the line as it was before the first Tab. */
	const list = $derived(secret ? [] : hints(cycling ?? line, { values, history }).slice(0, 8));
	const ghost = $derived.by(() => {
		const h = list[pick];
		if (!h || secret || !line) return '';
		const full = accept(cycling ?? line, h);
		const g = full.startsWith(line) ? full.slice(line.length) : '';
		return g + (h.rest && !g.endsWith(' ') ? ' ' : '') + (h.rest ?? '');
	});

	/** @param {KeyboardEvent} e */
	function key(e) {
		if (e.key === 'Tab') {
			e.preventDefault();
			if (!list.length) return;
			if (cycling == null) {
				cycling = line;
				pick = 0;
			} else pick = (pick + (e.shiftKey ? list.length - 1 : 1)) % list.length;
			line = accept(cycling, list[pick]);
			return;
		}
		if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
			e.preventDefault();
			const down = e.key === 'ArrowDown';
			if (line && list.length && histPos < 0) {
				pick = (pick + (down ? 1 : list.length - 1)) % list.length;
				return;
			}
			if (!history.length) return;
			histPos = Math.max(-1, Math.min(history.length - 1, histPos + (down ? -1 : 1)));
			line = histPos < 0 ? '' : history[histPos];
			cycling = null;
			return;
		}
		if (e.key === 'ArrowRight' && ghost && bar?.selectionStart === line.length && !e.shiftKey) {
			e.preventDefault();
			line = accept(cycling ?? line, list[pick]);
			cycling = null;
			return;
		}
		if (e.key === 'Escape') {
			cycling = null;
			pick = 0;
			return;
		}
		if (e.ctrlKey && (e.key === 'c' || e.key === 'C') && !bar?.value.slice(bar.selectionStart ?? 0, bar.selectionEnd ?? 0)) {
			e.preventDefault();
			send('\x03');
			line = '';
			return;
		}
		if (e.ctrlKey && (e.key === 'd' || e.key === 'D') && !line) {
			e.preventDefault();
			send('\x04');
			return;
		}
		if (e.key === 'Enter') {
			e.preventDefault();
			send(line + '\r');
			if (!secret && line.trim()) {
				history = [line, ...history.filter((h) => h !== line)].slice(0, 200);
				try {
					localStorage.setItem(HKEY, JSON.stringify(history));
				} catch {}
			}
			line = '';
			cycling = null;
			pick = 0;
			histPos = -1;
		}
	}
	function typed() {
		cycling = null;
		pick = 0;
		histPos = -1;
	}
	/** @param {number} i */
	function choose(i) {
		line = accept(cycling ?? line, list[i]);
		cycling = null;
		pick = 0;
		bar?.focus();
	}
	const KEYS = [
		['Ctrl+C', '\x03', 'przerwij działające polecenie'],
		['Tab', '\t', 'uzupełnianie powłoki (bash)'],
		['Esc', '\x1b', ''],
		['q', 'q', 'wyjście z less/top/htop'],
		['↑', '\x1b[A', ''],
		['↓', '\x1b[B', '']
	];
	const tr = useTr();
</script>

<svelte:head><title>{tr("Terminal · Maszyna · LisekMovie Panel")}</title></svelte:head>

<section class="section" bind:this={box}>
	<header><h1>{tr("Terminal")}</h1><Help text="Wiersz poleceń maszyny w przeglądarce. Działa jako zwykły użytkownik maszyny (nie root), z limitem czasu. Wszystko, co wpiszesz, zapisuje się w dzienniku panelu (oprócz haseł). To narzędzie dla kogoś, kto wie, co robi: zakładki panelu robią to samo bezpieczniej." /></header>
	{#if modern() && data.admin && data.advanced}
		<MachineFacts items={[
			['lock','Sesja terminala',sessionId && !ended ? 'otwarta' : 'zamknięta'],
			['server','Usługa',data.unit || null],['log','Zapisy sesji',data.recordings.length]
		]}/>
	{/if}

	{#if !data.admin}
		<Verdict v={{ level: 'info', title: 'Terminal jest tylko dla administratora', text: 'Twoja rola go nie obejmuje. Wszystko, co potrzebne na co dzień, jest w pozostałych zakładkach Maszyny.' }} />
	{:else if !data.advanced}
		<Verdict v={{ level: 'info', title: 'Terminal działa tylko w trybie zaawansowanym', text: 'Przełącz „Tryb widoku” w lewym dolnym rogu na Zaawansowany.' }} />
	{:else if !ready}
		<article class="card">
			<h2>{tr("Terminal jest wyłączony")}</h2>
			<p class="small">{tr("Tak ma być, dopóki go nie potrzebujesz. Włączają go dwa niezależne zamki: jeden na maszynie, drugi w panelu.")}</p>
			<ol class="steps small">
				<li class:ok={t.key}>{tr("Na komputerze z panelem, w folderze panelu:")} <code>{tr("npm run host-setup -- --terminal")}</code> {tr("(ssh zapyta o hasło do maszyny).")} {#if t.key}<b class="okc">{tr("zrobione")}</b>{/if}</li>
				<li class:ok={t.enabled}>{tr("W pliku")} <code>{tr(".env")}</code> {tr("dopisz")} <code>{tr("PANEL_TERMINAL=1")}</code>{#if !data.actionsEnabled} {tr("(i")} <code>{tr("PANEL_ACTIONS=1")}</code>){/if}{tr(", potem uruchom panel ponownie.")} {#if t.enabled}<b class="okc">{tr("zrobione")}</b>{/if}</li>
			</ol>
			<p class="small mute">{tr("Wyłączenie: usuń")} <code>{tr("PANEL_TERMINAL=1")}</code> {tr("albo wpisz")} <code>{tr("npm run host-setup -- --terminal-off")}</code>{tr(". Limit sesji:")} {tr(t.minutes)} {tr("min (")}<code>{tr("PANEL_TERMINAL_MINUTES")}</code>{tr("), rozłączenie po")} {tr(t.idleMinutes)} {tr("min bez pisania.")}</p>
		</article>
	{:else if !sessionId}
		<article class="card unlock">
			<h2><Icon name="lock" size={18} /> {tr("Otwórz terminal")}</h2>
			<ul class="small">
				<li>{tr("Działasz jako użytkownik maszyny, nie root.")} <code>{tr("sudo")}</code> {tr("zapyta o jego hasło, jak zawsze.")}</li>
				<li>{tr("Sesja kończy się po")} {tr(t.minutes)} {tr("min albo po")} {tr(t.idleMinutes)} {tr("min bez pisania.")}</li>
				<li>{tr("Każda wpisana linia trafia do dziennika zdarzeń, a cały przebieg do zapisu sesji. Hasła wpisywane po „password:” nie są zapisywane.")}</li>
			</ul>
			<form method="POST" action="?/unlock" use:enhance={() => async ({ update }) => update({ reset: true })}>
				<input type="hidden" name="cols" value={cols} />
				<input type="hidden" name="rows" value={rows} />
				<label>{tr("Twoje hasło do panelu")}<input name="password" type="password" autocomplete="current-password" required /></label>
				<label>{tr("Kod z aplikacji 2FA")}<input name="totp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{'{6,7}'}" placeholder="123456" required /></label>
				<button class="primary"><Icon name="terminal" size={16} />{tr("Otwórz terminal")}</button>
			</form>
			{#if form?.error}<p class="small badc" role="alert">{tr(form.error)}</p>{/if}
		</article>
	{:else}
		<article class="card termcard">
			<div class="top small">
				<span><Icon name="terminal" size={15} /> {#if ended}<b>{tr("Zakończona:")}</b> {tr(ended)}{:else}{tr("Połączono · zostało")} <b class="mono" class:warnc={left < 120}>{tr(mmss(left))}</b>{/if}</span>
				<span class="grow"></span>
				{#each KEYS as [label, seq, tip]}<button class="ghost small" title={tr(tip || label)} disabled={!!ended} onclick={() => send(seq)}>{tr(label)}</button>{/each}
				{#if ended}
					<button class="primary small" onclick={() => { form = null; invalidateAll(); }}><Icon name="restart" size={14} />{tr("Nowa sesja")}</button>
				{:else}
					<form method="POST" action="?/close" use:enhance><button class="danger small"><Icon name="x" size={14} />{tr("Zakończ")}</button></form>
				{/if}
			</div>
			<div class="screen" bind:this={screen} aria-label={tr("Ekran terminala (kliknij, żeby pisać bezpośrednio)")}></div>
			<div class="cmd">
				{#if list.length && line && !ended}
					<ul class="hints" role="listbox" aria-label={tr("Podpowiedzi")}>
						{#each list as h, i}
							<li role="option" aria-selected={i === pick} class:on={i === pick}><button type="button" tabindex="-1" onmousedown={(e) => e.preventDefault()} onclick={() => choose(i)}><span class="mono w">{tr(h.word)}</span>{#if h.rest}<span class="mono r">{tr(h.rest)}</span>{/if}<span class="d">{tr(h.desc)}</span></button></li>
						{/each}
					</ul>
				{/if}
				<div class="line">
					<span class="mono pr">{tr(secret ? '🔒' : '›')}</span>
					<div class="field">
						{#if ghost}<span class="mono gh" aria-hidden="true"><span class="hide">{tr(line)}</span>{tr(ghost)}</span>{/if}
						<input bind:this={bar} bind:value={line} onkeydown={key} oninput={typed} class="mono" type={secret ? 'password' : 'text'} disabled={!!ended} spellcheck="false" autocomplete="off" autocapitalize="off" aria-label={tr("Polecenie")} placeholder={tr(secret ? 'Hasło (nie zapisuje się)' : 'Wpisz polecenie… Tab podpowiada, Enter wysyła')} />
					</div>
				</div>
				<p class="small mute tip">{tr("Tab: weź podpowiedź (kolejny Tab: następna) · ↑↓: wybór albo historia · →: weź szarą podpowiedź · Ctrl+C: przerwij. Do programów takich jak")} <code>{tr("nano")}</code> {tr("albo")} <code>{tr("htop")}</code> {tr("kliknij w czarny ekran i pisz bezpośrednio.")}</p>
			</div>
		</article>
	{/if}

	{#if data.admin && data.recordings.length}
		<article class="card">
			<h2>{tr("Zapisy sesji")} <Help text="Każda sesja terminala zapisuje się na komputerze z panelem (folder data/terminal). Pobranie zapisu też trafia do dziennika zdarzeń." /></h2>
			<ul class="recs small">
				{#each data.recordings as r}
					<li><a href={`/maszyna/terminal/zapis?f=${encodeURIComponent(r.file)}`} download><Icon name="download" size={14} />{tr(r.file.replace(/\.jsonl$/, '').replace(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)-/, '$3.$2.$1 $4:$5 · '))}</a> <span class="mute">{tr(Math.max(1, Math.round(r.size / 1024)))} {tr("KB")}</span></li>
				{/each}
			</ul>
		</article>
	{/if}
</section>

<style>
	.steps li.ok { color: var(--ink-3); }
	.unlock form { display: grid; gap: 12px; max-width: 360px; margin-top: 12px; }
	.unlock label { display: grid; gap: 6px; font-weight: 600; }
	.unlock ul { margin: 8px 0 0; padding-left: 20px; display: grid; gap: 4px; }
	.termcard { padding: 0; overflow: hidden; }
	.top { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
	.top .grow { flex: 1; }
	.top form { display: contents; }
	.screen { background: var(--log-bg); padding: 10px 12px; overflow-x: auto; min-height: 200px; }
	.cmd { position: relative; padding: 10px 14px 12px; border-top: 1px solid var(--line); }
	.line { display: flex; align-items: center; gap: 8px; }
	.pr { color: var(--gold); font-weight: 700; }
	.field { position: relative; flex: 1; }
	.field input { width: 100%; background: transparent; position: relative; z-index: 1; }
	.gh { position: absolute; inset: 0; display: flex; align-items: center; padding: 0 var(--pad-x, 12px); color: var(--ink-3); opacity: 0.7; pointer-events: none; white-space: pre; overflow: hidden; border: 1px solid transparent; }
	.gh .hide { visibility: hidden; }
	.hints { position: absolute; left: 14px; right: 14px; bottom: calc(100% - 4px); margin: 0; padding: 4px; list-style: none; background: var(--surface-2, #1b1712); border: 1px solid var(--line); border-radius: var(--radius-sm); box-shadow: 0 10px 30px #0008; z-index: 5; max-height: 300px; overflow: auto; }
	.hints button { display: flex; gap: 10px; align-items: baseline; width: 100%; text-align: left; background: none; border: 0; padding: 6px 10px; border-radius: 6px; color: inherit; font-weight: 400; min-height: 0; }
	.hints li.on button { background: color-mix(in srgb, var(--gold) 18%, transparent); }
	.hints .w { color: var(--gold); font-weight: 700; }
	.hints .r { color: var(--ink-3); }
	.hints .d { margin-left: auto; color: var(--ink-3); font-size: 0.85em; text-align: right; }
	.tip { margin: 8px 0 0; }
	.recs { list-style: none; padding: 0; margin: 8px 0 0; display: grid; gap: 6px; }
	.recs a { display: inline-flex; gap: 6px; align-items: center; }
	@media (max-width: 700px) { .hints .d { display: none; } }
</style>
