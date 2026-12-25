// Uploads that keep going while the person walks around the panel. One queue for the whole browser tab: files go
// one after another in chunks, can be paused, go on from where they stopped (also after a lost connection or a
// reloaded page) and are followed until the LisekMovie server shows them.
import { toast } from './toast.svelte.js';

const CHUNK = 32 * 1024 * 1024;
const MEMORY = 'lisek.uploads';
const RETRY = [2, 5, 10, 20, 30, 60];

/**
 * wait: in the queue, send: going, retry: the connection broke and it will try again, bad: stopped by an error,
 * check: on the machine and the server is asked about it, ok: finished.
 * @typedef {{ id: number, title: string, library: string|null, root: string, dir: string, sub: string, name: string, file: File, size: number, sent: number,
 *   state: 'wait'|'send'|'retry'|'bad'|'check'|'ok', msg: string, seen: boolean, resume: boolean, path: string, since: number, base: string, over: boolean, film: boolean, show: boolean }} Item
 */

/** @type {{ items: Item[], paused: boolean, speed: number, finished: number, left: any[] }} */
export const up = $state({ items: [], paused: false, speed: 0, finished: 0, left: [] });

const OPEN = ['wait', 'send', 'retry'];
export const isOpen = (/** @type {Item} */ i) => OPEN.includes(i.state);
/** Everything the header needs, in one place for the page and the small box on other pages. */
export function totals() {
	const live = up.items.filter((i) => i.state !== 'bad');
	const size = live.reduce((n, i) => n + i.size, 0), sent = live.reduce((n, i) => n + (isOpen(i) ? i.sent : i.size), 0);
	const open = up.items.filter(isOpen);
	return { open: open.length, all: up.items.length, done: up.items.filter((i) => i.state === 'check' || i.state === 'ok').length, bad: up.items.filter((i) => i.state === 'bad').length, size, sent, part: size ? sent / size : 0, seconds: up.speed > 0 && open.length ? (size - sent) / up.speed : null };
}

let n = 0, busy = false;
/** @type {XMLHttpRequest|null} */
let xhr = null;
/** @type {{ t: number, b: number }[]} */
let marks = [];
/** @type {any} */
let awake = null;
/** Wakes a waiting retry at once. */
let nudge = () => {};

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

/** @param {{ title: string, library: string|null, root: string, sub: string, name: string, file: File, resume?: boolean, base?: string, over?: boolean, film?: boolean, show?: boolean }[]} list film: check the folder for its pictures afterwards; show: the series' folder, one above the season */
export function enqueue(list) {
	for (const f of list) {
		const dir = f.sub ? `${f.root}/${f.sub}` : f.root;
		const base = f.base ?? MACHINE, over = !!f.over, film = !!f.film, show = !!f.show;
		up.items.push({ id: ++n, title: f.title, library: f.library, root: f.root, sub: f.sub, dir, name: f.name, file: f.file, size: f.file.size, sent: 0, state: 'wait', msg: '', seen: false, resume: !!f.resume, path: `${dir}/${f.name}`, since: 0, base, over, film, show });
		const key = keyOf(f.file);
		remember([...remembered().filter((r) => r.key !== key), { key, title: f.title, library: f.library, root: f.root, sub: f.sub, dir, name: f.name, started: !!f.resume, at: Date.now(), base, over, film, show }]);
	}
	findLeft();
	pump();
}

export function pause() {
	up.paused = true;
	up.speed = 0;
	xhr?.abort();
	nudge();
}
export function resume() {
	up.paused = false;
	nudge();
	pump();
}
/** Try a stopped file once more, from where it stopped. @param {Item} i */
export function again(i) {
	i.state = 'wait';
	i.msg = '';
	i.resume = true;
	if (up.paused) up.paused = false;
	pump();
}
/** @param {Item} i */
export async function cancel(i) {
	const going = i.state === 'send' || i.state === 'retry', done = i.state === 'check' || i.state === 'ok';
	up.items = up.items.filter((x) => x.id !== i.id);
	if (done) return;
	forget(keyOf(i.file));
	if (going) {
		xhr?.abort();
		nudge();
	}
	await fetch(address(i, 'abort=1'), { method: 'POST' }).catch(() => {});
}
export function cancelAll() {
	for (const i of up.items.filter((x) => isOpen(x) || x.state === 'bad')) cancel(i);
	up.paused = false;
}
export const clearDone = () => (up.items = up.items.filter((i) => isOpen(i) || i.state === 'bad'));

class Stop extends Error {}

