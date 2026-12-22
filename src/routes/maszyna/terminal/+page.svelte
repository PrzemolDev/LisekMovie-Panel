<script>
	import MachineFacts from '#lib/components/MachineFacts.svelte';
	import { getContext } from 'svelte';
	const modern = /** @type {() => boolean} */ (getContext('machineLayout'));

	import { useTr } from '#lib/i18n.js';
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import Help from '#lib/components/Help.svelte';
	import Status from '#lib/components/Status.svelte';
	import Verdict from '#lib/components/Verdict.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import SecondCheck from '#lib/components/SecondCheck.svelte';
	import Tasks from './Tasks.svelte';
	import { accept, hints } from '#lib/terminal-hints.js';
	import { KEYS, MORE_KEYS, danger, explain, explainError, findTasks, screenState } from '#lib/terminal-guide.js';
	import { setPref } from '#lib/prefs.js';
	import { toast } from '#lib/toast.svelte.js';
	import '@xterm/xterm/css/xterm.css';

	/** @type {{ data: any, form: any }} */
	let { data, form } = $props();
	/** The second check when opening a session. */
	let code = $state('');
	let codeReady = $state(false);
	let asking = $state(false);
	const tr = useTr();
	const t = $derived(data.term);
	const ready = $derived(t.enabled && t.key && t.configured && data.actionsEnabled);

	// ---- size of the terminal, decided before it opens (the machine's terminal keeps it) ----
	/** @type {HTMLElement|undefined} */
	let box = $state();
	let cols = $state(100), rows = $state(28);
	$effect(() => {
		if (!box) return;
		// The list of things to do takes a column beside the screen on a wide window.
		const w = box.clientWidth - 26 - (window.innerWidth > 1100 ? 360 : 0);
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
			term.onData((d) => { note = null; send(d); });
			es = new EventSource(`/maszyna/terminal/io?id=${id}`);
			const dec = (/** @type {string} */ b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
			const show = (/** @type {Uint8Array} */ u) => {
				term?.write(u, look);
				tail = (tail + new TextDecoder().decode(u)).replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').slice(-200);
				secret = PROMPT.test(tail);
			};
			es.addEventListener('hello', (e) => {
				const h = JSON.parse(/** @type {MessageEvent} */ (e).data);
				// The machine's terminal keeps the size it was opened with, also on another screen.
				if (h.cols && h.rows) term?.resize(h.cols, h.rows);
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

	// ---- what is going on, in plain words ----
	let state_ = $state(/** @type {Omit<ReturnType<typeof screenState>, 'id'> & { id: string }} */ ({ id: 'connect', level: 'run', text: 'Łączę z maszyną', todo: 'To trwa kilka sekund.' }));
	/** Last command sent from the bar or the list: what to look at, then what went wrong. @type {{ cmd: string, look?: string, error?: { what: string, todo: string } | null, done?: boolean } | null} */
	let note = $state(null);
	/** A command waiting for "yes, run it". @type {{ cmd: string, level: string, why: string, task?: any } | null} */
	let ask = $state(null);
	/** Row of the screen where the last command was sent. */
	let from = 0;
	const row = (/** @type {number} */ y) => term?.buffer.active.getLine(y)?.translateToString(true) ?? '';
	/** Text of the last command's output. */
	function output() {
		const b = term?.buffer.normal;
		if (!b) return '';
		const out = [];
		for (let y = Math.max(0, from + 1); y < b.baseY + b.cursorY; y++) {
			const l = b.getLine(y);
			const t = l?.translateToString(true) ?? '';
			if (l?.isWrapped && out.length) out[out.length - 1] += t;
			else out.push(t);
		}
		return out.join('\n').trimEnd();
	}
	/** Read the screen after each piece of output. */
	function look() {
		const b = term?.buffer.active;
		if (!b || ended) return;
		const y = b.baseY + b.cursorY;
		const screenText = Array.from({ length: term?.rows ?? 0 }, (_, i) => row(b.baseY + i)).join('\n');
		// A long line wraps: read it from where it starts.
		let lineText = b.getLine(y)?.translateToString(false, 0, b.cursorX) ?? '';
		for (let up = y; up > 0 && b.getLine(up)?.isWrapped; up--) lineText = (b.getLine(up - 1)?.translateToString(false) ?? '') + lineText;
		const now = screenState({ line: lineText, alt: b.type === 'alternate', screen: screenText });
		if (now.id !== state_.id) state_ = now;
		if (note && !note.done && now.id === 'ready' && y > from) note = { ...note, done: true, error: explainError(output(), note.cmd) };
		if (note && !note.done && !note.error && now.id === 'secret') note = { ...note, error: explainError(output(), note.cmd, true) };
		else if (note?.error && !note.done && now.id !== 'secret') note = { ...note, error: null };
	}
	/** Send a whole command; ask first when it can do harm. @param {string} cmd @param {any} [task] @param {boolean} [sure] */
	function submit(cmd, task, sure = false) {
		if (!sessionId || ended) return;
		if (!sure && state_.id !== 'ready' && state_.id !== 'typed') {
			toast('info', state_.id === 'busy' ? 'Poprzednie polecenie jeszcze działa. Poczekaj albo kliknij „Przerwij”.' : state_.todo);
			return;
		}
		const d = danger(cmd);
		if (!sure && (d || (task && task[2] !== 'read'))) {
			ask = { cmd, level: d?.level ?? 'warn', why: task?.[3] ?? d?.why ?? '', task };
			return;
		}
		ask = null;
		const b = term?.buffer.active;
		from = b ? b.baseY + b.cursorY : 0;
		note = { cmd, look: task?.[3] };
		// Something half typed on the black screen would join the command: clear it first.
		send((state_.id === 'typed' ? '\x15' : '') + cmd + '\r');
		remember(cmd);
		if (window.innerWidth <= 1100) screen?.scrollIntoView({ block: 'nearest' });
	}
	/** @param {string} cmd */
	function remember(cmd) {
		history = [cmd, ...history.filter((h) => h !== cmd)].slice(0, 200);
		try {
			localStorage.setItem(HKEY, JSON.stringify(history));
		} catch {}
	}
	/** @param {string} text */
	async function copy(text) {
		try {
			await navigator.clipboard.writeText(text);
			toast('ok', 'Skopiowano.');
		} catch {
			// Over plain http the browser has no clipboard for pages: the old way still works.
			const t = document.createElement('textarea');
			t.value = text;
			document.body.append(t);
			t.select();
			const ok = document.execCommand('copy');
			t.remove();
			toast(ok ? 'ok' : 'bad', ok ? 'Skopiowano.' : 'Przeglądarka nie pozwala kopiować. Zaznacz tekst myszką i naciśnij Ctrl+C.');
		}
	}
	const copyOutput = () => copy(term?.getSelection() || output() || row(0));
	const forClaude = () => copy(`I ran this command in the terminal of my LisekMovie server (Linux) and it failed. Explain in simple Polish what happened and what to do, step by step.\n\n$ ${note?.cmd}\n${output().slice(-6000)}`);
	let containers = $state(/** @type {string[]} */ ([]));
	$effect(() => {
		Promise.resolve(data.containers).then((c) => (containers = c ?? []));
	});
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
	const values = $derived({ unit: [...new Set([data.unit, 'lisekmovie-server', 'postgresql', 'ssh', 'docker', 'cron'].filter(Boolean))], container: containers });
	const taskValues = $derived({ unit: values.unit, container: containers, dir: ['~', '/var/log', '/opt/lisekmovie', '/srv'], file: ['/var/log/syslog', '~/.lisek-panel/update.log'], host: ['1.1.1.1', 'github.com'], pkg: ['htop', 'ncdu', 'lm-sensors'] });
	/** @type {ReturnType<typeof Tasks>|undefined} */
	let tasks = $state();
	/** The base line the hints are for: while Tab cycles, the line as it was before the first Tab. */
	const list = $derived(secret ? [] : hints(cycling ?? line, { values, history }).slice(0, 10));
	/** Things to do that fit plain words typed in the bar ("wolne miejsce"). */
	const ideas = $derived(secret || cycling != null || !line.trim() || state_.id !== 'ready' ? [] : findTasks(line, tr).slice(0, list.length ? 2 : 6));
	const known = $derived(line.trim() && !secret ? explain(line) : []);
	const risky = $derived(line.trim() && !secret ? danger(line) : null);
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
			// Passwords, answers and text for a running program go straight through; a new command is looked at first.
			if (secret || !['ready', 'typed'].includes(state_.id) || !line.trim()) send(line + '\r');
			else submit(line);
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
		<Verdict v={{ level: 'info', title: 'Terminal działa tylko w trybie zaawansowanym', text: 'To ustawienie widoku. Możesz je zmienić z powrotem w każdej chwili.' }}><button class="primary" onclick={() => setPref({ mode: 'advanced' }, { mode: data.mode, density: data.density })}>{tr("Włącz tryb zaawansowany")}</button></Verdict>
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
			<form method="POST" action="?/unlock" use:enhance={() => async ({ update }) => { await update({ reset: true }); code = ''; }}>
				<input type="hidden" name="cols" value={cols} />
				<input type="hidden" name="rows" value={rows} />
				{#if data.hasPassword}<label>{tr("Twoje hasło do panelu")}<input name="password" type="password" autocomplete="current-password" required /></label>{/if}
				<SecondCheck bind:code bind:ready={codeReady} bind:busy={asking} label="Kod z aplikacji 2FA" />
				<button class="primary" disabled={asking || !codeReady}><Icon name="terminal" size={16} />{tr("Otwórz terminal")}</button>
			</form>
			{#if form?.error}<p class="small badc" role="alert">{tr(form.error)}</p>{/if}
		</article>
	{:else}
		<article class="card termcard">
			<div class="top small">
				{#if !ended}<Status s={state_.level} text={state_.text} />{/if}
				<span class="mute">{#if ended}<b>{tr("Zakończona:")}</b> {tr(ended)}{:else}{#if left}{tr("zostało")} <b class="mono" class:warnc={left < 120}>{tr(mmss(left))}</b>{/if}{/if}</span>
				<span class="grow"></span>
				<button class="ghost small" onclick={copyOutput} title={tr('Kopiuje zaznaczony tekst albo wynik ostatniego polecenia')}><Icon name="copy" size={14} />{tr('Kopiuj wynik')}</button>
				{#if ended}
					<button class="primary small" onclick={() => { form = null; invalidateAll(); }}><Icon name="restart" size={14} />{tr("Nowa sesja")}</button>
				{:else}
					<form method="POST" action="?/close" use:enhance><button class="danger small"><Icon name="x" size={14} />{tr("Zakończ")}</button></form>
				{/if}
			</div>
			<div class="work">
			<div class="main">
			<div class="screen" bind:this={screen} aria-label={tr("Ekran terminala (kliknij, żeby pisać bezpośrednio)")}></div>
			<div class="say" aria-live="polite">
				{#if ask}
					<div class="msg lvl-{ask.level}"><span class="lk-tile"><Icon name="warn" size={18} /></span><div class="b"><b>{tr('Na pewno uruchomić?')}</b> <code>{ask.cmd}</code><p>{tr(ask.why)}</p>
						<div class="acts"><button class={ask.level === 'bad' ? 'danger' : 'primary'} onclick={() => { const a = ask; if (a) submit(a.cmd, a.task, true); bar?.focus(); }}>{tr('Tak, uruchom')}</button><button onclick={() => { ask = null; bar?.focus(); }}>{tr('Nie, anuluj')}</button></div></div></div>
				{:else if note?.error}
					<div class="msg lvl-bad"><span class="lk-tile"><Icon name="bad" size={18} /></span><div class="b"><b>{tr(note.error.what)}</b><p>{tr(note.error.todo)}</p><div class="acts">{#if note.done}<button class="small" onclick={forClaude}><Icon name="copy" size={14} />{tr('Skopiuj dla Claude’a')}</button>{/if}</div></div></div>
				{:else if state_.todo && !ended}
					<div class="msg lvl-{state_.level}"><span class="lk-tile"><Icon name={state_.id === 'secret' ? 'lock' : 'info'} size={18} /></span><div class="b"><b>{tr(state_.text)}</b><p>{tr(state_.todo)}</p></div></div>
				{:else if note?.look}
					<div class="msg lvl-info"><span class="lk-tile"><Icon name="info" size={18} /></span><div class="b"><b>{tr('Na co patrzeć')}</b><p>{tr(note.look)}</p></div></div>
				{:else if !ended}
					<div class="msg lvl-info"><span class="lk-tile"><Icon name="info" size={18} /></span><div class="b"><b>{tr('Od czego zacząć')}</b><p>{tr('Kliknij coś na liście „Co chcesz zrobić?”. Rzeczy z napisem „tylko sprawdza” niczego nie zepsują.')}</p></div></div>
				{/if}
			</div>
			<div class="keys" role="group" aria-label={tr('Klawisze')}>
				{#each KEYS.filter((k) => !k[3].length || k[3].includes(state_.id)) as [label, seq, tip]}<button class="small" class:hot={KEYS.find((k) => k[0] === label)?.[3].length || (label === 'Przerwij' && state_.id === 'busy')} title={tr(tip)} disabled={!!ended} onclick={() => { ask = null; send(seq); }}>{tr(label)}</button>{/each}
				<details><summary class="small">{tr('Więcej klawiszy')}</summary><div class="more">{#each MORE_KEYS as [label, seq, tip]}<button class="small" title={tr(tip)} disabled={!!ended} onclick={() => send(seq)}><b>{tr(label)}</b><span>{tr(tip)}</span></button>{/each}</div></details>
			</div>
			<div class="cmd">
				{#if (list.length || ideas.length) && line && !ended}
					<ul class="hints" role="listbox" aria-label={tr("Podpowiedzi")}>
						{#each ideas as t}
							<li role="option" aria-selected="false"><button type="button" tabindex="-1" onmousedown={(e) => e.preventDefault()} onclick={() => { line = ''; tasks?.choose(t); }}><Icon name="sparkles" size={14} /><span>{tr(t[0])}</span><span class="d mono">{t[1].replace(/\{(\w+)\}/g, '…')}</span></button></li>
						{/each}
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
				{#if known.length}
					<p class="small what">{#each known as k, i}{#if i}<span class="mute"> {tr('potem')} </span>{/if}{#if k.sudo}<b class="warnc">{tr('jako administrator:')}</b> {/if}<span>{tr(k.text || 'nieznane polecenie, sprawdź, czy wiesz, co robi')}</span>{/each}{#if risky}<b class={risky.level === 'bad' ? 'badc' : 'warnc'}> · {tr(risky.why)}</b>{/if}</p>
				{:else}
					<p class="small mute what">{tr('Możesz też pisać zwykłymi słowami, np. „wolne miejsce”. Enter uruchamia, Tab dokańcza, strzałka w górę przywraca poprzednie polecenie.')}</p>
				{/if}
			</div>
			</div>
			<Tasks bind:this={tasks} values={taskValues} disabled={!!ended} run={(cmd, task) => submit(cmd, task)} put={(cmd) => { line = cmd; bar?.focus(); }} />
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
	.what { margin: 8px 0 0; min-height: 1.5em; }
	.work { display: grid; grid-template-columns: minmax(0, 1fr) 360px; }
	.main { min-width: 0; display: flex; flex-direction: column; }
	/* Always the same room, so the bar does not jump when a message comes. */
	.say { padding: 12px 14px 0; min-height: 84px; }
	.msg { display: flex; gap: 12px; align-items: flex-start; }
	.msg .b { flex: 1; min-width: 0; }
	.msg p { margin: 2px 0 0; color: var(--ink-2); font-size: var(--t-sm); }
	.acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
	.keys { display: flex; flex-wrap: wrap; gap: 6px; padding: 10px 14px; align-items: flex-start; }
	.keys button { min-height: 36px; }
	.keys .hot { border-color: var(--gold-dim); color: var(--gold-ink); }
	.keys summary { min-height: 36px; display: flex; align-items: center; padding: 0 8px; cursor: pointer; color: var(--gold-ink); }
	.keys details[open] { flex-basis: 100%; }
	.more { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 6px; }
	.more button { justify-content: flex-start; text-align: left; white-space: normal; font-weight: 400; height: auto; gap: 10px; }
	.more button b { min-width: 48px; }
	.more button span { color: var(--ink-3); font-size: var(--t-xs); }
	@media (max-width: 1100px) { .work { grid-template-columns: minmax(0, 1fr); } }
	@media (max-width: 700px), (pointer: coarse) { .keys button, .keys summary { min-height: 44px; } }
	.termcard + .card { margin-top: 14px; }
	.recs { list-style: none; padding: 0; margin: 8px 0 0; display: grid; gap: 6px; }
	.recs a { display: inline-flex; gap: 6px; align-items: center; }
	@media (max-width: 700px) { .hints button { flex-wrap: wrap; min-height: 44px; gap: 2px 10px; } .hints .d { margin-left: 0; flex-basis: 100%; text-align: left; } }
</style>
