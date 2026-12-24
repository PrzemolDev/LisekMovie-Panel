// Which library a file belongs to and what to call it, so that the LisekMovie server recognises it.
// Follows the server's own rules (lisek-library/src/naming, docs/NAZEWNICTWO.md): the number of a film in square
// brackets, poster.jpg and backdrop.jpg beside the film, and "Show S01E02" in "Season 01".
import { SUBS, ext, kindOf, stem } from './file-kinds.js';

const TAG = /[[{(]\s*(imdb|tmdb|themoviedb|tvdb\d?|thetvdb|anidb\d?|anilist|mal|myanimelist)(?:[\s._-]*id)?\s*[-=:_\s]\s*(tt\d{5,10}|\d{1,10})\s*[\]})]/gi;
const IMDB = /(^|[^\p{L}\p{N}])(tt\d{7,10})(?![\p{L}\p{N}])/giu;
/**
 * Numbers of metadata services written in a name, the way the server reads them, and the name without them.
 * @param {string} name @returns {{ ids: Record<string, string>, rest: string }}
 */
export function takeIds(name) {
	/** @type {Record<string, string>} */
	const ids = {};
	const put = (/** @type {string} */ k, /** @type {string} */ v) => { ids[k] ??= k === 'imdb' ? 'tt' + v.toLowerCase().replace(/^tt/, '').padStart(7, '0') : v.replace(/^0+/, ''); };
	const rest = name
		.replace(TAG, (_, k, v) => { const s = k.toLowerCase(); put(s === 'themoviedb' ? 'tmdb' : s === 'myanimelist' ? 'mal' : s.includes('tvdb') ? 'tvdb' : s.startsWith('anidb') ? 'anidb' : s, v); return ' '; })
		.replace(IMDB, (_, before, v) => { put('imdb', v); return before; })
		.replace(/\[\s*\]|\{\s*\}|\(\s*\)/g, ' ');
	return { ids, rest: Object.keys(ids).length ? rest.replace(/\s{2,}/g, ' ').trim() : name };
}
/** The number as it stands in a folder's name: "imdbid-tt0133093". @param {Record<string, string>} ids */
export const idTag = (ids) => (ids.imdb ? `imdbid-${ids.imdb}` : ids.tmdb ? `tmdbid-${ids.tmdb}` : ids.tvdb ? `tvdbid-${ids.tvdb}` : '');
/** A title for comparing: no letter case, accents, spaces or punctuation. @param {string} s */
export const foldTitle = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l').replace(/&/g, 'and').replace(/[^\p{L}\p{N}]/gu, '');

