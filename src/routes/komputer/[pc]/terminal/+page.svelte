<!-- PowerShell or cmd of this computer. The black screen is a real console: arrows, Tab, colours and copying
     work as in Windows. Beside it: things to do in plain words. Risky commands ask first, typed ones too. -->
<script>
	import { useTr } from '#lib/i18n.js';
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import Help from '#lib/components/Help.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PcGate from '#lib/components/PcGate.svelte';
	import Status from '#lib/components/Status.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import { toast } from '#lib/toast.svelte.js';
	import { PC_GAPS, PC_RISK, PC_TASKS, findPcTasks, forShell, pcDanger, pcFill, pcGaps, promptLine } from '#lib/pc-guide.js';
	import '@xterm/xterm/css/xterm.css';
	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	const tr = useTr();
	const io = $derived(`/komputer/${page.params.pc}/terminal/io`);
	const sid = $derived(data.session?.id ?? null);

	/** @type {import('@xterm/xterm').Terminal|null} */
	let term = null;
	/** @type {HTMLElement|undefined} */
	let screen = $state();
	let ended = $state(/** @type {string|null} */ (null));
	/** The panel wants the key again; the shell itself keeps running. */
	let locked = $state(false);
	/** What stands after the prompt; null while a program runs. */
	let typed = $state(/** @type {string|null} */ (null));
	const atPrompt = $derived(typed != null);
	let shell = $state('powershell');
	/** @type {{ cmd: string, why: string, level: string, go: () => void } | null} */
	let ask = $state(null);
	let busy = $state(false);

	$effect(() => {
		if (!sid || !screen) return;
		const id = sid, url = io, box = screen;
		let alive = true;
		ended = null;
		/** @type {EventSource|null} */
		let es = null;
		/** @type {ResizeObserver|null} */
		let ro = null;
		(async () => {
			const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')]);
			if (!alive) return;
			const t = new Terminal({ fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, monospace', fontSize: 14, cursorBlink: true, scrollback: 10000, theme: { background: '#0a0a0a', foreground: '#e5e5e5', cursor: '#bda24d', selectionBackground: '#bda24d55' } });
			term = t;
			const fit = new FitAddon();
			t.loadAddon(fit);
			t.open(box);
			// Like in Windows: Ctrl+C copies when something is marked, otherwise it interrupts; Ctrl+V pastes.
			t.attachCustomKeyEventHandler((e) => {
				if (e.type !== 'keydown' || !e.ctrlKey || e.altKey) return true;
				if (e.code === 'KeyC' && t.hasSelection()) {
					copy(t.getSelection());
					t.clearSelection();
					e.preventDefault();
					return false;
				}
				return e.code !== 'KeyV';
			});
			t.onData((d) => {
				if (ask) return;
				if (held != null) return void (held += d);
				if (d === '\r') return void enter();
				// Text pasted with line ends runs at once, line by line.
				const why = /[\r\n]./s.test(d) || /.[\r\n]/s.test(d) ? pcDanger(d) : null;
				if (why) return void (ask = { cmd: d.replace(/\x1b\[20[01]~/g, '').trim(), why, level: 'bad', go: () => send(d) });
				send(d);
			});
			const sizeUp = () => {
				if (!box.clientWidth) return;
				fit.fit();
				post({ size: [t.cols, t.rows] });
			};
			es = new EventSource(`${url}?id=${id}`);
			const show = (/** @type {string} */ b64) => t.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), () => { typed = typedLine(); lastOut = Date.now(); });
			es.addEventListener('hello', (e) => {
				t.reset();
				show(JSON.parse(e.data).history);
				sizeUp();
			});
			es.addEventListener('out', (e) => show(JSON.parse(e.data)));
			es.addEventListener('end', (e) => {
				ended = JSON.parse(e.data).why;
				es?.close();
				t.write(`\r\n\x1b[33m— ${tr(`Sesja zakończona: ${ended}.`)} —\x1b[0m\r\n`);
			});
			es.onerror = () => {
				if (es?.readyState === EventSource.CLOSED && !ended) invalidateAll();
			};
			ro = new ResizeObserver(() => sizeUp());
			ro.observe(box);
			await tick();
			t.focus();
		})();
		return () => {
			alive = false;
			es?.close();
			ro?.disconnect();
			term?.dispose();
			term = null;
		};
	});

	/** What is typed after the prompt; null when a program is running. */
	function typedLine() {
		const b = term?.buffer.active;
		if (!b || b.type === 'alternate') return null;
		let y = b.baseY + b.cursorY;
		let text = b.getLine(y)?.translateToString(true) ?? '';
		for (; y > 0 && b.getLine(y)?.isWrapped; y--) text = (b.getLine(y - 1)?.translateToString(false) ?? '') + text;
		return promptLine(text);
	}

	/** Keys pressed while Enter waits for its check. @type {string|null} */
	let held = null;
	let lastOut = 0;
	/** Enter: look at the whole command first. The last letters may still be on their way back from the shell. */
	async function enter() {
		held = '';
		const from = Date.now();
		while (Date.now() - from < 800 && (sending || queue || Date.now() - Math.max(lastOut, lastSent) < 90)) await new Promise((r) => setTimeout(r, 25));
		const rest = held;
		held = null;
		const cmd = typedLine();
		const why = cmd ? pcDanger(cmd) : null;
		if (cmd && why) return void (ask = { cmd, why, level: 'bad', go: () => send('\r') });
		if (cmd) remember(cmd);
		send('\r' + rest);
	}

	/** @param {any} body */
	const post = (body) => fetch(`${io}?id=${sid}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
	// Keys go out in order, a few at a time.
	let queue = '';
	let sending = false;
	let lastSent = 0;
	/** @param {string} d */
	async function send(d) {
		if (!sid || ended || locked) return;
		queue += d;
		if (sending) return;
		sending = true;
		while (queue) {
			const chunk = queue;
			queue = '';
			const r = await post({ d: chunk });
			lastSent = Date.now();
			if (r?.status === 423) {
				locked = true;
				queue = '';
			} else if (r?.status === 404) ended ??= 'sesja wygasła';
			else if (!r?.ok) toast('bad', 'Klawisze nie dotarły. Sprawdź połączenie z panelem.');
		}
		sending = false;
	}

	/** Run a whole command from the list. @param {string} cmd @param {{ risk?: string, note?: string }} [o] */
	function run(cmd, o = {}) {
		if (!sid || ended) return;
		if (typed !== '') return toast('info', typed ? 'Najpierw skasuj to, co jest już wpisane, albo kliknij „Przerwij”.' : 'Poczekaj, aż skończy się poprzednia komenda, albo kliknij „Przerwij”.');
		const real = forShell(cmd, shell);
		const go = () => {
			send(real + '\r');
			remember(cmd);
			term?.focus();
		};
		const why = pcDanger(cmd);
		if (why || (o.risk && o.risk !== 'read')) ask = { cmd, why: o.note || why || '', level: o.risk === 'change' ? 'warn' : 'bad', go };
		else go();
	}

	/** @param {string} text */
	async function copy(text) {
		try {
			await navigator.clipboard.writeText(text);
			toast('ok', 'Skopiowano.');
		} catch {
			// Over plain http the browser has no clipboard for pages: the old way still works.
			const a = document.createElement('textarea');
			a.value = text;
			document.body.append(a);
			a.select();
			const ok = document.execCommand('copy');
			a.remove();
			toast(ok ? 'ok' : 'bad', ok ? 'Skopiowano.' : 'Przeglądarka nie pozwala kopiować. Zaznacz tekst myszką i naciśnij Ctrl+C.');
		}
	}
	function copyScreen() {
		const b = term?.buffer.active;
		if (!b) return;
		const all = Array.from({ length: b.length }, (_, y) => b.getLine(y)?.translateToString(true) ?? '').join('\n').trimEnd();
		copy(term?.getSelection() || all);
	}
	async function paste() {
		try {
			term?.paste(await navigator.clipboard.readText());
			term?.focus();
		} catch {
			term?.focus();
			toast('info', 'Kliknij czarny ekran i naciśnij Ctrl+V.');
		}
	}

	// Last commands, kept in this browser.
	const KEY = 'lmp_pc_term_history';
	let recent = $state(/** @type {string[]} */ ([]));
	$effect(() => {
		try {
			recent = JSON.parse(localStorage.getItem(KEY) ?? '[]').filter((/** @type {any} */ x) => typeof x === 'string').slice(0, 30);
		} catch {}
	});
	/** @param {string} cmd */
	function remember(cmd) {
		recent = [cmd, ...recent.filter((h) => h !== cmd)].slice(0, 30);
		try {
			localStorage.setItem(KEY, JSON.stringify(recent));
		} catch {}
	}

	// ---- the list of things to do ----
	let q = $state('');
	let group = $state('check');
	let opened = $state('');
	/** @type {Record<string, string>} */
	let vals = $state({});
	const found = $derived(q.trim().length > 2);
	const items = $derived(found ? findPcTasks(q, tr) : (PC_TASKS.find((g) => g.id === group)?.items ?? []));
	/** @param {any} t */
	function choose(t) {
		const [, tpl, risk, note] = t;
		const need = pcGaps(tpl);
		if (!need.length) return run(tpl, { risk, note });
		if (opened === tpl) return (opened = '');
		vals = Object.fromEntries(need.map((g) => [g, g === 'host' ? data.server.host : g === 'port' ? data.server.port : '']));
		opened = tpl;
	}
</script>

<svelte:head><title>{tr(`Terminal · ${data.pc.name} · LisekMovie Panel`)}</title></svelte:head>

<section class="section">
	<header><h1>{tr("Terminal")}</h1><Help text="Prawdziwy PowerShell albo wiersz polecenia tego komputera. Działa z twoimi zwykłymi prawami, bez praw administratora Windows. Wszystko, co wpiszesz, trafia do dziennika." /></header>
	{#if form?.error}<p class="badc" role="alert">{tr(form.error)}</p>{/if}
	{#if !data.gate.open && !sid}
		<PcGate gate={data.gate} what="Otwórz terminal" icon="terminal" />
	{:else if !data.ready}
		<Verdict v={{ level: 'warn', title: 'Terminal nie działa na tym komputerze', text: 'Brakuje części panelu o nazwie „node-pty”. Zwykle pomaga zaktualizowanie panelu. Gdy to nie pomoże, uruchom w folderze panelu „npm install” i włącz panel ponownie.' }} />
	{:else if !sid}
		<article class="card start">
			<h2><Icon name="terminal" size={18} />{tr("Otwórz terminal")}</h2>
			<p class="small mute">{tr("Zamknie się sam po 10 minutach ciszy i najpóźniej po 2 godzinach.")}</p>
			<form method="POST" action="?/open" use:enhance={() => { busy = true; return async ({ update }) => { await update(); busy = false; }; }}>
				<div class="kinds">
					{#each data.shells as s, i}<label class="kind"><input type="radio" name="shell" value={s.id} checked={i === 0} onchange={() => (shell = s.id)} /><span><b>{s.label}</b><small>{tr(s.id === 'cmd' ? 'starszy, dla komend ze starych poradników' : 'polecany, umie najwięcej')}</small></span></label>{/each}
				</div>
				<button class="primary" disabled={busy}><Icon name={busy ? 'spinner' : 'play'} size={16} class={busy ? 'spin' : ''} />{tr("Otwórz")}</button>
			</form>
		</article>
	{:else}
		<article class="card term">
			<div class="top">
				<Status s={ended ? 'off' : atPrompt ? 'ok' : 'run'} text={ended ? 'zakończony' : typed ? 'naciśnij Enter, żeby uruchomić' : atPrompt ? 'czeka na komendę' : 'komenda działa'} />
				<span class="grow"></span>
				{#if !ended}<button class:hot={!atPrompt} onclick={() => { ask = null; send('\x03'); term?.focus(); }} title={tr('Ctrl+C: zatrzymuje działającą komendę')}><Icon name="stop" size={15} />{tr('Przerwij')}</button>{/if}
				<button onclick={copyScreen} title={tr('Kopiuje zaznaczony tekst albo cały ekran')}><Icon name="copy" size={15} />{tr('Kopiuj')}</button>
				{#if !ended}<button onclick={paste}><Icon name="text" size={15} />{tr('Wklej')}</button>
					<form method="POST" action="?/close" use:enhance><button class="danger"><Icon name="x" size={15} />{tr("Zakończ")}</button></form>
				{:else}<button class="primary" onclick={() => invalidateAll()}><Icon name="restart" size={15} />{tr("Nowy terminal")}</button>{/if}
			</div>
			<div class="work">
				<div class="main">
					<div class="screen" bind:this={screen} aria-label={tr("Ekran terminala. Kliknij i pisz.")}></div>
					{#if locked && !ended}
						<div class="over"><PcGate gate={{ ...data.gate, open: false }} what="Terminal czeka na potwierdzenie" icon="lock" /></div>
					{:else if ask}
						<div class="ask lvl-{ask.level}" role="alertdialog" aria-labelledby="ask-t">
							<span class="lk-tile"><Icon name="warn" size={18} /></span>
							<div><b id="ask-t">{tr('Na pewno uruchomić?')}</b> <code>{ask.cmd}</code><p>{tr(ask.why)}</p>
								<div class="row"><button class={ask.level === 'bad' ? 'danger' : 'primary'} onclick={() => { const a = ask; ask = null; if (a?.level) { a.go(); remember(a.cmd); } term?.focus(); }}>{tr('Tak, uruchom')}</button><button onclick={() => { ask = null; term?.focus(); }}>{tr('Nie, anuluj')}</button></div></div>
						</div>
					{:else}
						<p class="tip small mute">{tr('Kliknij czarny ekran i pisz, albo wybierz coś z listy. Strzałka w górę przywraca poprzednią komendę, Tab dokańcza nazwę.')}</p>
					{/if}
				</div>
				<aside>
					<label class="find">{tr('Co chcesz zrobić?')}<input type="search" bind:value={q} placeholder={tr('np. wolne miejsce, adres IP')} /></label>
					{#if !found}<div class="groups" role="group" aria-label={tr('Rodzaj zadania')}>
						{#each PC_TASKS as g}<button type="button" class:on={group === g.id} aria-pressed={group === g.id} onclick={() => { group = g.id; opened = ''; }}><Icon name={g.icon} size={15} />{tr(g.title)}</button>{/each}
						{#if recent.length}<button type="button" class:on={group === 'recent'} aria-pressed={group === 'recent'} onclick={() => (group = 'recent')}><Icon name="clock" size={15} />{tr('Ostatnie')}</button>{/if}
					</div>{/if}
					<ul>
						{#if group === 'recent' && !found}
							{#each recent as c}<li><button type="button" class="task" disabled={!!ended} onclick={() => run(c)}><code>{c}</code></button></li>{/each}
						{:else}
							{#each items as t (t[1])}
								{@const [title, tpl, risk, note] = t}
								<li class:open={opened === tpl}>
									<button type="button" class="task" disabled={!!ended} aria-expanded={pcGaps(tpl).length ? opened === tpl : undefined} onclick={() => choose(t)}>
										<b>{tr(title)}</b><span class="risk lvl-{PC_RISK[/** @type {'read'} */ (risk)].level}">{tr(PC_RISK[/** @type {'read'} */ (risk)].text)}</span>
										<small>{tr(note)}</small>
									</button>
									{#if opened === tpl}
										{@const cmd = pcFill(tpl, vals)}
										<form onsubmit={(e) => { e.preventDefault(); if (cmd) { run(cmd, { risk, note }); opened = ''; } }}>
											{#each pcGaps(tpl) as g}<label>{tr(PC_GAPS[g][0])}<input bind:value={vals[g]} placeholder={PC_GAPS[g][1]} spellcheck="false" autocomplete="off" autocapitalize="off" /></label>{/each}
											<button class="primary" disabled={!cmd}><Icon name="play" size={15} />{tr('Uruchom')}</button>
										</form>
									{/if}
								</li>
							{:else}<li class="small mute none">{tr('Nie ma takiego zadania na liście. Spróbuj innego słowa.')}</li>{/each}
						{/if}
					</ul>
				</aside>
			</div>
		</article>
	{/if}

	{#if data.recordings.length}
		<details class="card recs">
			<summary>{tr("Zapisy sesji")} <span class="mute">{data.recordings.length}</span></summary>
			<ul>
				{#each data.recordings as r}<li><a href={`/komputer/${page.params.pc}/terminal/zapis?f=${encodeURIComponent(r.file)}`} download><Icon name="download" size={14} />{r.file.replace(/\.jsonl$/, '').replace(/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)-/, '$3.$2.$1 $4:$5 · ')}</a> <span class="mute">{Math.max(1, Math.round(r.size / 1024))} KB</span></li>{/each}
			</ul>
		</details>
	{/if}
</section>

<style>
	h2 { display: flex; gap: 8px; align-items: center; margin: 0 0 6px; }
	h2 :global(.ico) { color: var(--gold-ink); }
	.start form { display: grid; gap: 14px; justify-items: start; margin-top: 14px; }
	.kinds { display: flex; flex-wrap: wrap; gap: 10px; }
	.kind { display: flex; gap: 10px; align-items: center; min-height: 56px; padding: 10px 14px; border: 1px solid var(--line); border-radius: var(--radius); cursor: pointer; }
	.kind:has(:checked) { border-color: var(--gold); background: var(--gold-soft); }
	.kind b, .kind small { display: block; }
	.kind small { color: var(--ink-3); }
	.term { padding: 0; overflow: hidden; }
	.top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
	.top form { display: contents; }
	.grow { flex: 1; }
	.hot { border-color: var(--gold); color: var(--gold-ink); }
	.work { display: grid; grid-template-columns: minmax(0, 1fr) 360px; grid-template-rows: 640px; }
	.main { position: relative; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--log-bg); }
	.screen { flex: 1; min-height: 0; overflow: hidden; padding: 10px 4px 6px 12px; }
	.screen :global(.xterm) { height: 100%; }
	.tip { margin: 0; padding: 10px 14px; background: var(--surface); border-top: 1px solid var(--line); }
	.ask { display: flex; gap: 12px; padding: 12px 14px; background: var(--surface); border-top: 2px solid var(--c); }
	.ask p { margin: 4px 0 8px; }
	.ask code { overflow-wrap: anywhere; }
	.over { position: absolute; inset: 0; display: grid; place-items: center; padding: 16px; background: #000b; }
	aside { display: flex; flex-direction: column; border-left: 1px solid var(--line); min-height: 0; }
	.find { display: grid; gap: 6px; padding: 14px 14px 10px; font-weight: 600; font-size: var(--t-sm); }
	.groups { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 14px 10px; }
	.groups button { min-height: 34px; padding: 0 10px; font-size: var(--t-xs); }
	.groups button.on { border-color: var(--gold); color: var(--gold-ink); background: var(--gold-soft); }
	aside ul { list-style: none; margin: 0; padding: 0; overflow: auto; flex: 1; }
	aside li { border-top: 1px solid var(--line); }
	.none { padding: 14px; }
	.task { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 10px; width: 100%; height: auto; padding: 10px 14px; background: none; border: 0; border-radius: 0; text-align: left; white-space: normal; justify-content: stretch; }
	.task:hover:not(:disabled) { background: var(--surface-2); }
	.task b { font-size: var(--t-sm); font-weight: 600; }
	.task small { grid-column: 1 / -1; color: var(--ink-3); font-weight: 400; }
	.task code { overflow-wrap: anywhere; font-weight: 400; }
	.risk { font-size: var(--t-xs); color: var(--ci); font-weight: 600; }
	aside form { display: grid; gap: 10px; padding: 4px 14px 14px; justify-items: start; }
	aside form label { display: grid; gap: 4px; width: 100%; font-size: var(--t-sm); }
	.recs { margin-top: 14px; }
	.recs summary { cursor: pointer; font-weight: 600; min-height: 32px; }
	.recs ul { list-style: none; margin: 10px 0 0; padding: 0; display: grid; gap: 8px; }
	.recs a { display: inline-flex; gap: 6px; align-items: center; }
	@media (max-width: 1100px) { .work { grid-template-columns: minmax(0, 1fr); grid-template-rows: none; } .screen { flex: none; height: 520px; } aside { border-left: 0; border-top: 1px solid var(--line); } }
	@media (max-width: 700px) { .screen { height: 380px; } }
	@media (pointer: coarse) { .groups button { min-height: 44px; } }
</style>
