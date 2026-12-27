// Which library a file belongs to and what to call it, so that the LisekMovie server recognises it.
// Follows the server's own rules (lisek-library/src/naming, docs/NAZEWNICTWO.md): the number of a film in square
// brackets, poster.jpg and backdrop.jpg beside the film, and "Show S01E02" in "Show (2020) [tmdbid-1]/Season 01".
import { SUBS, ext, kindOf, stem } from './file-kinds.js';

const TAG = /[[{(]\s*(imdb|tmdb|themoviedb|tvdb\d?|thetvdb|anidb\d?|anilist|mal|myanimelist)(?:[\s._-]*id)?\s*[-=:_\s]\s*(tt\d{5,10}|\d{1,10})\s*[\]})]/gi;
const IMDB = /(^|[^\p{L}\p{N}])(tt\d{7,10})(?![\p{L}\p{N}])/giu;
/**
 * Numbers of metadata services written in a name, the way the server reads them, and the name without them.
 * Only zeros are the example from the panel's own hints, not a number.
 * @param {string} name @returns {{ ids: Record<string, string>, rest: string }}
 */
export function takeIds(name) {
	/** @type {Record<string, string>} */
	const ids = {};
	let found = false;
	const put = (/** @type {string} */ k, /** @type {string} */ v) => { found = true; if (/[1-9]/.test(v)) ids[k] ??= k === 'imdb' ? 'tt' + v.toLowerCase().replace(/^tt/, '').padStart(7, '0') : v.replace(/^0+/, ''); };
	const rest = name
		.replace(TAG, (_, k, v) => { const s = k.toLowerCase(); put(s === 'themoviedb' ? 'tmdb' : s === 'myanimelist' ? 'mal' : s.includes('tvdb') ? 'tvdb' : s.startsWith('anidb') ? 'anidb' : s, v); return ' '; })
		.replace(IMDB, (_, before, v) => { put('imdb', v); return before; })
		.replace(/\[\s*\]|\{\s*\}|\(\s*\)/g, ' ');
	return { ids, rest: found ? rest.replace(/\s{2,}/g, ' ').trim() : name };
}
/** The number as it stands in a folder's name: "imdbid-tt0133093". @param {Record<string, string>} ids */
export const idTag = (ids) => (ids.imdb ? `imdbid-${ids.imdb}` : ids.tmdb ? `tmdbid-${ids.tmdb}` : ids.tvdb ? `tvdbid-${ids.tvdb}` : '');
/** A title for comparing: no letter case, accents, spaces or punctuation. @param {string} s */
export const foldTitle = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ł/g, 'l').replace(/&/g, 'and').replace(/[^\p{L}\p{N}]/gu, '');

