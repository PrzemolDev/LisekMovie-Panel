// Uploads that keep going while the person walks around the panel. One queue for the whole browser tab: files go
// one after another (or two at once) in chunks, each compared with what the machine wrote, can be paused, go on from where they stopped (also after a lost connection or a
// reloaded page) and are followed until the LisekMovie server shows them.
import { toast } from './toast.svelte.js';
import { checksum } from './file-work.js';
import { sameInside } from './media-facts.js';

const CHUNK = 32 * 1024 * 1024;
const MEMORY = 'lisek.uploads';
const RETRY = [2, 5, 10, 20, 30, 60, 60, 120, 300];
const VIDEO = /\.(mkv|mp4|m4v|webm|mov|avi|wmv|flv|mpe?g|m?2?ts)$/i;
const WISHES = 'lisek.uploads.wishes';

/**
 * wait: in the queue, send: going, retry: the connection broke and it will try again, bad: stopped by an error,
 * check: on the machine and the server is asked about it, ok: finished.
 * @typedef {{ id: number, title: string, library: string|null, root: string, dir: string, sub: string, name: string, file: File, size: number, sent: number,
 *   state: 'wait'|'send'|'retry'|'bad'|'check'|'ok', msg: string, seen: boolean, resume: boolean, path: string, since: number, base: string, over: boolean, film: boolean, show: boolean,
 *   held: boolean, began: number, log: number|null, checks: import('./server/transfers.js').Checks, facts: import('./media-facts.js').Facts|null }} Item
 * held: paused by the person while the others go on, facts: what the browser found inside before sending
 * @typedef {{ xhr: XMLHttpRequest|null, nudge: () => void }} Run
 */

/** many: files at once, limit: MB/s (0: none), calm: give way to people watching, waiting: it does so now
 * @type {{ items: Item[], paused: boolean, speed: number, finished: number, left: any[], many: number, limit: number, calm: boolean, waiting: boolean }} */
export const up = $state({ items: [], paused: false, speed: 0, finished: 0, left: [], many: 1, limit: 0, calm: false, waiting: false });
/** The person's choices from last time. */
export function findWishes() {
	try {
		const w = JSON.parse(localStorage.getItem(WISHES) ?? '{}');
		Object.assign(up, { many: w.many === 2 ? 2 : 1, limit: w.limit > 0 && w.limit <= 1000 ? w.limit : 0, calm: w.calm === true });
	} catch { /* private browsing */ }
}
/** @param {{ many?: number, limit?: number, calm?: boolean }} w */
export function wish(w) {
	Object.assign(up, w);
	free = 0;
	if (!up.calm) up.waiting = false;
	try { localStorage.setItem(WISHES, JSON.stringify({ many: up.many, limit: up.limit, calm: up.calm })); } catch { /* private browsing */ }
	for (const r of runs.values()) r.nudge();
	pump();
}

const OPEN = ['wait', 'send', 'retry'];
export const isOpen = (/** @type {Item} */ i) => OPEN.includes(i.state);
/** Everything the header needs, in one place for the page and the small box on other pages. */
export function totals() {
	const live = up.items.filter((i) => i.state !== 'bad');
	const size = live.reduce((n, i) => n + i.size, 0), sent = live.reduce((n, i) => n + (isOpen(i) ? i.sent : i.size), 0);
	const open = up.items.filter(isOpen);
	return { open: open.length, all: up.items.length, done: up.items.filter((i) => i.state === 'check' || i.state === 'ok').length, bad: up.items.filter((i) => i.state === 'bad').length, size, sent, part: size ? sent / size : 0, seconds: up.speed > 0 && open.length ? (size - sent) / up.speed : null };
}

let n = 0;
/** Files being sent now. @type {Map<number, Run>} */
const runs = new Map();
/** @type {{ t: number, b: number }[]} */
let marks = [];
/** @type {any} */
let awake = null;
/** Wait, unless something wakes it earlier. @param {Run} run @param {number} ms */
const nap = (run, ms) => new Promise((r) => { const t = setTimeout(r, ms); run.nudge = () => { clearTimeout(t); r(undefined); }; });

const keyOf = (/** @type {File} */ f) => `${f.name}|${f.size}|${f.lastModified}`;

