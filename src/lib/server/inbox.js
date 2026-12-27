// The folder "Do dodania" on the machine: films put there in any way (a disk, a torrent, another program) are noticed,
// recognised and checked, and wait for one click. Only when the administrator turned it on, and only what leaves
// nothing to decide, goes into the library by itself. Nothing is ever deleted or overwritten.
import { audit, getSetting, setSetting } from './db.js';
import { explainAgent, pathArg } from './host.js';
import { rootOf } from './files.js';
import { lookUp, numberIs } from './film-id.js';
import { noteTransfer } from './transfers.js';
import { fromProbe, polish } from '../media-facts.js';
import { judge } from '../add-plan.js';
import { PICTURES, foldTitle, guessType, idTag, parseName, planFiles, resolvePlace, showFolder, showName, takeIds } from '../media-names.js';
import { ext, kindOf } from '../file-kinds.js';

const EVERY = 2 * 60e3;
/** A file must stay the same this long before the panel touches it. */
const QUIET = 90;
/** Names other programs give to files they have not finished. */
export const UNFINISHED = /\.(part|partial|crdownload|download|!qb|!ut|bc!|aria2|filepart|tmp|temp)$/i;

/** @typedef {{ path: string, size: number, mtime: number }} Lying path: from the folder down */
/** @typedef {{ path: string, nice: string, title: string, library: string|null, state: 'ready'|'look'|'there'|'bad', sure: boolean, id: string, notes: import('../add-plan.js').Note[], files: Place[] }} Found */
/** @typedef {{ title: string, library: string|null, root: string, sub: string, name: string, from: string }} Place */

/** "SIZE\tTIME\tPATH" lines of fs-tree. @param {string[]} lines @returns {Lying[]} */
export const readTree = (lines) => lines.map((l) => { const [size, mtime, ...p] = l.split('\t'); return { size: Number(size), mtime: Number(mtime), path: p.join('\t') }; }).filter((f) => f.path && !/[\0-\x1f]/.test(f.path));

/**
 * Files nobody is writing any more: the same size and time as at the last look and quiet for a while. A folder with an
 * unfinished file in it waits as a whole. @param {Lying[]} now @param {Map<string, string>} before path to "size|time" @param {number} clock the machine's own clock, seconds
 */
export function settled(now, before, clock) {
	const busy = (/** @type {Lying} */ f) => UNFINISHED.test(f.path) || before.get(f.path) !== `${f.size}|${f.mtime}` || clock - f.mtime < QUIET;
	const wait = new Set(now.filter(busy).map((f) => f.path.split('/').slice(0, -1).join('/')).filter(Boolean));
	const ready = now.filter((f) => !busy(f) && ![...wait].some((d) => f.path.startsWith(d + '/')));
	return { ready, waiting: now.length - ready.length };
}

