// Everything the page "Biblioteka" shows, read from the server's database through the root helper and kept for a few
// minutes: a big library is thousands of rows and does not change while someone looks at it.
import { app } from './app.js';
import { getSetting, setSetting } from './db.js';
import { deviceHistory } from './devices.js';
import { explainAgent } from './host.js';
import { compareCopies, describe, polish, polishText } from '../media-facts.js';
import { PLAYERS, compatibility, factsOf, findTwice, groupIssues, issueKey, name, outlook, realGaps, showOf } from '../library.js';

/** @typedef {import('../library.js').Item} Item */
const KEEP = 5 * 60000, PAGES = 40, LIST = 300;
const G = /** @type {any} */ (globalThis);
/** @type {Map<string, { at: number, p: Promise<any> }>} */
const kept = (G.__lmpLibrary ??= new Map());

/** An answer in plain words is an exception, so that a page has one place to show it. @param {string} cmd */
async function ask(cmd) {
	const r = await app().host.call(cmd, 120000);
	if (!r || r.ok === false) throw new Error(explainAgent(r?.message ?? '') || 'Brak odpowiedzi');
	return r;
}
/** @template T @param {string} key @param {() => Promise<T>} get @returns {Promise<T>} */
function keep(key, get) {
	const hit = kept.get(key);
	if (hit && Date.now() - hit.at < KEEP) return hit.p;
	const p = get();
	kept.set(key, { at: Date.now(), p });
	p.catch(() => { if (kept.get(key)?.p === p) kept.delete(key); });
	return p;
}
export const forgetLibrary = () => kept.clear();

const items = () => keep('media', async () => {
	/** @type {Item[]} */
	const all = [];
	for (let i = 0; i < PAGES; i++) {
		const { media } = await ask(`lib-media ${i * 1000}`);
		all.push(...media);
		if (media.length < 1000) return { all, cut: false };
	}
	return { all, cut: true };
});
const plays = () => keep('plays', async () => (await ask('lib-plays')).data);
const issues = () => keep('issues', async () => (await ask('lib-issues')).issues.map((/** @type {any} */ i) => { let details = {}; try { details = JSON.parse(i.details ?? '{}'); } catch { /* cut in the middle: the title is enough */ } return { ...i, details }; }));
/** Sizes change with every film added, so they are kept for a minute only. */
const sizes = () => { if (Date.now() - (kept.get('sizes')?.at ?? 0) > 60000) kept.delete('sizes'); return keep('sizes', () => ask('lib-sizes')); };

/** @typedef {{ key: string, title: string, by: string, at: number }} Hidden */
/** @returns {Hidden[]} */
const hiddenList = () => getSetting(app().db, 'libraryHidden', []);
/** Hide a problem or show it again. @param {{ key: string, title: string }} what @param {string|null} by null: show it again */
export function hide(what, by) {
	const rest = hiddenList().filter((h) => h.key !== what.key);
	setSetting(app().db, 'libraryHidden', by ? [{ ...what, by, at: Date.now() }, ...rest].slice(0, 2000) : rest);
}

/** Problems the server found, files it lost sight of, and films with no Polish in them. */
export async function health() {
	const [list, { all, cut }] = await Promise.all([issues(), items()]), hidden = hiddenList();
	const lost = all.filter((m) => m.state === 'missing').map((m) => ({ kind: 'missing', title: name(m), library: m.library, path: m.path, details: {}, since: 0 }));
	const found = realGaps([...list, ...lost], all), groups = groupIssues(found, new Set(hidden.map((h) => h.key)));
	/** Films one by one, episodes by series; `langs`: what the files say about their sound. @type {Map<string, { title: string, library: string, path: string, n: number, langs: string[] }>} */
	const foreign = new Map();
	let untold = 0;
	const there = all.filter((m) => m.state !== 'missing' && m.type !== 'concert');
	for (const m of there) {
		const f = factsOf(m), p = polish(f, { name: m.path.split('/').pop() });
		if (!f || p.voice || p.subs) continue;
		if (f.audio.some((a) => !a.lang) || f.subs.some((s) => !s.lang)) { untold++; continue; }
		const key = m.type === 'episode' ? `${m.library}|${m.series}` : m.id, o = foreign.get(key);
		const langs = f.audio.map((a) => a.lang.toUpperCase());
		if (o) { o.n++; o.langs = [...new Set([...o.langs, ...langs])]; }
		else foreign.set(key, { title: m.type === 'episode' ? showOf(m) : name(m), library: m.library, path: m.path, n: 1, langs: [...new Set(langs)] });
	}
	const open = new Set(found.map(issueKey));
	return {
		total: there.length, cut, unread: there.filter((m) => !m.probed).length, untold,
		groups: groups.map((g) => ({ ...g, count: g.list.length, list: g.list.slice(0, LIST).map(({ details, ...i }) => ({ ...i, path: i.path || details?.path || null })) })),
		hidden: hidden.filter((h) => open.has(h.key)).slice(0, LIST),
		foreign: [...foreign.values()].sort((a, b) => a.title.localeCompare(b.title, 'pl')).slice(0, LIST), foreignCount: foreign.size
	};
}