// ---- files left half-sent by a reload: the page cannot open them again by itself, but knows where they belong ----
function remembered() {
	try {
		const a = JSON.parse(localStorage.getItem(MEMORY) ?? '[]');
		return Array.isArray(a) ? a.filter((r) => r && typeof r.key === 'string' && Date.now() - r.at < 14 * 86400000) : [];
	} catch {
		return [];
	}
}
/** @param {any[]} a */
function remember(a) {
	try {
		localStorage.setItem(MEMORY, JSON.stringify(a.slice(-200)));
	} catch { /* private browsing: no resuming after a reload */ }
}
const forget = (/** @type {string} */ key) => remember(remembered().filter((r) => r.key !== key));
/** Fill `up.left` with files this browser started and did not finish. */
export function findLeft() {
	const mine = new Set(up.items.map((i) => keyOf(i.file)));
	up.left = remembered().filter((r) => !mine.has(r.key) && r.started);
}
/** The person gives up on a half-sent file: remove it from the machine too. @param {any} r */
export async function dropLeft(r) {
	forget(r.key);
	findLeft();
	await fetch(address(r, 'abort=1'), { method: 'POST' }).catch(() => {});
}
/** Chosen files that this browser was already sending go on at once; the rest comes back. @param {{ path: string, file: File }[]} files @param {string} [base] the page asking */
export function resumeKnown(files, base = MACHINE) {
	const mem = remembered().filter((r) => r.started && (r.base ?? MACHINE) === base);
	const rest = [], again = [];
	for (const f of files) {
		const r = mem.find((x) => x.key === keyOf(f.file));
		if (r && !up.items.some((i) => isOpen(i) && keyOf(i.file) === r.key)) again.push({ ...r, file: f.file, resume: true });
		else rest.push(f);
	}
	if (again.length) {
		enqueue(again);
		toast('info', again.length === 1 ? `Kończę „${again[0].title}” od miejsca, w którym przerwano.` : `Kończę przerwane pliki: ${again.length}.`);
	}
	return rest;
}

const MACHINE = '/maszyna/pliki';
/** The page these files belong to: Pliki of the server machine, or of one of the owner's computers. @param {{ base?: string, dir: string, name: string }} i @param {string} q */
const address = (i, q) => `${i.base ?? MACHINE}/wyslij?dir=${encodeURIComponent(i.dir)}&name=${encodeURIComponent(i.name)}&${q}`;

/** @param {{ title: string, library: string|null, root: string, sub: string, name: string, file: File, resume?: boolean, base?: string, over?: boolean, film?: boolean, show?: boolean, facts?: import('./media-facts.js').Facts|null }[]} list film: check the folder for its pictures afterwards; show: the series' folder, one above the season */
export function enqueue(list) {
	for (const f of list) {
		const dir = f.sub ? `${f.root}/${f.sub}` : f.root;
		const base = f.base ?? MACHINE, over = !!f.over, film = !!f.film, show = !!f.show;
		up.items.push({ id: ++n, title: f.title, library: f.library, root: f.root, sub: f.sub, dir, name: f.name, file: f.file, size: f.file.size, sent: 0, state: 'wait', msg: '', seen: false, resume: !!f.resume, path: `${dir}/${f.name}`, since: 0, base, over, film, show, held: false, began: 0, log: null, checks: {}, facts: f.facts ?? null });
		const key = keyOf(f.file);
		remember([...remembered().filter((r) => r.key !== key), { key, title: f.title, library: f.library, root: f.root, sub: f.sub, dir, name: f.name, started: !!f.resume, at: Date.now(), base, over, film, show }]);
	}
	findLeft();
	pump();
}

export function pause() {
	up.paused = true;
	up.speed = 0;
	for (const r of runs.values()) { r.xhr?.abort(); r.nudge(); }
}
export function resume() {
	up.paused = false;
	pump();
}
/** Pause one file, the next ones go on; or let it go again. @param {Item} i */
export function hold(i) {
	i.held = !i.held;
	const run = runs.get(i.id);
	if (i.held && run) { run.xhr?.abort(); run.nudge(); }
	pump();
}
/** Change the order of the files that wait. @param {Item} i @param {-1|1} step */
export function move(i, step) {
	const at = up.items.indexOf(i), open = (/** @type {Item} */ x) => x.state === 'wait';
	let to = at + step;
	while (up.items[to] && !open(up.items[to])) to += step;
	if (!up.items[to]) return;
	const list = up.items.filter((x) => x !== i);
	list.splice(to, 0, i);
	up.items = list;
}
/** Try a stopped file once more, from where it stopped. @param {Item} i */
export function again(i) {
	i.state = 'wait';
	i.msg = '';
	i.resume = true;
	i.held = false;
	if (up.paused) up.paused = false;
	pump();
}
/** @param {Item} i */
export async function cancel(i) {
	const run = runs.get(i.id), done = i.state === 'check' || i.state === 'ok';
	up.items = up.items.filter((x) => x.id !== i.id);
	if (done) return;
	forget(keyOf(i.file));
	if (run) { run.xhr?.abort(); run.nudge(); }
	if (i.sent && i.state !== 'bad') note(i, 'cancelled');
	await fetch(address(i, 'abort=1'), { method: 'POST' }).catch(() => {});
}
export function cancelAll() {
	for (const i of up.items.filter((x) => isOpen(x) || x.state === 'bad')) cancel(i);
	up.paused = false;
}
export const clearDone = () => (up.items = up.items.filter((i) => isOpen(i) || i.state === 'bad'));