const JUNK = new Set('2160p 1080p 1080i 720p 480p 576p 4k 8k uhd hdr hdr10 hdr10plus dolbyvision dv sdr bluray blu-ray bdrip brrip bdremux remux webdl web-dl webrip web hdtv pdtv dsr dvdrip dvdscr dvd hdcam hdts cam telesync x264 x265 h264 h265 hevc avc xvid divx aac aac2 ac3 eac3 dd5 ddp5 dts dtshd atmos truehd flac proper repack extended unrated uncut remastered imax limited internal retail multi dubbed subbed 10bit'.split(' '));
const LANG = new Set(['lektor', 'lektorpl', 'napisy', 'napisypl', 'dubbing', 'dubbingpl', 'pl', 'plsub', 'pldub']);
const spaces = (/** @type {string} */ s) => s.replace(/[\s._]+/g, ' ').trim();
const tidy = (/** @type {string} */ s) => spaces(s).replace(/^[\s:-]+|[\s:([{-]+$/g, '').replace(/ - $/, '');

/** Words of a title: cut at the first quality tag, language tags left out. @param {string} raw */
function title(raw) {
	const words = [];
	for (const w of spaces(raw).split(' ')) {
		const k = w.toLowerCase().replace(/^[[(]|[\])]$/g, '');
		if (JUNK.has(k) || /^\d{3,4}x\d{3,4}$/.test(k)) break;
		if (!LANG.has(k)) words.push(w);
	}
	const t = tidy(words.join(' '));
	// "polnocny szlak" typed without capitals: a capital first letter reads better, the rest is the person's.
	return t ? t[0].toUpperCase() + t.slice(1) : '';
}

/** Characters Windows and Linux both accept in a name. @param {string} s */
export const safeName = (s) => s.replace(/[\\/:*?"<>|\0-\x1f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 180).trim();
const two = (/** @type {number|string} */ n) => String(Number(n)).padStart(2, '0');

/**
 * @param {string} name without the extension @param {number} [thisYear]
 * @returns {{ type: 'episode', show: string, season: number, episode: number, last?: number } | { type: 'movie', title: string, year: number|null }}
 */
export function parseName(name, thisYear = new Date().getFullYear()) {
	const n = spaces(takeIds(name).rest);
	const se = /\bs(\d{1,2})\s?e(\d{1,4})(?:[\s-]?e(\d{1,4}))?\b/i.exec(n) ?? /\b(\d{1,2})x(\d{1,3})\b/i.exec(n) ?? /\bseason\s?(\d{1,2})\b.*?\bepisode\s?(\d{1,4})\b/i.exec(n) ?? /\bsezon\s?(\d{1,2})\b.*?\bodcinek\s?(\d{1,4})\b/i.exec(n);
	if (se) return { type: 'episode', show: title(n.slice(0, se.index)), season: Number(se[1]), episode: Number(se[2]), ...(se[3] ? { last: Number(se[3]) } : {}) };
	const ok = (/** @type {string} */ y) => Number(y) >= 1888 && Number(y) <= thisYear + 2;
	const paren = /[([](\d{4})[)\]]/.exec(n);
	if (paren && ok(paren[1]) && paren.index > 0) return { type: 'movie', title: title(n.slice(0, paren.index)), year: Number(paren[1]) };
	const bare = [...n.replace(/[[({][^\])}]*[\])}]/g, (m) => ' '.repeat(m.length)).matchAll(/(?:^|\s)(\d{4})\b/g)].filter((m) => ok(m[1]) && m.index > 0).pop();
	if (bare) return { type: 'movie', title: title(n.slice(0, bare.index)), year: Number(bare[1]) };
	return { type: 'movie', title: title(n), year: null };
}

/** The nice name shown and edited in the window: "Title (2024)" or "Show S01E02". @param {ReturnType<typeof parseName>} p */
export const niceName = (p) => (p.type === 'episode' ? `${p.show || 'Serial'} S${two(p.season)}E${two(p.episode)}${p.last ? `-E${two(p.last)}` : ''}` : p.year ? `${p.title} (${p.year})` : p.title);

/**
 * Where a nice name lives inside its library. A film has a folder with its plain name, or the name of its series
 * ("Shrek" for all parts), in it a folder "Tytul_filmu (2001) [imdbid-tt0126029]" and in that one the film,
 * "Tytul filmu (2001) [imdbid-tt0126029].mkv", with its pictures. The number keeps the server from taking it for
 * another film.
 * @param {string} nice @param {string} [id] "imdbid-tt0133093" @param {string} [group] the outer folder
 * @returns {{ sub: string, base: string, group: string }} base: the file's name without the extension
 */
export function placeFor(nice, id = '', group = '') {
	const own = takeIds(nice), tag = idTag(own.ids) || id;
	const base = safeName(own.rest), m = /^(.+?)\s+S(\d{1,2})E\d{1,4}/i.exec(base);
	if (m) return { sub: `${safeName(m[1].replace(/[\s-]+$/, ''))}/Season ${two(m[2])}`, base, group: '' };
	if (!base) return { sub: '', base, group: '' };
	const y = /^(.+?)(\s*\(\d{4}\))?$/.exec(base), name = y?.[1] ?? base, end = `${y?.[2] ?? ''}${tag ? ` [${tag}]` : ''}`;
	const outer = safeName(group) || name;
	return { sub: `${outer}/${name.replace(/ /g, '_')}${end}`, base: base + (tag ? ` [${tag}]` : ''), group: outer };
}

const words = (/** @type {string} */ s) => s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').map(foldTitle);
/** Folders whose whole name begins a title: "Harry Potter" for "Harry Potter i Komnata Tajemnic", the longest first. @param {string} title @param {string[]} names */
export function groupsFor(title, names) {
	const t = words(title);
	return names.filter((n) => { const w = words(n); return w[0] && w.length <= t.length && w.every((x, i) => x === t[i]); }).sort((a, b) => words(b).length - words(a).length);
}

/**
 * The folder for a nice name among what is already there: existing folders are reused whatever their letter case
 * ("Sezon 1" for "Season 01"), and `there` says that this film or episode is already in the library.
 * @typedef {{ sub: string, base: string, group: string, there: boolean, names: string[], near: string|null }} Place
 *   names: what the folder already holds, near: another outer folder that may be the right one
 * @param {string} root @param {string} nice @param {(dir: string) => Promise<{ dir: boolean, name: string }[]>} ls
 * @param {string} [id] the film's number @param {string} [group] the outer folder the person typed
 * @returns {Promise<Place>}
 */
export async function resolvePlace(root, nice, ls, id = '', group = '') {
	return parseName(nice).type === 'movie' ? filmPlace(root, nice, ls, id, group) : showPlace(root, nice, ls);
}
const low = (/** @type {string} */ s) => s.normalize('NFC').toLowerCase();
const isVideo = (/** @type {{ dir: boolean, name: string }} */ e) => !e.dir && kindOf(e.name) === 'video';

/** @type {(root: string, nice: string, ls: (dir: string) => Promise<{ dir: boolean, name: string }[]>, id: string, group: string) => Promise<Place>} */
async function filmPlace(root, nice, ls, id, group) {
	const plan = placeFor(nice, id, group), mine = takeIds(plan.base).ids, want = parseName(nice);
	if (want.type !== 'movie' || !plan.base) return { ...plan, there: false, names: [], near: null };
	/** The same film with or without a number in brackets; two numbers of one service are two films. */
	const same = (/** @type {string} */ name) => {
		const { ids } = takeIds(name), both = Object.keys(mine).filter((k) => ids[k]), p = parseName(name);
		return both.length ? both.every((k) => ids[k] === mine[k]) : p.type === 'movie' && foldTitle(p.title) === foldTitle(want.title) && p.year === want.year;
	};
	const inside = async (/** @type {string} */ sub, /** @type {string} */ outer) => {
		const names = (await ls(`${root}/${sub}`)).filter((e) => !e.dir).map((e) => e.name);
		return { ...plan, sub, group: outer, names, there: names.some((name) => isVideo({ dir: false, name })), near: null };
	};
	const here = await ls(root), dirs = here.filter((e) => e.dir).map((e) => e.name);
	if (here.some((e) => isVideo(e) && same(stem(e.name)))) return { ...plan, there: true, names: [], near: null };
	// A folder "Title (Year)" straight in the library, without the outer one.
	const flat = dirs.find((n) => same(n) && (want.year || Object.keys(takeIds(n).ids).length));
	if (flat) return inside(flat, '');
	const typed = safeName(group), near = groupsFor(want.title, dirs);
	const sameName = (/** @type {string} */ a, /** @type {string} */ b) => low(a) === low(b);
	const candidates = typed ? dirs.filter((n) => sameName(n, typed)) : near;
	for (const g of candidates) {
		const inner = await ls(`${root}/${g}`), hit = inner.find((e) => e.dir && same(e.name));
		if (hit) return inside(`${g}/${hit.name}`, g);
		if (inner.some((e) => isVideo(e) && same(stem(e.name)))) return { ...plan, sub: g, group: g, there: true, names: inner.map((e) => e.name), near: null };
	}
	let outer = typed ? candidates[0] ?? typed : null;
	if (!outer) for (const g of near) {
		// "Furia" is not the series of "Furia tytanow": a one-word name counts when a number follows or it holds a series already.
		const rest = words(want.title).slice(words(g).length);
		if (!rest.length || words(g).length > 1 || /^(\d{1,2}|[ivx]+)$/.test(rest[0]) || (await ls(`${root}/${g}`)).filter((e) => e.dir).length > 1) { outer = g; break; }
	}
	const p = placeFor(nice, id, outer ?? '');
	return { ...p, there: false, names: [], near: near.find((g) => !sameName(g, p.group)) ?? null };
}

/** @type {(root: string, nice: string, ls: (dir: string) => Promise<{ dir: boolean, name: string }[]>) => Promise<Place>} */
async function showPlace(root, nice, ls) {
	const { sub, base } = placeFor(nice), want = parseName(base);
	const noYear = (/** @type {string} */ s) => s.replace(/\s*\(\d{4}\)$/, '');
	const season = (/** @type {string} */ s) => /^(?:season|sezon|s)\s*0*(\d+)$/i.exec(s)?.[1];
	let at = root, here = await ls(root);
	const out = [];
	for (const [i, part] of sub.split('/').entries()) {
		const dirs = here.filter((e) => e.dir);
		const hit = dirs.find((e) => low(e.name) === low(part)) ?? (i === 0 ? dirs.find((e) => low(noYear(takeIds(e.name).rest)) === low(noYear(part))) : dirs.find((e) => season(e.name) && season(e.name) === season(part)));
		if (!hit) return { sub: [...out, ...sub.split('/').slice(i)].join('/'), base, group: '', there: false, names: [], near: null };
		out.push(hit.name);
		at += '/' + hit.name;
		here = await ls(at);
	}
	const there = here.some((e) => {
		if (!isVideo(e) || want.type !== 'episode') return false;
		const p = parseName(stem(e.name));
		return p.type === 'episode' && p.season === want.season && p.episode === want.episode;
	});
	return { sub: out.join('/'), base, group: '', there, names: here.filter((e) => !e.dir).map((e) => e.name), near: null };
}

/** The names the server looks for beside a film. */
export const PICTURES = /** @type {const} */ ({ poster: 'poster.jpg', backdrop: 'backdrop.jpg', logo: 'logo.png' });
/** @typedef {keyof typeof PICTURES} Role */
/** What a picture beside a film is, by its name, or null. @param {string} name @returns {Role|null} */
export function pictureRole(name) {
	if (kindOf(name) !== 'image') return null;
	const n = stem(name).toLowerCase();
	if (/(^|[^a-z])(clear)?logo$/.test(n)) return 'logo';
	if (/(backdrop|fan-?art|background|banner|baner|landscape|t[łl]o)\d*$/.test(n)) return 'backdrop';
	return /(poster|plakat|cover|ok[łl]adka|folder)\d*$/.test(n) ? 'poster' : null;
}

/** What the server could get wrong about a file lying in a library, or null. @param {string} name @param {string} type library type @param {string} [folder] */
export function nameHint(name, type, folder = '') {
	if (kindOf(name) !== 'video') return null;
	const p = parseName(stem(name));
	if (type === 'movies' && p.type === 'movie' && !p.year && !/[([]\d{4}[)\]]/.test(folder)) return 'Brak roku w nazwie: serwer może pomylić film.';
	if (type === 'tv_shows' && p.type !== 'episode') return 'Brak numeru odcinka (np. S01E02): serwer może go nie rozpoznać.';
	return null;
}

/** Library type when the machine cannot tell (older helper): from its name. @param {string} label */
export const guessType = (label) => (/serial|series|\btv\b|show|anime/i.test(label) ? 'tv_shows' : /muzy|music|audio/i.test(label) ? 'music' : /koncert|concert/i.test(label) ? 'concerts' : /ebook|książ|book|komiks|comic/i.test(label) ? 'books' : 'movies');

/** @typedef {{ i: number, path: string, size: number, kind: 'video'|'subs'|'pic'|'other', nice: string, tail: string, of: number|null, on: boolean, role?: Role|null }} Row */

/**
 * A plan for a batch of chosen files: films and episodes get a proposed name, subtitles, the poster and the
 * backdrop follow their film, the rest (.nfo, samples) is left out. A picture whose name says nothing stays "pic"
 * without a role: its shape tells (portrait or landscape).
 * @param {{ path: string, size: number }[]} files path: with folders when a whole folder was chosen
 * @returns {Row[]}
 */
export function planFiles(files) {
	const at = (/** @type {string} */ p) => ({ dir: p.split('/').slice(0, -1).join('/'), name: p.split('/').pop() ?? p });
	/** @type {Row[]} */
	const rows = files.map((f, i) => {
		const { dir, name } = at(f.path), k = kindOf(name);
		if (k !== 'video') return { i, ...f, kind: SUBS.has(ext(name)) ? 'subs' : 'other', nice: '', tail: '', of: null, on: false };
		let p = parseName(stem(name));
		// "film.mkv" in "Title (2020)", or "S01E02.mkv" in "Show/Season 01": the folder knows better.
		const up = dir.split('/').filter((d) => d && !/^(season|sezon|s)\s?\d+$/i.test(d)).pop() ?? '';
		if (p.type === 'episode' && !p.show && up) p = { ...p, show: title(up) };
		if (p.type === 'movie' && !p.year && up) {
			const q = parseName(up);
			if (q.type === 'movie' && q.year && q.title) p = q;
		}
		return { i, ...f, kind: 'video', nice: niceName(p), tail: '', of: null, on: !/\bsample\b/i.test(name) };
	});
	for (const r of rows) {
		const { dir, name } = at(r.path), s = stem(name).toLowerCase(), pic = kindOf(name) === 'image';
		if (r.kind !== 'subs' && !pic) continue;
		const near = rows.filter((v) => v.kind === 'video' && v.on && (at(v.path).dir === dir || dir.startsWith(at(v.path).dir)));
		const best = near.filter((v) => s.startsWith(stem(at(v.path).name).toLowerCase())).sort((a, b) => b.path.length - a.path.length)[0] ?? (near.length === 1 ? near[0] : null);
		if (!best) continue;
		if (pic) {
			// A series keeps its pictures elsewhere, and frames cut from the film are no poster.
			if (parseName(best.nice).type !== 'movie' || /\b(sample|screens?|screenshots?|proof|klatki)\b/i.test(r.path)) continue;
			r.role = pictureRole(name);
			if (r.role && rows.some((x) => x !== r && x.kind === 'pic' && x.of === best.i && x.role === r.role)) continue;
			r.kind = 'pic';
			r.of = best.i;
			r.on = !!r.role;
			continue;
		}
		const vs = stem(at(best.path).name).toLowerCase();
		r.of = best.i;
		r.on = true;
		// Keep a language mark such as ".pl" or ".pol.forced".
		r.tail = (s.startsWith(vs) ? s.slice(vs.length) : '').match(/^(\.[a-z]{2,8}){1,2}$/)?.[0] ?? '';
	}
	// Two files that would get one name (CD1/CD2, two versions): the later ones keep their own names.
	const seen = new Set();
	for (const r of rows) if (r.kind === 'video') {
		if (seen.has(r.nice.toLowerCase())) r.nice = title(stem(at(r.path).name)) + ` ${r.i + 1}`;
		seen.add(r.nice.toLowerCase());
	}
	return rows;
}

// ---- the check of a film library ----
/** Folders the server leaves out (lisek-library/src/scanner.rs), and folders that only go with a film. */
const EXTRAS = new Set(['extras', 'behind the scenes', 'deleted scenes', 'featurettes', 'interviews', 'scenes', 'shorts', 'trailers', 'samples', 'sample', 'featurette', 'trailer', 'deleted', 'bonus', 'subs', 'subtitles', 'napisy', 'screens', 'lost+found']);
const EXTRA_FILE = /[-._](?:trailer|sample|behindthescenes|deleted|deletedscene|featurette|interview|scene|short|extra|other)\d*$|^(?:sample|trailer)\d*$|^sample[-._]/i;
/** @typedef {{ dir: boolean, name: string, size: number }} Entry */
/** bad: the film will not play or show, warn: worth correcting, info: good to know. @typedef {{ level: 'bad'|'warn'|'info', kind: string, text: string }} Flaw */
/** @typedef {{ path: string, name: string, should: string, title: string, year: number|null, ids: Record<string, string>, flaws: Flaw[] }} Checked */

const isFilm = (/** @type {Entry} */ e) => !e.dir && kindOf(e.name) === 'video' && !EXTRA_FILE.test(stem(e.name));
/** The groups the page can filter by. */
export const FLAWS = /** @type {Record<string, string>} */ ({ film: 'Plik z filmem', loose: 'Film bez folderu', year: 'Rok', group: 'Układ folderów', id: 'Numer filmu', name: 'Nazwa pliku', poster: 'Plakat', backdrop: 'Baner', logo: 'Logo', more: 'Kilka filmów', twice: 'Powtórzony film', read: 'Odczyt' });

/** What is wrong or missing in one film's folder. @param {string} path @param {Entry[]} entries @param {{ canRead?: boolean, outer?: boolean }} [o] outer: it lies in a folder with its plain name @returns {Checked} */
export function checkFilm(path, entries, { canRead = true, outer = true } = {}) {
	const name = path.split('/').pop() ?? path, { ids, rest } = takeIds(name), own = parseName(name);
	const films = entries.filter(isFilm), files = entries.filter((e) => !e.dir);
	const inFile = films[0] ? parseName(stem(films[0].name)) : null;
	const p = own.type === 'movie' ? own : { type: /** @type {const} */ ('movie'), title: title(rest), year: null };
	const year = p.year ?? (inFile?.type === 'movie' ? inFile.year : null);
	/** @type {Flaw[]} */
	const flaws = [];
	const say = (/** @type {Flaw['level']} */ level, /** @type {string} */ kind, /** @type {string} */ text) => flaws.push({ level, kind, text });

	if (!canRead) say('bad', 'read', 'Serwer nie może czytać tego folderu. Napraw uprawnienia w menu folderu.');
	const half = files.find((e) => /\.(part|crdownload|!qb|!ut|partial|filepart)$/i.test(e.name));
	if (half) say('bad', 'film', `Plik „${half.name}” nie jest skończony: pobieranie albo wgrywanie przerwano.`);
	else if (!films.length) {
		if (entries.some((e) => e.dir && /^(video_ts|bdmv)$/i.test(e.name))) say('bad', 'film', 'To kopia płyty DVD albo Blu-ray, a serwer potrzebuje jednego pliku, np. MKV.');
		else if (files.some((e) => /\.(rar|zip|7z|r\d\d|iso)$/i.test(e.name))) say('bad', 'film', 'Jest tylko archiwum (np. RAR albo ISO). Trzeba je rozpakować.');
		else say('bad', 'film', 'Nie ma pliku z filmem.');
	}
	for (const e of films) if (!e.size) say('bad', 'film', `Plik „${e.name}” jest pusty.`);

	if (!outer) say('warn', 'group', `Brakuje folderu z samą nazwą. Powinno być: „${p.title}”, a w nim „${name}”.`);
	if (!p.year) say('warn', 'year', year ? `W nazwie folderu nie ma roku. W nazwie pliku jest ${year}.` : 'W nazwie folderu nie ma roku, np. (1999).');
	else if (!/[([]\d{4}[)\]]/.test(rest)) say('warn', 'year', `Rok w nazwie folderu zapisz w nawiasie: (${p.year}).`);
	const odd = [...rest.matchAll(/[[{]([^\]}]*)[\]}]/g)].map((m) => m[1].trim()).find((t) => t && !/^\d{4}$/.test(t));
	if (!Object.keys(ids).length) say('warn', 'id', odd ? `W nawiasie jest „${odd}”, a serwer szuka tam numeru filmu, np. [imdbid-tt0133093].` : 'Brakuje numeru filmu w nawiasie kwadratowym, np. [imdbid-tt0133093].');

	const typo = Object.keys(ids).length ? /[[{]\s*([a-z]+)[\s=:-]*(tt\d{5,})\s*[\]}]/i.exec(name) : null;
	if (typo && typo[1].toLowerCase() !== 'imdbid') say('info', 'id', `W nawiasie jest „${typo[1]}”, a powinno być „imdbid”. Serwer i tak znajdzie numer.`);

	for (const e of films) {
		const f = parseName(stem(e.name));
		if (f.type === 'episode') say('warn', 'name', `Plik „${e.name}” wygląda na odcinek serialu, nie na film.`);
		else if (f.year && p.year && f.year !== p.year) say('warn', 'name', `Folder ma rok ${p.year}, a plik ${f.year}. Któryś jest zły.`);
		else if (foldTitle(f.title) !== foldTitle(p.title)) say('warn', 'name', `Plik „${e.name}” nazywa się inaczej niż folder.`);
	}
	if (Object.keys(ids).length && films.length && films.every((e) => !Object.keys(takeIds(e.name).ids).length)) say('info', 'name', 'Numer filmu jest w nazwie folderu, ale nie w nazwie pliku. Serwerowi to wystarcza.');
	for (const e of films) {
		const f = takeIds(e.name).ids, k = Object.keys(ids).find((x) => f[x] && f[x] !== ids[x]);
		if (k) say('warn', 'id', `Folder ma numer ${ids[k]}, a plik ${f[k]}. Któryś jest zły.`);
	}
	if (films.length > 1) say('info', 'more', `W folderze jest kilka filmów (${films.length}). Serwer pokaże każdy osobno.`);

	for (const [role, what] of /** @type {[Role, string][]} */ ([['poster', 'Brakuje plakatu: pliku „poster.jpg”.'], ['backdrop', 'Brakuje banera (tła): pliku „backdrop.jpg”.']])) {
		if (files.some((e) => e.name === PICTURES[role])) continue;
		const other = files.find((e) => pictureRole(e.name) === role);
		say('warn', role, other ? `Obrazek nazywa się „${other.name}”, a serwer szuka „${PICTURES[role]}”.` : what);
	}
	if (!files.some((e) => e.name === PICTURES.logo)) say('info', 'logo', 'Nie ma logo tytułu („logo.png”). To tylko dodatek.');
	const should = placeFor(year ? `${p.title} (${year})` : p.title, idTag(ids)).sub.split('/').pop() ?? name;
	return { path, name, should, title: p.title, year, ids, flaws };
}