/** One request with progress. Resolves with the panel's answer, rejects when the connection breaks. @param {string} url @param {Blob|null} body @param {(b: number) => void} [seen] @returns {Promise<any>} */
function post(url, body, seen) {
	return new Promise((ok, bad) => {
		const x = (xhr = new XMLHttpRequest());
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

/** @param {Item} i */
async function send(i) {
	if (i.sub) {
		const m = await post(`${i.base}/wyslij?dir=${encodeURIComponent(i.root)}&mkdir=${encodeURIComponent(i.sub)}`, null);
		if (!m.ok) throw new Stop(m.message);
	}
	let off = 0;
	if (i.resume && i.size) off = (await post(address(i, `have=${i.size}`), null)).have ?? 0;
	i.sent = off;
	marks = [];
	measure();
	i.resume = true; // from now on every new try goes on from the machine's copy
	const key = keyOf(i.file);
	remember(remembered().map((r) => (r.key === key ? { ...r, started: true } : r)));
	for (let slips = 0; off < i.size || (i.size === 0 && off === 0); ) {
		const part = i.file.slice(off, off + CHUNK), from = off;
		// Half of a chunk's progress is reaching the panel, the other half is the panel passing it to the machine.
		const r = await post(address(i, `offset=${off}`), part, (b) => { i.sent = from + Math.min(part.size, b) / 2; measure(); });
		if (r.ok) off = Math.max(off + part.size, 1);
		else {
			const have = /^offset (\d+)$/.exec(r.raw ?? '');
			if (!have || ++slips > 3) throw new Stop(r.message || 'Nie udało się zapisać pliku.');
			off = Number(have[1]);
			if (off > i.size) off = 0;
		}
		i.sent = Math.min(off, i.size);
		measure();
	}
	const d = await post(address(i, `done=${i.size}${i.over ? '&over=1' : ''}`), null);
	if (!d.ok) throw new Stop(d.message || 'Nie udało się zapisać pliku.');
	if (d.message && d.message !== i.name) {
		i.msg = `Zapisany jako „${d.message}”, bo taka nazwa już była.`;
		i.path = `${i.dir}/${d.message}`;
	}
}

/** Ask the server to look at the library, once, after its last file. @param {Item} i */
async function scan(i) {
	if (!i.library || up.items.some((x) => x.root === i.root && isOpen(x))) return;
	const f = new FormData();
	f.set('dir', i.root);
	await fetch('/maszyna/pliki?/scan', { method: 'POST', body: f, headers: { 'x-sveltekit-action': 'true', accept: 'application/json' } }).catch(() => {});
}

async function pump() {
	if (busy) return;
	busy = true;
	if ('wakeLock' in navigator) awake = await navigator.wakeLock.request('screen').catch(() => null);
	let tries = 0;
	for (let i = next(); i && !up.paused; i = next()) {
		const it = i;
		it.state = 'send';
		it.msg = '';
		try {
			await send(it);
			tries = 0;
			forget(keyOf(it.file));
			it.sent = it.size;
			it.since = Date.now();
			it.state = it.library && /\.(mkv|mp4|m4v|webm|mov|avi|wmv|flv|mpe?g|m?2?ts)$/i.test(it.name) ? 'check' : 'ok';
			up.finished++;
			await scan(it);
			follow();
		} catch (e) {
			if (!up.items.includes(it)) continue; // cancelled
			it.resume = true;
			if (up.paused) {
				it.state = 'wait';
				break;
			}
			if (e instanceof Stop || tries >= RETRY.length) {
				it.state = 'bad';
				it.msg = /** @type {Error} */ (e).message;
				tries = 0;
				await scan(it);
				continue;
			}
			it.state = 'retry';
			up.speed = 0;
			it.msg = 'Połączenie się zerwało. Spróbuję dalej za chwilę, od miejsca przerwania.';
			const s = RETRY[tries++];
			await new Promise((r) => {
				const t = setTimeout(r, s * 1000);
				nudge = () => { clearTimeout(t); r(undefined); };
			});
			nudge = () => {};
			if (up.items.includes(it)) it.state = 'wait';
		}
	}
	busy = false;
	up.speed = 0;
	awake?.release?.().catch(() => {});
	const t = totals();
	if (!up.paused && !t.open && up.items.length) toast(t.bad ? 'bad' : 'ok', t.bad ? `Wgrano ${t.done}, nie udało się: ${t.bad}` : `Wgrano: ${t.done}`);
	// Something was added or resumed in the last moment.
	if (!up.paused && next()) pump();
}
const next = () => up.items.find((i) => i.state === 'wait');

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