/** @param {{ db: import('node:sqlite').DatabaseSync, host: any, off: () => string|null, notify?: (ev: any[]) => void, log?: (m: string) => void }} o off: why the panel may change nothing now */
export function createInbox({ db, host, off, notify = () => {}, log = console.log }) {
	/** @type {Map<string, string>} */
	let before = new Map();
	/** What was found out about a file, until it changes. @type {Map<string, any>} */
	const known = new Map();
	/** @type {{ at: number|null, dir: string|null, files: Lying[], waiting: number, found: Found[], error: string|null, looking: boolean, moving: { done: number, all: number, title: string }|null, failed: { title: string, text: string }[] }} */
	const st = { at: null, dir: null, files: [], waiting: 0, found: [], error: null, looking: false, moving: null, failed: [] };
	/** Counts movings: a look begun before one ended describes files that are no longer there. */
	let moves = 0;
	/** @type {NodeJS.Timeout|undefined} */
	let timer;
	const able = () => host.config.configured && host.get().ok && host.get().status?.rootHelper && (host.get().status?.agent ?? 0) >= 13;
	const call = async (/** @type {string} */ cmd, ms = 60000) => { const r = await host.call(cmd, ms); if (r?.ok === false) throw new Error(explainAgent(r.message)); return r; };

	async function libraries() {
		const [r, t] = await Promise.all([call('fs-roots'), call('lib-types').catch(() => ({ libraries: [] }))]);
		return (r.roots ?? []).map((/** @type {any} */ x) => ({ ...x, type: x.kind === 'media' ? (t.libraries ?? []).find((/** @type {any} */ l) => l.paths?.some((/** @type {string} */ p) => p.replace(/\/+$/, '') === x.path))?.type ?? guessType(x.label) : null }));
	}
	/** @template T @param {string} k @param {() => Promise<T>} make @returns {Promise<T>} */
	async function once(k, make) {
		if (known.has(k)) return known.get(k);
		const v = await make();
		if (known.size > 3000) known.delete(/** @type {string} */ (known.keys().next().value));
		known.set(k, v);
		return v;
	}
	const inside = async (/** @type {string} */ path) => {
		const r = await host.call(`fs-probe ${pathArg(path)}`, 40000);
		if (r?.ok) return fromProbe(r.probe);
		if (r?.message === 'not a media file') return null;
		throw new Error(explainAgent(r?.message)); // nobody can read films now: that says nothing about this one
	};

	/** @param {any[]} roots @param {string} dir @param {Lying[]} files @returns {Promise<Found[]>} */
	async function recognise(roots, dir, files) {
		const rows = planFiles(files), out = /** @type {Found[]} */ ([]);
		/** @type {Map<string, any[]>} */
		const seen = new Map();
		const ls = async (/** @type {string} */ d) => {
			if (!seen.has(d)) {
				const r = await host.call(`fs-ls ${pathArg(d)}`, 60000);
				// A folder that is not there yet is empty; one that cannot be read must not pass for empty.
				if (r?.ok === false && r.message !== 'not found') throw new Error(explainAgent(r.message));
				seen.set(d, (r.entries ?? []).map((/** @type {string} */ l) => { const [t, size, , , , ...n] = l.split('\t'); return { dir: t === 'd', size: Number(size), name: n.join('\t') }; }));
			}
			return /** @type {any[]} */ (seen.get(d));
		};
		for (const v of rows.filter((r) => r.kind === 'video' && r.on)) {
			const p = parseName(v.nice), episode = p.type === 'episode', kind = episode ? 'series' : 'film', full = `${dir}/${v.path}`;
			const libs = roots.filter((r) => r.kind === 'media' && r.exists && r.type === (episode ? 'tv_shows' : 'movies'));
			const show = episode ? showName(p.show) : null, title = show ? show.name : p.type === 'movie' ? p.title : '';
			const year = show ? show.year ?? v.path.split('/').slice(0, -1).map((d) => showName(d).year).find(Boolean) ?? null : p.type === 'movie' ? p.year : null;
			const own = takeIds(v.path).ids, tag = idTag(own);
			/** @type {any} */
			let found = { films: [], sure: null }, wrong = null, id = tag;
			if (title && tag) {
				const [service, n] = /** @type {[any, string]} */ (Object.entries(own)[0]), c = await once(`id|${tag}|${title}|${year}`, () => numberIs(service, n, title, year, kind));
				if (c.film) found = { films: [{ ...c.film, tag }] };
				if (c.fits === false) wrong = `${c.film.title}${c.film.year ? ` (${c.film.year})` : ''}`;
			} else if (title) {
				found = await once(`q|${kind}|${title}|${year}`, async () => { const r = await lookUp(title, year, kind); if ('error' in r && r.error) known.delete(`q|${kind}|${title}|${year}`); return r; });
				id = found.sure ?? '';
			}
			const film = found.films.find((/** @type {any} */ f) => f.tag === id), about = { ids: film ? Object.fromEntries(Object.entries({ imdb: film.imdb, tmdb: film.tmdb, tvdb: film.tvdb }).filter(([, x]) => x)) : {}, year: film?.year ?? year };
			let root = libs[0];
			if (episode && libs.length > 1) for (const l of libs) if (showFolder(p.show, (await ls(l.path)).filter((e) => e.dir).map((e) => e.name), about)) { root = l; break; }
			const place = root ? await resolvePlace(root.path, v.nice, ls, id, '', about) : null;
			const facts = await once(`${full}|${v.size}|${files[v.i].mtime}`, () => inside(full)), subs = rows.filter((s) => s.kind === 'subs' && s.of === v.i);
			const verdict = judge({ nice: v.nice, size: v.size, type: root?.type, there: place?.there, files: place?.files, facts, polish: facts ? polish(facts, { name: v.path, files: subs.map((s) => s.path), original: film?.lang ?? '' }) : null, id, films: found.films, asked: found.error, wrong, known: place?.known });
			// By itself only into the one library it could go to, and only next to nothing alike.
			const sure = verdict.sure && !!root && !!id && (libs.length === 1 || !!place?.known) && !place?.near;
			/** @type {Place[]} */
			const go = !root || !place ? [] : [{ title: v.nice, library: root.label, root: root.path, sub: place.sub, name: `${place.base}.${ext(v.path)}`, from: full },
				...subs.map((s) => ({ title: `Napisy: ${v.nice}`, library: root.label, root: root.path, sub: place.sub, name: `${place.base}${s.tail}.${ext(s.path)}`, from: `${dir}/${s.path}` })),
				...rows.filter((s) => s.kind === 'pic' && s.of === v.i && s.role && s.on && !place.names.includes(PICTURES[s.role]) && ext(s.path) === ext(PICTURES[s.role])).map((s) => ({ title: `Obrazek: ${v.nice}`, library: root.label, root: root.path, sub: episode ? place.sub.split('/').slice(0, -1).join('/') : place.sub, name: PICTURES[/** @type {'poster'} */ (s.role)], from: `${dir}/${s.path}` }))];
			out.push({ path: v.path, nice: v.nice, title: film?.title ?? v.nice, library: root?.label ?? null, state: verdict.state, sure, id, notes: verdict.notes, files: go });
		}
		// Two files for one film: the person says which, unless they are named versions of it.
		const same = (/** @type {Found} */ f) => { const p = parseName(f.nice); return p.type === 'episode' ? `${foldTitle(p.show)}|${p.season}|${p.episode}` : `${f.id || `${foldTitle(p.title)}|${p.year}`}|${foldTitle(p.version ?? '')}`; };
		for (const f of out) if (out.some((x) => x !== f && same(x) === same(f))) {
			f.sure = false;
			if (f.state === 'ready') f.state = 'look';
			f.notes.push({ level: 'warn', text: 'Dwa pliki to ten sam film. Wybierz jeden.' });
		}
		return out;
	}

	async function look() {
		if (st.looking || st.moving || !able()) return st;
		st.looking = true;
		const then = moves;
		try {
			const roots = await libraries(), box = roots.find((/** @type {any} */ r) => r.kind === 'upload');
			st.dir = box?.exists ? box.path : null;
			if (!st.dir) { st.files = []; st.found = []; st.waiting = 0; st.error = null; return st; }
			const t = await call(`fs-tree ${pathArg(st.dir)}`), now = readTree(t.files ?? []);
			const { ready, waiting } = settled(now, before, t.now);
			before = new Map(now.map((f) => [f.path, `${f.size}|${f.mtime}`]));
			const found = ready.some((f) => kindOf(f.path) === 'video') ? await recognise(roots, st.dir, ready) : [];
			if (moves !== then) return st;
			Object.assign(st, { waiting, files: ready, found });
			st.at = Date.now();
			st.error = t.truncated ? 'W folderze jest ponad 5000 plików. Panel widzi pierwsze 5000.' : null;
			tell();
			const auto = getSetting(db, 'inbox_auto', false) === true && !off() ? st.found.filter((f) => f.sure) : [];
			if (auto.length) place(auto.flatMap((f) => f.files), 'automat', 'auto').catch((e) => log('[inbox] ' + e.message));
		} catch (e) {
			st.error = /** @type {Error} */ (e).message;
		} finally {
			st.looking = false;
		}
		return st;
	}

	/** One message for new things only. */
	function tell() {
		const told = /** @type {string[]} */ (getSetting(db, 'inbox_told', [])), fresh = st.found.filter((f) => !told.includes(f.path));
		const auto = getSetting(db, 'inbox_auto', false) === true;
		setSetting(db, 'inbox_told', st.found.map((f) => f.path).slice(0, 1000));
		const ask = fresh.filter((f) => !(auto && f.sure));
		if (!ask.length) return;
		const ready = ask.filter((f) => f.state === 'ready').length;
		notify([{ kind: 'inbox', repo: '', label: 'Do dodania', title: `📥 Do dodania: ${ask.length === 1 ? ask[0].nice : `${ask.length} nowych plików`}`, text: ready === ask.length ? 'Wszystko sprawdzone. Zatwierdź w panelu: Maszyna → Pliki.' : `Gotowe: ${ready}, wymaga uwagi: ${ask.length - ready}. Zobacz w panelu: Maszyna → Pliki.`, url: '', level: 'info' }]);
	}

	/**
	 * Put files in their places, one after another. @param {Place[]} list @param {string} who @param {'inbox'|'auto'} kind
	 */
	async function place(list, who, kind = 'inbox') {
		if (st.moving) throw new Error('Panel jeszcze układa poprzednie pliki. Poczekaj chwilę.');
		if (!able()) throw new Error('Maszyna nie odpowiada albo ma za starego agenta.');
		moves++;
		st.moving = { done: 0, all: list.length, title: list[0]?.title ?? '' };
		st.failed = [];
		const libs = new Set();
		try {
			for (const f of list) {
				st.moving.title = f.title;
				const t0 = Date.now(), dir = `${f.root}/${f.sub}`, path = `${dir}/${f.name}`;
				let text = null, size = st.files.find((x) => `${st.dir}/${x.path}` === f.from)?.size ?? 0;
				/** @type {import('./transfers.js').Checks} */
				const checks = {};
				try {
					let at = f.root;
					for (const part of f.sub.split('/').filter(Boolean)) {
						const r = await host.call(`fs-mkdir ${pathArg((at += '/' + part))}`);
						if (r?.ok === false && r.message !== 'already exists') throw new Error(explainAgent(r.message));
					}
					await call(`fs-place ${pathArg(f.from)} ${pathArg(dir)} ${pathArg('/' + f.name)}`, 4 * 3600e3);
					// The same bytes: moved within a disk, or copied and compared one by one.
					checks.content = 'all';
					if (kindOf(f.name) === 'video') {
						const r = await host.call(`fs-probe ${pathArg(path)}`, 40000).catch(() => null);
						checks.opens = r?.ok ? !!fromProbe(r.probe) : r?.message === 'not a media file' ? false : null;
						size = r?.size ?? size;
					}
					libs.add(f.root);
				} catch (e) {
					text = /** @type {Error} */ (e).message;
					st.failed.push({ title: f.title, text });
				}
				audit(db, who, 'Dodaj z „Do dodania”', `${f.from} → ${path}`, text ? 'błąd: ' + text : 'ok');
				noteTransfer(db, { user: who, kind, title: f.title, path, library: f.library, size, seconds: Math.round((Date.now() - t0) / 1000), state: text ? 'bad' : 'ok', message: text, checks });
				st.moving.done++;
			}
			for (const l of libs) await host.call(`lib-scan ${pathArg(l)}`, 30000).catch(() => null);
		} finally {
			const done = list.length - st.failed.length, gone = new Set(list.map((f) => f.from));
			st.moving = null;
			st.found = st.found.filter((f) => !gone.has(`${st.dir}/${f.path}`) || st.failed.length);
			st.files = st.files.filter((f) => !gone.has(`${st.dir}/${f.path}`));
			if (kind === 'auto' && list.length) notify([{ kind: 'inbox', repo: '', label: 'Do dodania', title: `📥 Dodane automatycznie: ${done}`, text: st.failed.length ? `Nie udało się: ${st.failed.length}. ${st.failed[0].text}` : list.slice(0, 5).map((f) => f.title).join(', '), url: '', level: st.failed.length ? 'bad' : 'ok' }]);
			setTimeout(() => look().catch(() => {}), 1000).unref?.();
		}
	}

	return {
		start() { timer = setInterval(() => look().catch(() => {}), EVERY); timer.unref?.(); setTimeout(() => look().catch(() => {}), 20e3).unref?.(); },
		stop: () => clearInterval(timer),
		look,
		place,
		/** The answer for the page. */
		get: () => ({ able: !!able(), auto: getSetting(db, 'inbox_auto', false) === true, ...st }),
		/** @param {boolean} on */
		setAuto: (on) => setSetting(db, 'inbox_auto', on),
		/** Is this a place the panel may put a file into? @param {any} f @param {any[]} roots @returns {Place|null} */
		check(f, roots) {
			const s = (/** @type {any} */ v, n = 1000) => (typeof v === 'string' && v.length <= n && !/[\0-\x1f]/.test(v) ? v : null);
			const from = s(f?.from), root = s(f?.root), sub = s(f?.sub), name = s(f?.name, 255), title = s(f?.title, 300);
			if (!from || !root || sub == null || !name || !title) return null;
			if (name.includes('/') || name.startsWith('.lisek-') || [from, root, sub].some((p) => p.split('/').some((x) => x === '..' || x === '.'))) return null;
			if (rootOf(roots, from)?.kind !== 'upload' || !roots.some((r) => r.path === root && ['media', 'extra', 'upload'].includes(r.kind))) return null;
			return { from, root, sub: sub.split('/').filter(Boolean).join('/'), name, title, library: s(f.library, 100) };
		}
	};
}