class Stop extends Error {}

/** One request with progress. Resolves with the panel's answer, rejects when the connection breaks. @param {string} url @param {Blob|null} body @param {Run} run @param {(b: number) => void} [seen] @returns {Promise<any>} */
function post(url, body, run, seen) {
	return new Promise((ok, bad) => {
		const x = (run.xhr = new XMLHttpRequest());
		x.open('POST', url);
		x.setRequestHeader('Content-Type', 'application/octet-stream');
		x.upload.onprogress = (e) => seen?.(e.loaded);
		x.onload = () => {
			let r;
			try {
				r = JSON.parse(x.responseText);
			} catch {
				r = null;
			}
			if (x.status >= 500 || !r) bad(new Error(r?.message || 'Panel nie odpowiedział.'));
			else if (x.status >= 400) bad(new Stop(r.message || 'Panel odmówił.'));
			else ok(r);
		};
		x.onerror = () => bad(new Error('Połączenie się zerwało.'));
		x.onabort = () => bad(new Error('abort'));
		x.send(body);
	});
}

function measure() {
	const t = Date.now(), b = up.items.reduce((s, i) => s + (isOpen(i) ? i.sent : i.state === 'bad' ? 0 : i.size), 0);
	marks.push({ t, b });
	marks = marks.filter((m) => t - m.t < 30000);
	const a = marks[0];
	up.speed = t - a.t > 1500 ? Math.max(0, ((b - a.b) * 1000) / (t - a.t)) : up.speed;
}

/** @param {Item} i @param {Run} run */
async function send(i, run) {
	const stopped = () => up.paused || i.held || !up.items.includes(i);
	i.began ||= Date.now();
	await giveWay(i, run);
	if (stopped()) throw new Error('abort');
	if (i.sub) {
		const m = await post(`${i.base}/wyslij?dir=${encodeURIComponent(i.root)}&mkdir=${encodeURIComponent(i.sub)}`, null, run);
		if (!m.ok) throw new Stop(m.message);
	}
	let off = 0;
	if (i.resume && i.size) {
		const r = await post(address(i, `have=${i.size}`), null, run);
		off = r.have ?? 0;
		// The last piece may have been cut off before it was compared: send it again from its beginning.
		if (r.sums && off) off = Math.floor((Math.min(off, i.size) - 1) / CHUNK) * CHUNK;
	}
	i.sent = off;
	marks = [];
	measure();
	i.resume = true; // from now on every new try goes on from the machine's copy
	const key = keyOf(i.file);
	remember(remembered().map((r) => (r.key === key ? { ...r, started: true } : r)));
	for (let slips = 0; off < i.size || (i.size === 0 && off === 0); ) {
		await giveWay(i, run);
		if (stopped()) throw new Error('abort');
		// With a speed limit smaller pieces, so that the line is not filled for half a minute at a time.
		const part = i.file.slice(off, off + (up.limit ? Math.min(CHUNK, Math.max(1 << 20, up.limit * 4e6)) : CHUNK)), from = off;
		const sum = i.base === MACHINE ? await checksum(part) : null;
		// Half of a chunk's progress is reaching the panel, the other half is the panel passing it to the machine.
		const r = await post(address(i, `offset=${off}${sum ? `&sha=${sum}` : ''}`), part, run, (b) => { i.sent = from + Math.min(part.size, b) / 2; measure(); });
		if (r.ok) {
			off = Math.max(off + part.size, 1);
			slips = 0;
		} else if (r.raw === 'checksum') {
			if (++slips > 3) throw new Stop('Plik ciągle dociera uszkodzony. Sprawdź połączenie i dyski, a potem naciśnij „Wznów”.');
		}
		else {
			const have = /^offset (\d+)$/.exec(r.raw ?? '');
			if (!have || ++slips > 3) throw new Stop(r.message || 'Nie udało się zapisać pliku.');
			off = Number(have[1]);
			if (off > i.size) off = 0;
		}
		i.sent = Math.min(off, i.size);
		measure();
		await pace(part.size, run);
	}
	const d = await post(address(i, `done=${i.size}${i.over ? '&over=1' : ''}&began=${i.began}&title=${encodeURIComponent(i.title)}&library=${encodeURIComponent(i.library ?? '')}`), null, run);
	if (!d.ok) throw new Stop(d.message || 'Nie udało się zapisać pliku.');
	if (d.message && d.message !== i.name) {
		i.msg = `Zapisany jako „${d.message}”, bo taka nazwa już była.`;
		i.path = `${i.dir}/${d.message}`;
	}
	i.log = d.log ?? null;
	i.checks = { content: d.content ?? null, ...(VIDEO.test(i.name) ? { opens: d.opens ?? null } : {}) };
	// Pieces compared one by one say more than the length and the tracks.
	if (d.content !== 'all' && i.facts && d.facts) learn(i, { tracks: sameInside(i.facts, d.facts) });
	if (d.opens === false) i.msg = 'Plik jest na maszynie, ale nie da się go otworzyć jako filmu. Sprawdź, czy oryginał nie jest uszkodzony.';
}
/** Something new is known about a file that arrived: show it and write it into the history. @param {Item} i @param {import('./server/transfers.js').Checks} more */
function learn(i, more) {
	i.checks = { ...i.checks, ...more };
	if (i.log) tell({ id: i.log, ...more });
}