/** "Show (2020)" is "Show" and 2020. A year without brackets stays: it may be the title ("Space 1999"). @param {string} s @returns {{ name: string, year: number|null }} */
export function showName(s) {
	const m = /^(.*?)[\s_]*\((\d{4})\)\s*(?:[[{].*)?$/.exec(takeIds(s).rest);
	return { name: (m?.[1] ? m[1] : takeIds(s).rest).replace(/_/g, ' ').trim(), year: m?.[1] ? Number(m[2]) : null };
}
/** The season a folder stands for (0 for specials), or null; the server knows more languages. @param {string} name @returns {number|null} */
export function seasonOf(name) {
	const n = takeIds(name).rest.replace(/[\s._-]+/g, ' ').trim().toLowerCase();
	if (/^(specials?|odcinki specjalne|ovas?)$/.test(n)) return 0;
	const m = /^(?:seasons?|series|serie|sezon|saison|staffel|temporada|stagione|s) ?(\d{1,4})(?: .*)?$/.exec(n) ?? /^(\d{1,3}) ?(?:st|nd|rd|th)? ?(?:season|sezon|staffel)(?: .*)?$/.exec(n) ?? /^(\d{1,3})$/.exec(n);
	return m ? Number(m[1]) : null;
}
/** An episode's number in a name without a season ("05 - Pilot", "Odcinek 5"): enough inside a season's folder. @param {string} name without the extension @returns {number|null} */
export function bareEpisode(name) {
	const n = takeIds(name).rest;
	const m = /(?:^|[^\p{L}\p{N}])(?:e|ep|episode|odcinek|odc)[\s._#-]*(\d{1,4})(?![\p{L}\p{N}])/iu.exec(n) ?? /^(\d{1,3})(?=$|[\s._-]+[^\d\s._-])/.exec(n) ?? /[\s_][-–][\s_]+(\d{1,3})(?=$|[\s_[(])/.exec(n);
	return m ? Number(m[1]) : null;
}

const JUNK = new Set('2160p 1080p 1080i 720p 480p 576p 4k 8k uhd hdr hdr10 hdr10plus dolbyvision dv sdr bluray blu-ray bdrip brrip bdremux remux webdl web-dl webrip web hdtv pdtv dsr dvdrip dvdscr dvd hdcam hdts cam telesync x264 x265 h264 h265 hevc avc xvid divx aac aac2 ac3 eac3 dd5 ddp5 dts dtshd atmos truehd flac proper repack extended unrated uncut remastered imax limited internal retail multi dubbed subbed 10bit'.split(' '));
const LANG = new Set(['lektor', 'lektorpl', 'napisy', 'napisypl', 'dubbing', 'dubbingpl', 'pl', 'plsub', 'pldub']);
const spaces = (/** @type {string} */ s) => s.replace(/[\s._]+/g, ' ').trim();
const tidy = (/** @type {string} */ s) => spaces(s).replace(/^[\s:-]+|[\s:([{-]+$/g, '').replace(/ - $/, '');

/** Words of a title: cut at the first quality tag, language tags left out. @param {string} raw */
function title(raw) {
	const words = [];
	for (const w of spaces(raw).split(' ')) {
		const k = w.toLowerCase().replace(/^[[(]|[\])]$/g, '');
		// A title may begin with such a word ("Uncut Gems", "Extended Family"): only later ones end it.
		if (words.length && (JUNK.has(k) || /^\d{3,4}x\d{3,4}$/.test(k))) break;
		if (!LANG.has(k)) words.push(w);
	}
	const t = tidy(words.join(' '));
	// "polnocny szlak" typed without capitals: a capital first letter reads better, the rest is the person's.
	return t ? t[0].toUpperCase() + t.slice(1) : '';
}

/** Characters Windows and Linux both accept in a name. @param {string} s */
export const safeName = (s) => s.replace(/[\\/:*?"<>|\0-\x1f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 180).trim();
const two = (/** @type {number|string} */ n) => String(Number(n)).padStart(2, '0');

/** Which cut of a film, or which disc of it, a file is ("Final Cut", "CD 1"), the way the server reads it; '' for the plain film. @param {string} name */
export function cutOf(name) {
	const tag = /[[{]edition[-_ ]([^}\]]{1,60})[}\]]/i.exec(name)?.[1];
	const named = [...name.matchAll(/(?<!\p{L})((?:director'?s|theatrical|final|extended|ultimate|collector'?s|special|anniversary|unrated|international)[ ._-]?(?:cut|edition|version)|extended|unrated|uncut|theatrical|remastered|imax|wersja[ ._-]re[żz]yserska)(?!\p{L})/giu)].pop()?.[1];
	const disc = /(?<![\p{L}\p{N}])(cd|dvd|disc|disk|p(?:ar)?t)[ ._-]?(\d{1,2})(?![\p{L}\p{N}])/iu.exec(name);
	const cut = (tag ?? named ?? '').split(/[ ._-]+/).filter(Boolean).map((w) => (/^imax$/i.test(w) ? 'IMAX' : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(' ');
	return [cut, disc ? `CD${Number(disc[2])}` : ''].filter(Boolean).join(' ');
}
/** The end of a tidy film name after its year: " - 4K", " - Final Cut". @param {string} name */
const suffixOf = (name) => /[)\]]\s+-\s+([^()[\]]{1,60})$/.exec(takeIds(name).rest.trim())?.[1]?.trim() ?? '';
/** What tells this file from the other files of the same film: the end of its name, or the cut written in it. @param {string} name without the extension */
export const versionOf = (name) => suffixOf(name) || cutOf(afterYear(name));
/** Words of the title are no cut ("Extended Family (2020)"): only what stands behind the year counts. @param {string} name */
const afterYear = (name) => { const m = [...name.matchAll(/(?<!\d)(?:18|19|20)\d\d(?!\d)/g)].filter((x) => x.index > 0).pop(); return m ? name.slice(m.index + 4) : ''; };

/**
 * `aired`: a daily programme named by its date; the server takes the year for the season, the month and day for the episode.
 * @param {string} name without the extension @param {number} [thisYear]
 * @returns {{ type: 'episode', show: string, season: number, episode: number, last?: number, aired?: string } | { type: 'movie', title: string, year: number|null, version?: string }}
 */
export function parseName(name, thisYear = new Date().getFullYear()) {
	const p = parse(name, thisYear);
	if (p.type !== 'movie' || !p.year) return p;
	const version = versionOf(name);
	return version ? { ...p, version } : p;
}
/** @param {string} name @param {number} thisYear @returns {ReturnType<typeof parseName>} */
function parse(name, thisYear) {
	const n = spaces(takeIds(name).rest);
	const se = /\bs(\d{1,2})[\s-]?e(\d{1,4})[a-d]?(?:v\d)?(?:(?:[\s-]?|\s-\s)e(\d{1,4})|-(\d{1,3}))?\b/i.exec(n) ?? /\b(\d{1,2})x(\d{1,3})\b/i.exec(n) ?? /\bseason\s?(\d{1,2})\b.*?\bepisode\s?(\d{1,4})\b/i.exec(n) ?? /\bsezon\s?(\d{1,2})\b.*?\bodc(?:inek)?\s?(\d{1,4})\b/i.exec(n) ?? /\bs(\d{1,2})\s?odc(?:inek)?\s?(\d{1,4})\b/i.exec(n);
	if (se) return { type: 'episode', show: title(n.slice(0, se.index)), season: Number(se[1]), episode: Number(se[2]), ...(Number(se[3] ?? se[4]) > Number(se[2]) ? { last: Number(se[3] ?? se[4]) } : {}) };
	const ok = (/** @type {string} */ y) => Number(y) >= 1888 && Number(y) <= thisYear + 2;
	const day = /^(.*?\p{L}.*?)[\s([-]+(?:(\d{4})[\s-](\d\d)[\s-](\d\d)|(\d\d)[\s-](\d\d)[\s-](\d{4}))(?!\d)/u.exec(n);
	if (day) {
		const [y, m, d] = day[2] ? [day[2], day[3], day[4]] : [day[7], day[6], day[5]];
		if (ok(y) && Number(y) > 1940 && Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) return { type: 'episode', show: title(day[1]), season: Number(y), episode: Number(m) * 100 + Number(d), aired: `${y}-${m}-${d}` };
	}
	const anime = animeOf(n);
	if (anime) return anime;
	const paren = /[([](\d{4})[)\]]/.exec(n);
	if (paren && ok(paren[1]) && paren.index > 0) return { type: 'movie', title: title(n.slice(0, paren.index)), year: Number(paren[1]) };
	const bare = [...n.replace(/[[({][^\])}]*[\])}]/g, (m) => ' '.repeat(m.length)).matchAll(/(?:^|\s)(\d{4})\b/g)].filter((m) => ok(m[1]) && m.index > 0).pop();
	if (bare) return { type: 'movie', title: title(n.slice(0, bare.index)), year: Number(bare[1]) };
	return { type: 'movie', title: title(n), year: null };
}

/**
 * "[Group] Naruto - 120 [1080p]", "Naruto S2 - 05": numbers without a season. Only with a group in front, a season,
 * a leading zero or three digits: "Apollo - 13" is a film.
 * @param {string} n @returns {ReturnType<typeof parseName>|null}
 */
function animeOf(n) {
	const m = /^(\[[^\]]+\]\s*)?([^[(]*?\p{L}[^[(]*?)(?:\s+s(\d{1,2}))?\s+[-–]\s+(\d{1,3})(?:v\d)?(?=$|\s*[[(])/iu.exec(n);
	return m && !/\(\d{4}\)/.test(n) && (m[1] || m[3] || m[4].length === 3 || m[4][0] === '0') ? { type: 'episode', show: title(m[2]), season: Number(m[3] ?? 1), episode: Number(m[4]) } : null;
}

/** The nice name shown and edited in the window: "Title (2024)" or "Show S01E02". @param {ReturnType<typeof parseName>} p */
export const niceName = (p) => (p.type === 'episode' ? p.aired ? `${p.show || 'Serial'} ${p.aired}` : `${p.show || 'Serial'} S${two(p.season)}E${two(p.episode)}${p.last ? `-E${two(p.last)}` : ''}` : p.year ? `${p.title} (${p.year})${p.version ? ` - ${p.version}` : ''}` : p.title);

/** "Tytul_filmu (2001) [imdbid-tt0126029]". @param {string} name @param {number|null} year @param {string} tag */
export const folderName = (name, year, tag) => `${safeName(name).replace(/ /g, '_')}${year ? ` (${year})` : ''}${tag ? ` [${tag}]` : ''}`;

/**
 * Where a nice name lives inside its library. A film has a folder with its plain name, or the name of its series
 * ("Shrek" for all parts), in it a folder "Tytul_filmu (2001) [imdbid-tt0126029]" and in that one the film,
 * "Tytul filmu (2001) [imdbid-tt0126029].mkv", with its pictures. The number keeps the server from taking it for
 * another film. A series has one folder, "Tytul_serialu (2011) [tmdbid-1399]", with its pictures and "Season 01".
 * @param {string} nice @param {string} [id] "imdbid-tt0133093" @param {string} [group] the outer folder; of an episode: the series' folder
 * @param {number|null} [year] when the series began
 * @returns {{ sub: string, base: string, group: string }} base: the file's name without the extension
 */
export function placeFor(nice, id = '', group = '', year = null) {
	const own = takeIds(nice), tag = idTag(own.ids) || id;
	const base = safeName(own.rest), m = /^(.+?)\s+(?:S(\d{1,2})E\d{1,4}|(\d{4})-\d\d-\d\d)/i.exec(base);
	if (m) {
		const show = showName(m[1].replace(/[\s-]+$/, '')), at = safeName(group) || folderName(show.name, show.year ?? year, tag);
		return { sub: `${at}/Season ${two(m[2] ?? m[3])}`, base, group: at };
	}
	if (!base) return { sub: '', base, group: '' };
	// "Title (2001) - 4K": all versions of a film share its folder.
	const y = /^(.+?)\s*\((\d{4})\)(?:\s+-\s+(.+))?$/.exec(base), name = y?.[1] ?? base;
	const outer = safeName(group) || name;
	return { sub: `${outer}/${folderName(name, y ? Number(y[2]) : null, tag)}`, base: (y ? `${name} (${y[2]})` : base) + (tag ? ` [${tag}]` : '') + (y?.[3] ? ` - ${y[3]}` : ''), group: outer };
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
 * @typedef {{ sub: string, base: string, group: string, there: boolean, names: string[], near: string|null, known?: boolean, files?: { name: string, path: string, size: number, version: string }[] }} Place
 *   files: the same film or episode in the library, in any version
 *   names: what the folder with the pictures already holds, near: another outer folder that may be the right one,
 *   known: the series has a folder already
 * @typedef {{ ids?: Record<string, string>, year?: number|null }} About what is known of a series: its numbers in every service
 * @param {string} root @param {string} nice @param {(dir: string) => Promise<{ dir: boolean, name: string, size?: number }[]>} ls
 * @param {string} [id] the film's number @param {string} [group] the outer folder the person typed @param {About} [about]
 * @returns {Promise<Place>}
 */
export async function resolvePlace(root, nice, ls, id = '', group = '', about = {}) {
	return parseName(nice).type === 'movie' ? filmPlace(root, nice, ls, id, group) : showPlace(root, nice, ls, id, group, about);
}
const low = (/** @type {string} */ s) => s.normalize('NFC').toLowerCase();
const isVideo = (/** @type {{ dir: boolean, name: string }} */ e) => !e.dir && kindOf(e.name) === 'video';

/** @type {(root: string, nice: string, ls: (dir: string) => Promise<{ dir: boolean, name: string, size?: number }[]>, id: string, group: string) => Promise<Place>} */
async function filmPlace(root, nice, ls, id, group) {
	const plan = placeFor(nice, id, group), mine = takeIds(plan.base).ids, want = parseName(nice);
	if (want.type !== 'movie' || !plan.base) return { ...plan, there: false, names: [], near: null };
	/** The same film with or without a number in brackets; two numbers of one service are two films. */
	const same = (/** @type {string} */ name) => {
		const { ids } = takeIds(name), both = Object.keys(mine).filter((k) => ids[k]), p = parseName(name);
		return both.length ? both.every((k) => ids[k] === mine[k]) : p.type === 'movie' && foldTitle(p.title) === foldTitle(want.title) && p.year === want.year;
	};
	const inside = async (/** @type {string} */ sub, /** @type {string} */ outer) => {
		const es = (await ls(`${root}/${sub}`)).filter((e) => !e.dir), files = held(sub, es.filter((e) => isFilm({ size: 0, ...e })));
		return { ...plan, sub, group: outer, names: es.map((e) => e.name), files, there: files.some((f) => foldTitle(f.version) === mineIs), near: null };
	};
	const mineIs = foldTitle(want.version ?? '');
	/** @param {string} sub @param {{ name: string, size?: number }[]} es */
	const held = (sub, es) => es.map((e) => ({ name: e.name, path: [root, sub, e.name].filter(Boolean).join('/'), size: e.size ?? 0, version: versionOf(stem(e.name)) }));
	const here = await ls(root), dirs = here.filter((e) => e.dir).map((e) => e.name);
	const loose = held('', here.filter((e) => isVideo(e) && same(stem(e.name))));
	if (loose.some((f) => foldTitle(f.version) === mineIs)) return { ...plan, there: true, names: [], files: loose, near: null };
	// A folder "Title (Year)" straight in the library, without the outer one.
	const flat = dirs.find((n) => same(n) && (want.year || Object.keys(takeIds(n).ids).length));
	if (flat) return inside(flat, '');
	const typed = safeName(group), near = groupsFor(want.title, dirs);
	const sameName = (/** @type {string} */ a, /** @type {string} */ b) => low(a) === low(b);
	const candidates = typed ? dirs.filter((n) => sameName(n, typed)) : near;
	for (const g of candidates) {
		const inner = await ls(`${root}/${g}`), hit = inner.find((e) => e.dir && same(e.name));
		if (hit) return inside(`${g}/${hit.name}`, g);
		const lying = held(g, inner.filter((e) => isVideo(e) && same(stem(e.name))));
		if (lying.length) return { ...plan, sub: g, group: g, there: lying.some((f) => foldTitle(f.version) === mineIs), files: lying, names: inner.map((e) => e.name), near: null };
	}
	let outer = typed ? candidates[0] ?? typed : null;
	if (!outer) for (const g of near) {
		// "Furia" is not the series of "Furia tytanow": a one-word name counts when a number follows or it holds a series already.
		const rest = words(want.title).slice(words(g).length);
		if (!rest.length || words(g).length > 1 || /^(\d{1,2}|[ivx]+)$/.test(rest[0]) || (await ls(`${root}/${g}`)).filter((e) => e.dir).length > 1) { outer = g; break; }
	}
	const p = placeFor(nice, id, outer ?? '');
	return { ...p, there: false, names: [], files: loose, near: near.find((g) => !sameName(g, p.group)) ?? null };
}

/**
 * The folder a series has already, among the folders of a library: the same number (of any service: "Gra_o_tron
 * [tmdbid-1399]" for "Game of Thrones"), or the same title when neither the year nor a number says otherwise.
 * @param {string} show @param {string[]} dirs @param {About} [about] @returns {string|undefined}
 */
export function showFolder(show, dirs, { ids = {}, year = null } = {}) {
	const want = showName(show), began = want.year ?? year;
	const has = (/** @type {string} */ d, /** @type {boolean} */ same) => { const o = takeIds(d).ids; return Object.keys(ids).some((k) => o[k] && (o[k] === ids[k]) === same); };
	return dirs.find((d) => has(d, true)) ?? dirs.find((d) => { const n = showName(d); return foldTitle(n.name) === foldTitle(want.name) && !has(d, false) && !(began && n.year && Math.abs(began - n.year) > 1); });
}

/** @type {(root: string, nice: string, ls: (dir: string) => Promise<{ dir: boolean, name: string, size?: number }[]>, id: string, group: string, about: About) => Promise<Place>} */
async function showPlace(root, nice, ls, id, group, about) {
	const own = takeIds(nice).ids, plan = placeFor(nice, id, group, about.year), want = parseName(plan.base);
	if (want.type !== 'episode') return { ...plan, there: false, names: [], near: null };
	const ids = { ...about.ids, ...takeIds(`[${id}]`).ids, ...own };
	const dirs = (await ls(root)).filter((e) => e.dir).map((e) => e.name), typed = safeName(group);
	const at = typed ? dirs.find((d) => low(d) === low(typed)) : showFolder(want.show, dirs, { ids, year: about.year });
	if (!at) return { ...plan, there: false, names: [], near: null };
	const inside = await ls(`${root}/${at}`), names = inside.filter((e) => !e.dir).map((e) => e.name);
	const season = inside.find((e) => e.dir && seasonOf(e.name) === want.season)?.name;
	const deep = season ? await ls(`${root}/${at}/${season}`) : [];
	const files = [...inside, ...deep].filter((e) => {
		if (!isVideo(e)) return false;
		const p = parseName(stem(e.name));
		return p.type === 'episode' && p.season === want.season && p.episode <= want.episode && want.episode <= (p.last ?? p.episode);
	}).map((e) => ({ name: e.name, path: `${root}/${at}/${deep.includes(e) ? `${season}/` : ''}${e.name}`, size: e.size ?? 0, version: '' }));
	return { sub: `${at}/${season ?? `Season ${two(want.season)}`}`, base: plan.base, group: at, there: files.length > 0, files, names, near: null, known: true };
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

/**
 * The name with a space where letters touch the episode's number ("S08E01P", "S01E10Pilot"). The server reads only a
 * single a to d there and leaves a file with anything else out of the library.
 * @param {string} name
 */
export const freeNumber = (name) => name.replace(/(?<![\p{L}\p{N}])(s\d{1,4}[\s._-]*e\d{1,4})(?=\p{L}{2}|(?![a-d])\p{L}(?![\p{L}\p{N}]))(?!ep\d)/iu, '$1 ');

/** What the server could get wrong about a file lying in a library, or null. @param {string} name @param {string} type library type @param {string} [folder] */
export function nameHint(name, type, folder = '') {
	if (kindOf(name) !== 'video') return null;
	const p = parseName(stem(name));
	if (type === 'movies' && p.type === 'movie' && !p.year && !/[([]\d{4}[)\]]/.test(folder)) return 'Brak roku w nazwie: serwer może pomylić film.';
	if (type === 'tv_shows' && p.type !== 'episode' && freeNumber(stem(name)) !== stem(name)) return 'Między numerem odcinka a dalszym tekstem brakuje spacji: serwer nie odczyta numeru i pominie plik.';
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
		let p = parseName(freeNumber(stem(name)));
		// "film.mkv" in "Title (2020)", or "S01E02.mkv" in "Show/Season 01": the folder knows better.
		const ups = dir.split('/').filter(Boolean), up = ups.filter((d) => seasonOf(d) == null).pop() ?? '';
		const season = seasonOf(ups.at(-1) ?? ''), bare = p.type === 'movie' && up && season != null ? bareEpisode(stem(name)) : null;
		if (bare != null && season != null) p = { type: 'episode', show: '', season, episode: bare };
		if (p.type === 'episode' && !p.show && up) p = { ...p, show: title(showName(up).name) };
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
		if (pic && parseName(best.nice).type === 'episode') continue;
		if (pic) {
			// Frames cut from the film are no poster.
			if (/\b(sample|screens?|screenshots?|proof|klatki)\b/i.test(r.path)) continue;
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
	// The pictures of a series lie in its folder, above the seasons. Only a clear name counts: a season's poster and
	// a frame of an episode are something else.
	for (const r of rows) {
		const { dir, name } = at(r.path), role = pictureRole(name);
		if (r.kind !== 'other' || !role || /^season|s\d+e\d+/i.test(name)) continue;
		const eps = rows.filter((v) => { const p = v.kind === 'video' && v.on ? parseName(v.nice) : null, d = at(v.path).dir; return p?.type === 'episode' && (d === dir || seasonOf(d.split('/').pop() ?? '') != null && d.split('/').slice(0, -1).join('/') === dir); });
		const shows = new Set(eps.map((v) => { const p = parseName(v.nice); return p.type === 'episode' ? foldTitle(p.show) : ''; }));
		if (shows.size !== 1 || rows.some((x) => x.kind === 'pic' && x.of === eps[0].i && x.role === role)) continue;
		Object.assign(r, { kind: 'pic', role, of: eps[0].i, on: true });
	}
	// Two files that would get one name (CD1/CD2, two versions): the later ones keep their own names.
	const seen = new Set();
	for (const r of rows) if (r.kind === 'video') {
		const p = parseName(r.nice), q = qualityOf(at(r.path).name);
		if (seen.has(r.nice.toLowerCase()) && p.type === 'movie' && p.year && q && !p.version) r.nice += ` - ${q}`;
		if (seen.has(r.nice.toLowerCase())) r.nice = title(stem(at(r.path).name)) + ` ${r.i + 1}`;
		seen.add(r.nice.toLowerCase());
	}
	return rows;
}

/** "4K" or "1080p" when the name says so. @param {string} name */
export const qualityOf = (name) => { const m = /(?<![a-z\d])(?:(2160|1080|720|576|480)[pi]|4k|uhd)(?![a-z\d])/i.exec(name); return !m ? '' : !m[1] || m[1] === '2160' ? '4K' : `${m[1]}p`; };

// ---- the check of a film library ----
/** Folders the server leaves out (lisek-library/src/scanner.rs), and folders that only go with a film. */
export const EXTRAS = new Set(['extras', 'behind the scenes', 'deleted scenes', 'featurettes', 'interviews', 'scenes', 'shorts', 'trailers', 'samples', 'sample', 'featurette', 'trailer', 'deleted', 'bonus', 'subs', 'subtitles', 'napisy', 'screens', 'lost+found']);
const EXTRA_FILE = /[-._](?:trailer|sample|behindthescenes|deleted|deletedscene|featurette|interview|scene|short|extra|other)\d*$|^(?:sample|trailer)\d*$|^sample[-._]/i;
/** @typedef {{ dir: boolean, name: string, size: number }} Entry */
/** bad: the film will not play or show, warn: worth correcting, info: good to know. @typedef {{ level: 'bad'|'warn'|'info', kind: string, text: string }} Flaw */
/** @typedef {{ path: string, name: string, should: string, title: string, year: number|null, ids: Record<string, string>, flaws: Flaw[] }} Checked */

export const isFilm = (/** @type {Entry} */ e) => !e.dir && kindOf(e.name) === 'video' && !EXTRA_FILE.test(stem(e.name));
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
	// With its number the server knows the film whatever the names say, unless the file says another number.
	const known = Object.keys(ids).length > 0 && !films.some((e) => { const f = takeIds(e.name).ids; return Object.keys(ids).some((k) => f[k] && f[k] !== ids[k]); }), small = known ? 'info' : 'warn';
	if (!p.year) say(small, 'year', year ? `W nazwie folderu nie ma roku. W nazwie pliku jest ${year}.` : 'W nazwie folderu nie ma roku, np. (1999).');
	else if (!/[([]\d{4}[)\]]/.test(rest)) say(small, 'year', `Rok w nazwie folderu zapisz w nawiasie: (${p.year}).`);
	const odd = [...rest.matchAll(/[[{]([^\]}]*)[\]}]/g)].map((m) => m[1].trim()).find((t) => t && !/^\d{4}$/.test(t));
	if (!Object.keys(ids).length) say('warn', 'id', odd ? `W nawiasie jest „${odd}”, a serwer szuka tam numeru filmu, np. [imdbid-tt0000000] z numerem tego filmu zamiast zer.` : 'Brakuje numeru filmu w nawiasie kwadratowym, np. [imdbid-tt0000000] z numerem tego filmu zamiast zer.');

	const typo = Object.keys(ids).length ? /[[{]\s*([a-z]+)[\s=:-]*(tt\d{5,})\s*[\]}]/i.exec(name) : null;
	if (typo && typo[1].toLowerCase() !== 'imdbid') say('info', 'id', `W nawiasie jest „${typo[1]}”, a powinno być „imdbid”. Serwer i tak znajdzie numer.`);

	for (const e of films) {
		const f = parseName(stem(e.name));
		if (f.type === 'episode') say('warn', 'name', `Plik „${e.name}” wygląda na odcinek serialu, nie na film.`);
		else if (f.year && p.year && f.year !== p.year) say(small, 'name', known ? `Folder ma rok ${p.year}, a plik ${f.year}. Serwer i tak pozna film po numerze.` : `Folder ma rok ${p.year}, a plik ${f.year}. Któryś jest zły.`);
		else if (foldTitle(f.title) !== foldTitle(p.title)) say(small, 'name', known ? `Plik „${e.name}” nazywa się inaczej niż folder. Serwer i tak pozna film po numerze.` : `Plik „${e.name}” nazywa się inaczej niż folder.`);
	}
	if (Object.keys(ids).length && films.length && films.every((e) => !Object.keys(takeIds(e.name).ids).length)) say('info', 'name', 'Numer filmu jest w nazwie folderu, ale nie w nazwie pliku. Serwerowi to wystarcza.');
	for (const e of films) {
		const f = takeIds(e.name).ids, k = Object.keys(ids).find((x) => f[x] && f[x] !== ids[x]);
		if (k) say('warn', 'id', `Folder ma numer ${ids[k]}, a plik ${f[k]}. Któryś jest zły.`);
	}
	if (films.length > 1) say('info', 'more', `W folderze jest kilka filmów (${films.length}). Serwer pokaże każdy osobno.`);

	pictureFlaws(files, say);
	const should = placeFor(year ? `${p.title} (${year})` : p.title, idTag(ids)).sub.split('/').pop() ?? name;
	return { path, name, should, title: p.title, year, ids, flaws };
}

/** The pictures of a film or a series. @param {{ name: string }[]} files @param {(level: Flaw['level'], kind: string, text: string) => void} say */
export function pictureFlaws(files, say) {
	for (const [role, what] of /** @type {[Role, string][]} */ ([['poster', 'Brakuje plakatu: pliku „poster.jpg”.'], ['backdrop', 'Brakuje banera (tła): pliku „backdrop.jpg”.']])) {
		if (files.some((e) => e.name === PICTURES[role])) continue;
		const other = files.find((e) => pictureRole(e.name) === role && !/^season/i.test(e.name));
		say('warn', role, other ? `Obrazek nazywa się „${other.name}”, a serwer szuka „${PICTURES[role]}”.` : what);
	}
	if (!files.some((e) => e.name === PICTURES.logo)) say('info', 'logo', 'Nie ma logo tytułu („logo.png”). To tylko dodatek.');
}

/** Folders worth looking into. @param {Entry[]} es */
export const innerDirs = (es) => es.filter((e) => e.dir && !/^[.$@#]/.test(e.name) && !EXTRAS.has(e.name.toLowerCase()) && !/^(video_ts|bdmv|certificate)$/i.test(e.name));
/** Four at a time: every folder is one question to the machine. @template T @param {T[]} list @param {(x: T) => Promise<unknown>} work @param {(done: number, all: number) => void} seen @param {() => boolean} stop */
export async function inTurn(list, work, seen, stop) {
	let next = 0, done = 0;
	seen(0, list.length);
	await Promise.all(Array.from({ length: 4 }, async () => {
		while (next < list.length && !stop()) {
			await work(list[next++]);
			seen(++done, list.length);
		}
	}));
}

/**
 * A folder that was not looked at in full, so nobody may say that all is well there: "cut" has more entries than one
 * answer holds, "read" gave an error, "deep" has more folders inside than are followed.
 * @typedef {{ path: string, why: 'cut'|'read'|'deep' }} Partial
 */

/**
 * Look at every film of a library. The outer folders ("Shrek" with a folder for each part) are looked into, not
 * reported.
 * @param {string} root @param {(dir: string) => Promise<{ entries: Entry[], error?: string, canRead?: boolean, cut?: boolean }>} ls
 * @param {(done: number, all: number) => void} [seen] @param {() => boolean} [stop]
 * @returns {Promise<{ films: Checked[], error?: string, partial: Partial[] }>}
 */
export async function checkLibrary(root, ls, seen = () => {}, stop = () => false) {
	const top = await ls(root);
	if (top.error) return { films: [], error: top.error, partial: [] };
	/** @type {Checked[]} */
	const films = [];
	/** @type {Partial[]} */
	const partial = top.cut ? [{ path: root, why: 'cut' }] : [];
	for (const e of top.entries.filter(isFilm)) {
		const nice = niceName(parseName(stem(e.name))), c = checkFilm(`${root}/${stem(e.name)}`, []);
		films.push({ ...c, path: root, name: e.name, should: placeFor(nice, idTag(c.ids)).sub, title: c.title, flaws: [{ level: 'warn', kind: 'loose', text: 'Film leży luzem. Powinien mieć własny folder, a w nim plakat i baner.' }] });
	}
	/** @param {string} path @param {boolean} sure report it also when it has no film @param {number} deep @returns {Promise<number>} films found inside */
	async function visit(path, sure, deep) {
		const r = await ls(path);
		if (r.error) {
			partial.push({ path, why: 'read' });
			films.push({ ...checkFilm(path, []), flaws: [{ level: 'bad', kind: 'read', text: r.error }] });
			return 1;
		}
		const has = r.entries.some(isFilm), dirs = deep < 3 ? innerDirs(r.entries) : [];
		if (r.cut) partial.push({ path, why: 'cut' });
		else if (deep >= 3 && !has && innerDirs(r.entries).length) partial.push({ path, why: 'deep' });
		let found = 0;
		for (const d of dirs) found += await visit(`${path}/${d.name}`, !has, deep + 1);
		if (!has && (found || !sure)) return found;
		films.push(checkFilm(path, r.entries, { canRead: r.canRead, outer: deep > 1 || !/[([]/.test(path.split('/').pop() ?? '') }));
		return found + 1;
	}
	await inTurn(innerDirs(top.entries), (d) => visit(`${root}/${d.name}`, true, 1), seen, stop);
	for (const f of films) {
		const twin = films.find((o) => o !== f && Object.keys(f.ids).some((k) => o.ids[k] === f.ids[k]));
		if (twin) f.flaws.push({ level: 'warn', kind: 'twice', text: `Ten sam numer filmu ma też „${twin.name}”.` });
	}
	films.sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true }));
	return { films, partial };
}