/**
 * Look at every film of a library. The outer folders ("Shrek" with a folder for each part) are looked into, not
 * reported.
 * @param {string} root @param {(dir: string) => Promise<{ entries: Entry[], error?: string, canRead?: boolean, cut?: boolean }>} ls
 * @param {(done: number, all: number) => void} [seen] @param {() => boolean} [stop]
 * @returns {Promise<{ films: Checked[], error?: string, cut: boolean }>}
 */
export async function checkLibrary(root, ls, seen = () => {}, stop = () => false) {
	const top = await ls(root);
	if (top.error) return { films: [], error: top.error, cut: false };
	/** @type {Checked[]} */
	const films = [];
	const inner = (/** @type {Entry[]} */ es) => es.filter((e) => e.dir && !/^[.$@#]/.test(e.name) && !EXTRAS.has(e.name.toLowerCase()) && !/^(video_ts|bdmv|certificate)$/i.test(e.name));
	for (const e of top.entries.filter(isFilm)) {
		const nice = niceName(parseName(stem(e.name))), c = checkFilm(`${root}/${stem(e.name)}`, []);
		films.push({ ...c, path: root, name: e.name, should: placeFor(nice, idTag(c.ids)).sub, title: c.title, flaws: [{ level: 'warn', kind: 'loose', text: 'Film leży luzem. Powinien mieć własny folder, a w nim plakat i baner.' }] });
	}
	/** @param {string} path @param {boolean} sure report it also when it has no film @param {number} deep @returns {Promise<number>} films found inside */
	async function visit(path, sure, deep) {
		const r = await ls(path);
		if (r.error) {
			films.push({ ...checkFilm(path, []), flaws: [{ level: 'bad', kind: 'read', text: r.error }] });
			return 1;
		}
		const has = r.entries.some(isFilm), dirs = deep < 3 ? inner(r.entries) : [];
		let found = 0;
		for (const d of dirs) found += await visit(`${path}/${d.name}`, !has, deep + 1);
		if (!has && (found || !sure)) return found;
		films.push(checkFilm(path, r.entries, { canRead: r.canRead, outer: deep > 1 || !/[([]/.test(path.split('/').pop() ?? '') }));
		return found + 1;
	}
	const dirs = inner(top.entries);
	let next = 0, done = 0;
	seen(0, dirs.length);
	// A few at a time: every folder is one question to the machine.
	await Promise.all(Array.from({ length: 4 }, async () => {
		while (next < dirs.length && !stop()) {
			await visit(`${root}/${dirs[next++].name}`, true, 1);
			seen(++done, dirs.length);
		}
	}));
	for (const f of films) {
		const twin = films.find((o) => o !== f && Object.keys(f.ids).some((k) => o.ids[k] === f.ids[k]));
		if (twin) f.flaws.push({ level: 'warn', kind: 'twice', text: `Ten sam numer filmu ma też „${twin.name}”.` });
	}
	films.sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true }));
	return { films, cut: !!top.cut };
}