/** Films and episodes that are there more than once, each copy in words and which one is better. */
export async function twice() {
	const { all, cut } = await items(), list = findTwice(all);
	const copy = (/** @type {Item} */ m) => { const facts = factsOf(m); return { facts, polish: polish(facts, { name: m.path.split('/').pop() }), size: m.size ?? 0 }; };
	const real = list.filter((t) => t.how === 'same' || t.how === 'copies');
	return {
		cut, extra: real.reduce((s, t) => s + t.extra, 0), count: real.length, slips: list.filter((t) => t.how === 'season' || t.how === 'number').length, versions: list.filter((t) => t.how === 'versions').length,
		list: list.slice(0, LIST).map((t) => {
			const c = t.copies.map(copy), cmp = c.length === 2 ? compareCopies(c[0], c[1]) : null;
			return { ...t, compare: cmp, copies: t.copies.map((m, i) => ({ path: m.path, size: m.size, text: c[i].facts ? describe(/** @type {any} */ (c[i].facts)) : '', polish: c[i].facts ? polishText(c[i].polish).text : '' })) };
		})
	};
}

/** What plays without work for the machine on which app, and what was watched in the last 30 days. */
export async function devices() {
	const [{ all, cut }, seen] = await Promise.all([items(), plays()]);
	const every = compatibility(all, seen.plays), apps = Object.keys(PLAYERS);
	const sums = Object.fromEntries(apps.map((a) => { const c = { direct: 0, light: 0, convert: 0, unknown: 0 }; for (const x of every) c[/** @type {keyof typeof c} */ (x.apps[a].way)]++; return [a, c]; }));
	/** Episodes of one series that behave alike are one row. @type {Map<string, any>} */
	const rows = new Map();
	for (const { item: m, apps: w } of every) {
		const key = m.type === 'episode' ? [m.library, m.series, ...apps.map((a) => w[a].way + w[a].by)].join('|') : m.id, o = rows.get(key);
		if (o) { o.n++; continue; }
		const f = factsOf(m);
		rows.set(key, { title: m.type === 'episode' ? showOf(m) : name(m), n: 1, episode: m.type === 'episode', path: m.path, text: f ? describe(f) : '', pictureSubs: (m.streams ?? []).some((s) => s.t === 'subtitle' && /pgs|dvd_sub|dvb_sub|xsub/.test(s.c ?? '')), apps: w, hard: apps.filter((a) => w[a].way === 'convert').length });
	}
	/** @type {Record<string, number>} */
	const watched = {};
	for (const p of seen.plays) if (p.app) watched[p.app] = (watched[p.app] ?? 0) + p.n;
	const days = /** @type {any[]} */ (seen.days), sum = (/** @type {string} */ k) => days.reduce((s, d) => s + (d[k] ?? 0), 0);
	return { cut, total: every.length, sums, watched, stats: { plays: sum('n'), transcoded: sum('transcoded'), hours: Math.round(sum('seconds') / 3600), days }, rows: [...rows.values()].sort((a, b) => b.hard - a.hard || a.title.localeCompare(b.title, 'pl')).slice(0, 3000), more: Math.max(0, rows.size - 3000) };
}

const LABELS = /** @type {Record<string, string>} */ ({ upload: 'Folder na wgrane pliki', backup: 'Kopie bazy danych' });
/** Each disk with what lies on it and how it will look in 30 and 90 days, from the panel's own notes. */
export async function space() {
	const { host, db } = app(), r = await sizes(), status = host.get().status, notes = deviceHistory(db, status, '90d');
	const mounts = /** @type {any[]} */ (status?.disks ?? []), mountOf = (/** @type {string} */ p) => mounts.filter((m) => m.mount === '/' || p === m.mount || p.startsWith(m.mount + '/')).sort((a, b) => b.mount.length - a.mount.length)[0]?.mount ?? null;
	/** @type {Map<string, any>} */
	const disks = new Map();
	for (const d of r.disks) {
		if (!d.size) continue;
		const o = disks.get(d.dev) ?? { dev: d.dev, mount: mountOf(d.path), size: d.size, free: d.free, places: [] };
		o.places.push({ label: LABELS[d.kind] ?? d.label, path: d.path, kind: d.kind });
		disks.set(d.dev, o);
	}
	return {
		libraries: r.libraries,
		disks: [...disks.values()].map((d) => ({ ...d, pct: Math.round(((d.size - d.free) / d.size) * 100), outlook: outlook((notes['mount:' + d.mount] ?? []).filter((/** @type {any[]} */ p) => p[2] != null).map((/** @type {any[]} */ p) => /** @type {[number, number]} */ ([p[0], p[2]])), d) }))
	};
}
