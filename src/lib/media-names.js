// Which library a file belongs to and what to call it, so that the LisekMovie server recognises it.
// Follows the server's own rules (lisek-library/src/naming): "Title (Year)" and "Show S01E02" in "Season 01".
import { SUBS, ext, kindOf, stem } from './file-kinds.js';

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
	const n = spaces(name);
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

/** Where a nice name lives inside its library. @param {string} nice @returns {{ sub: string, base: string }} */
export function placeFor(nice) {
	const base = safeName(nice), m = /^(.+?)\s+S(\d{1,2})E\d{1,4}/i.exec(base);
	return m ? { sub: `${safeName(m[1].replace(/[\s-]+$/, ''))}/Season ${two(m[2])}`, base } : { sub: base, base };
}

/**
 * The folder for a nice name among what is already there: existing folders are reused whatever their letter case
 * ("Sezon 1" for "Season 01"), and `there` says that this film or episode is already in the library.
 * @param {string} root @param {string} nice @param {(dir: string) => Promise<{ dir: boolean, name: string }[]>} ls
 * @returns {Promise<{ sub: string, base: string, there: boolean }>}
 */
export async function resolvePlace(root, nice, ls) {
	const { sub, base } = placeFor(nice), want = parseName(base);
	const low = (/** @type {string} */ s) => s.normalize('NFC').toLowerCase();
	const noYear = (/** @type {string} */ s) => s.replace(/\s*\(\d{4}\)$/, '');
	const season = (/** @type {string} */ s) => /^(?:season|sezon|s)\s*0*(\d+)$/i.exec(s)?.[1];
	const video = (/** @type {{ dir: boolean, name: string }} */ e) => !e.dir && kindOf(e.name) === 'video';
	let at = root, here = await ls(root);
	if (want.type === 'movie' && here.some((e) => video(e) && low(niceName(parseName(stem(e.name)))) === low(base))) return { sub, base, there: true };
	const out = [];
	for (const [i, part] of sub.split('/').entries()) {
		const dirs = here.filter((e) => e.dir);
		const hit = dirs.find((e) => low(e.name) === low(part)) ?? (want.type !== 'episode' ? undefined : i === 0 ? dirs.find((e) => low(noYear(e.name)) === low(noYear(part))) : dirs.find((e) => season(e.name) && season(e.name) === season(part)));
		if (!hit) return { sub: [...out, ...sub.split('/').slice(i)].join('/'), base, there: false };
		out.push(hit.name);
		at += '/' + hit.name;
		here = await ls(at);
	}
	const there = here.some((e) => {
		if (!video(e)) return false;
		if (want.type === 'movie') return true;
		const p = parseName(stem(e.name));
		return p.type === 'episode' && p.season === want.season && p.episode === want.episode;
	});
	return { sub: out.join('/'), base, there };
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

/** @typedef {{ i: number, path: string, size: number, kind: 'video'|'subs'|'other', nice: string, tail: string, of: number|null, on: boolean }} Row */

/**
 * A plan for a batch of chosen files: films and episodes get a proposed name, subtitles follow their film, the
 * rest (posters, .nfo, samples) is left out unless the person ticks it.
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
		if (r.kind !== 'subs') continue;
		const { dir, name } = at(r.path), s = stem(name).toLowerCase();
		const near = rows.filter((v) => v.kind === 'video' && v.on && (at(v.path).dir === dir || dir.startsWith(at(v.path).dir)));
		const best = near.filter((v) => s.startsWith(stem(at(v.path).name).toLowerCase())).sort((a, b) => b.path.length - a.path.length)[0] ?? (near.length === 1 ? near[0] : null);
		if (!best) continue;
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