/** Ask the server to look at the library, once, after its last file. @param {Item} i */
async function scan(i) {
	if (!i.library || up.items.some((x) => x.root === i.root && isOpen(x))) return;
	const f = new FormData();
	f.set('dir', i.root);
	await fetch('/maszyna/pliki?/scan', { method: 'POST', body: f, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' } }).catch(() => {});
}

/** Somebody is watching and the person asked to give way: wait, looking again every half a minute. @param {Item} i @param {Run} run */
async function giveWay(i, run) {
	while (up.calm && i.base === MACHINE && !up.paused && !i.held) {
		if (Date.now() - looked.at > 30000) {
			looked.at = Date.now();
			looked.watching = !!(await fetch('/maszyna/pliki/ruch').then((r) => r.json()).catch(() => null))?.watching;
		}
		up.waiting = looked.watching;
		if (!looked.watching) return;
		up.speed = 0;
		await nap(run, 30000);
	}
	up.waiting = false;
}
const looked = { at: 0, watching: false };

/** Keep to the speed limit, together for all files being sent. @param {number} size @param {Run} run */
async function pace(size, run) {
	if (!up.limit) return;
	free = Math.max(free, Date.now() - 1000) + (size / (up.limit * 1e6)) * 1000;
	if (free > Date.now()) await nap(run, free - Date.now());
}
let free = 0;

/** Start as many files as the person allows; each goes on by itself until it ends. */
function pump() {
	for (let i = next(); i && !up.paused && runs.size < up.many; i = next()) work(i);
}

/** One file from start to end, with every new try after a broken connection. @param {Item} it */
async function work(it) {
	/** @type {Run} */
	const run = { xhr: null, nudge: () => {} };
	if (!runs.size && 'wakeLock' in navigator) navigator.wakeLock.request('screen').then((l) => { if (runs.size) awake = l; else l.release(); }).catch(() => null);
	runs.set(it.id, run);
	it.state = 'send';
	it.msg = '';
	for (let tries = 0; ; ) {
		const at = it.sent;
		try {
			await send(it, run);
			forget(keyOf(it.file));
			it.sent = it.size;
			it.since = Date.now();
			it.state = it.library && VIDEO.test(it.name) ? 'check' : 'ok';
			up.finished++;
			await scan(it);
			follow();
			break;
		} catch (e) {
			if (!up.items.includes(it)) break; // cancelled
			it.resume = true;
			if (up.paused || it.held) {
				it.state = 'wait';
				break;
			}
			if (it.sent > at) tries = 0; // it moved on: the connection only breaks now and then
			if (e instanceof Stop || tries >= RETRY.length) {
				it.state = 'bad';
				it.msg = /** @type {Error} */ (e).message;
				note(it, 'bad');
				await scan(it);
				break;
			}
			it.state = 'retry';
			up.speed = 0;
			it.msg = 'Połączenie się zerwało. Spróbuję dalej za chwilę, od miejsca przerwania.';
			await nap(run, RETRY[tries++] * 1000);
			if (!up.items.includes(it)) break;
			if (up.paused || it.held) {
				it.state = 'wait';
				break;
			}
			it.state = 'send';
			it.msg = '';
		}
	}
	runs.delete(it.id);
	pump();
	if (runs.size) return;
	up.speed = 0;
	up.waiting = false;
	awake?.release?.().catch(() => {});
	awake = null;
	const t = totals();
	if (!up.paused && !t.open && up.items.length) toast(t.bad ? 'bad' : 'ok', t.bad ? `Wgrano ${t.done}, nie udało się: ${t.bad}` : `Wgrano: ${t.done}`);
}
const next = () => up.items.find((i) => i.state === 'wait' && !i.held && !runs.has(i.id));

/** The panel's history: what did not arrive (a finished file is noted by the panel itself). @param {Item} i @param {'bad'|'cancelled'} state */
const note = (i, state) => { if (i.base === MACHINE) tell({ state, title: i.title, path: i.path, library: i.library, size: i.size, message: i.msg || null }); };
const tell = (/** @type {any} */ body) => fetch(`${MACHINE}/historia`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});

let following = false;
/** Is everything in the folder of a film or a series? The server puts the poster and the backdrop there itself, soon after it finds the film. @param {Item} i */
async function complete(i) {
	const r = await fetch(`/maszyna/pliki/lista?p=${encodeURIComponent(i.show ? i.dir.split('/').slice(0, -1).join('/') : i.dir)}`).then((x) => x.json()).catch(() => null);
	if (!r?.entries) return true;
	const names = r.entries.map((/** @type {any} */ e) => e.name);
	const poster = names.includes('poster.jpg'), banner = names.includes('backdrop.jpg');
	if (!(poster && banner) && Date.now() - i.since < 240000) {
		i.msg = i.show ? 'Odcinek już widać. Serwer pobiera plakat i baner serialu.' : 'Film już widać. Serwer pobiera plakat i baner.';
		return false;
	}
	learn(i, { pictures: poster && banner });
	if (i.show) i.msg = poster && banner ? 'Folder serialu ma plakat i baner.' : poster ? 'Odcinek widać, ale w folderze serialu nie ma banera.' : banner ? 'Odcinek widać, ale w folderze serialu nie ma plakatu.' : 'Odcinek widać, ale w folderze serialu nie ma plakatu ani banera.';
	else i.msg = poster && banner ? 'Folder kompletny: film, plakat i baner.' : poster ? 'Film widać, ale w folderze nie ma banera.' : banner ? 'Film widać, ale w folderze nie ma plakatu.' : 'Film widać, ale w folderze nie ma plakatu ani banera.';
	return true;
}

/** Ask every few seconds whether the server already shows the uploaded films, for up to 15 minutes. */
async function follow() {
	if (following) return;
	following = true;
	for (let i; (i = up.items.filter((x) => x.state === 'check')).length; ) {
		await new Promise((r) => setTimeout(r, 4000));
		for (const it of i) {
			if (it.seen) {
				if (await complete(it)) it.state = 'ok';
				continue;
			}
			const r = await fetch(`/maszyna/pliki/stan?p=${encodeURIComponent(it.path)}`).then((x) => x.json()).catch(() => null);
			if (r?.title) {
				it.seen = true;
				learn(it, { server: true });
				it.since = Date.now();
				if (!(it.film || it.show) || (await complete(it))) it.state = 'ok';
			} else if (r?.unknown) {
				it.state = 'ok';
				it.msg ||= 'Wgrany. Serwer doda go przy odświeżaniu biblioteki.';
			} else if (r?.scan?.status === 'failed') {
				it.state = 'ok';
				it.msg = 'Wgrany, ale serwer nie odświeżył biblioteki. Naciśnij „Odśwież bibliotekę”.';
			} else if (Date.now() - it.since > 900000) {
				it.state = 'ok';
				it.msg = 'Wgrany, ale serwer jeszcze go nie pokazuje. Sprawdź nazwę i uprawnienia.';
			}
		}
	}
	following = false;
}
