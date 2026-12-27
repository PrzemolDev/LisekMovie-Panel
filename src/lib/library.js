// The library as a whole, worked out from what the server's database already knows: problems in plain words, films
// that are there twice, what each app will do with a file, and when a disk runs out. Pure functions, no asking.
import { fold, langOf, resolution } from './media-facts.js';
import { stem } from './file-kinds.js';
import { cutOf, foldTitle, freeNumber, parseName, seasonOf, showName, takeIds } from './media-names.js';

/** @typedef {{ t: string, c?: string, p?: string, l?: string, n?: string, w?: number, h?: number, b?: number, x?: string, dv?: number, ch?: number, f?: number, d?: boolean, fc?: boolean, i?: string }} Stream one row of the helper's lib-media */
/** @typedef {{ id: string, title: string, type: string, year: number|null, season: number|null, episode: number|null, series: string|null, library: string, path: string, size: number|null, container: string|null, duration: number|null, bitrate: number|null, state: string|null, versionOf: string|null, probed: boolean, probeError: string|null, streams: Stream[]|null }} Item */
/** @typedef {{ kind: string, title: string, library: string, path: string|null, details: any, since: number, confidence?: string|null }} Issue */

// ---- What is inside ----

/** The server's own notes about a file in the panel's shape. @param {Item} m @returns {import('./media-facts.js').Facts|null} */
export function factsOf(m) {
	const s = m.streams ?? [], v = s.find((x) => x.t === 'video');
	if (!m.probed || !v) return null;
	return {
		width: v.w ?? null, height: v.h ?? null, res: resolution(v.w ?? null, v.h ?? null), video: fold(v.c), profile: v.p ?? '', bits: v.b ?? null, fps: v.f ?? null,
		hdr: v.dv != null ? 'Dolby Vision' : v.x === 'smpte2084' ? 'HDR10' : v.x === 'arib-std-b67' ? 'HLG' : '', dv: v.dv ?? null,
		container: boxOf(m).toUpperCase(), duration: m.duration, bitrate: m.bitrate ? m.bitrate * 1000 : null,
		audio: s.filter((x) => x.t === 'audio').map((x) => ({ codec: fold(x.c), channels: x.ch ?? null, lang: langOf(x.l), title: x.n ?? '', main: !!x.d })),
		subs: s.filter((x) => x.t === 'subtitle').map((x) => ({ lang: langOf(x.l), title: x.n ?? '', codec: fold(x.c), forced: !!x.fc }))
	};
}

/** The kind of file the server sees (its container_key). @param {Item} m */
function boxOf(m) {
	const c = m.container ?? '', s = m.streams ?? [];
	if (/matroska/.test(c)) return /^(vp8|vp9|av1)$/.test(s.find((x) => x.t === 'video')?.c ?? '') && s.filter((x) => x.t === 'audio').every((x) => /^(opus|vorbis)$/.test(x.c ?? '')) ? 'webm' : 'mkv';
	return /mp4|mov/.test(c) ? 'mp4' : /mpegts/.test(c) ? 'ts' : c.split(',')[0] || (/\.([a-z0-9]{2,4})$/i.exec(m.path)?.[1] ?? '').toLowerCase();
}

// ---- Problems ----

/** The server's kinds of problems: what it is, how bad, what to do. Unknown ones are shown under their own title. */
export const ISSUES = /** @type {Record<string, { label: string, level: 'bad'|'warn'|'info', next: string }>} */ ({
	unreadable: { label: 'Plik nie daje się odczytać', level: 'bad', next: 'Plik jest uszkodzony albo niedokończony. Wgraj go jeszcze raz.' },
	decode_warnings: { label: 'Błędy w obrazie albo dźwięku', level: 'warn', next: 'Obejrzyj kawałek. Jeśli obraz się psuje, wgraj inną kopię.' },
	pictures_failed: { label: 'Nie udało się pobrać obrazków', level: 'info', next: 'Serwer spróbuje jeszcze raz przy odświeżaniu biblioteki.' },
	missing_artwork: { label: 'Brak plakatu', level: 'warn', next: 'Dodaj obrazek w edytorze filmu na stronie serwera albo wgraj plik poster.jpg do folderu filmu.' },
	missing_extras: { label: 'Jest plakat, brakuje baneru albo logo', level: 'info', next: 'To tylko dodatki. Bez baneru tło na stronie filmu jest puste, a zamiast logo widać zwykły tytuł.' },
	unmatched: { label: 'Serwer nie rozpoznał tytułu', level: 'warn', next: 'Na stronie serwera otwórz ten tytuł i wybierz „Popraw dopasowanie”.' },
	doubtful_match: { label: 'Niepewne dopasowanie', level: 'warn', next: 'Sprawdź na stronie serwera, czy to na pewno ten film.' },
	wrong_name_id: { label: 'Numer w nazwie należy do innego filmu', level: 'warn', next: 'Popraw dopasowanie na stronie serwera. Nazwy pliku na razie nie zmieniaj, bo postęp oglądania zostałby przy starej.' },
	duplicate_series: { label: 'Ten sam serial dwa razy', level: 'warn', next: 'Na stronie serwera możesz połączyć je w jeden.' },
	duplicate_movie: { label: 'Ten sam film dwa razy', level: 'info', next: 'Porównanie kopii jest w zakładce Powtórki.' },
	duplicate_episode: { label: 'Ten sam odcinek dwa razy', level: 'info', next: 'Porównanie kopii jest w zakładce Powtórki.' },
	wrong_season: { label: 'Zły numer sezonu w nazwie pliku', level: 'warn', next: 'To raczej różne odcinki, nie powtórki. Niczego nie usuwaj. Plik leży w folderze innego sezonu, niż ma w nazwie, a serwer wierzy nazwie.' },
	shared_number: { label: 'Różne filmy z tym samym numerem', level: 'warn', next: 'Nazwy są różne, a numer ten sam. Sprawdź, czy to na pewno jeden film. Jeśli nie, jeden folder ma zły numer.' },
	same_file: { label: 'Ten sam plik w dwóch miejscach', level: 'info', next: 'Porównanie kopii jest w zakładce Powtórki.' },
	no_episode_number: { label: 'Odcinek bez numeru', level: 'warn', next: 'Serwer pominął ten plik i nie ma go w bibliotece. Popraw nazwę w zakładce Pliki, np. na S01E02. Po numerze musi być spacja.' },
	film_among_series: { label: 'Film w bibliotece seriali', level: 'warn', next: 'Powinien leżeć w bibliotece filmów.' },
	series_among_films: { label: 'Serial w bibliotece filmów', level: 'warn', next: 'Powinien leżeć w bibliotece seriali.' },
	extra_as_item: { label: 'Zwiastun albo dodatek pokazany jako film', level: 'info', next: 'Przenieś go do podfolderu „extras” obok filmu.' },
	empty_folder: { label: 'Pusty folder', level: 'info', next: 'Możesz go usunąć w zakładce Pliki. Trafi do kosza.' },
	numbering_gap: { label: 'Brakuje odcinków w sezonie', level: 'info', next: 'Dodaj brakujące odcinki, jeśli je masz.' },
	missing: { label: 'Serwer nie widzi pliku', level: 'warn', next: 'Plik zniknął albo ma nową nazwę. Jeśli zmieniła się nazwa, połącz go na stronie serwera w „Pliki”, żeby nie stracić postępu.' }
});
const LEVELS = { bad: 0, warn: 1, info: 2 };

/** What a problem is known by when it is hidden: it stays hidden after the next scan. @param {Issue} i */
export const issueKey = (i) => `${i.kind}|${i.path || i.details?.path || `${i.library}/${i.title}`}`;

/**
 * Why files that the server or a number calls the same are probably not: "parts" of one film, an episode lying in
 * another season's folder than its name says ("season"), or films with other names or years and one number ("number").
 * @param {string[]} paths @returns {'parts'|'season'|'number'|null}
 */
export function notTwice(paths) {
	const at = paths.map((p) => { const parts = p.split('/'), file = stem(parts.pop() ?? ''), folder = parts.pop() ?? ''; return { file, folder, p: parseName(file) }; });
	if (at.some((x) => x.p.type === 'episode' && seasonOf(x.folder) != null && seasonOf(x.folder) !== x.p.season)) return 'season';
	const discs = at.map((x) => /CD\d+$/.exec(cutOf(x.file))?.[0]);
	if (discs.every(Boolean) && new Set(discs).size === at.length) return 'parts';
	const names = at.map((x) => (x.p.type === 'movie' ? { title: foldTitle(showName(x.folder).name), year: x.p.year ?? showName(x.folder).year } : null));
	const [a, b] = names;
	if (names.length !== 2 || !a?.title || !b?.title || Object.keys(takeIds(at[0].folder).ids).length === 0) return null;
	const alike = a.title.includes(b.title) || b.title.includes(a.title);
	return !alike || (a.year && b.year && Math.abs(a.year - b.year) > 1) ? 'number' : null;
}

/** The kind a problem is shown under, or null when it is none. @param {Issue} i */
function kindOf(i) {
	const d = i.details ?? {};
	if (i.kind === 'missing_artwork') return Array.isArray(d.missing) && !d.missing.includes('poster') ? 'missing_extras' : i.kind;
	if (i.kind !== 'duplicate_movie' && i.kind !== 'duplicate_episode') return i.kind;
	const why = notTwice((Array.isArray(d.members) ? d.members : []).map((/** @type {any} */ m) => String(m.path ?? '')));
	return why === 'parts' ? null : why === 'season' ? 'wrong_season' : why === 'number' ? 'shared_number' : i.kind;
}

/**
 * Gaps that are none: a season that counts on from the one before ("season 2 begins with 13"), and episodes that lie
 * there under a name the server cannot read, which is a problem of its own.
 * @param {Issue[]} issues @param {Item[]} items @returns {Issue[]}
 */
export function realGaps(issues, items) {
	const folderOf = (/** @type {string} */ p) => { const d = p.split('/').slice(0, -1); return seasonOf(d.at(-1) ?? '') == null ? d.join('/') : d.slice(0, -1).join('/'); };
	/** Seasons of each series' folder with their first and last number. @type {Map<string, Map<number, [number, number]>>} */
	const shows = new Map();
	for (const m of items) if (m.type === 'episode' && m.season != null && m.episode != null && m.state !== 'missing') {
		const f = folderOf(m.path), s = shows.get(f) ?? new Map(), last = parseName(stem(m.path.split('/').pop() ?? '')), end = last.type === 'episode' && last.last && last.last - m.episode < 10 ? Math.max(last.last, m.episode) : m.episode, o = s.get(m.season);
		s.set(m.season, [Math.min(o?.[0] ?? m.episode, m.episode), Math.max(o?.[1] ?? end, end)]);
		shows.set(f, s);
	}
	const unread = issues.filter((i) => i.kind === 'no_episode_number').map((i) => { const path = i.path || String(i.details?.path ?? ''), p = parseName(freeNumber(stem(path.split('/').pop() ?? ''))); return p.type === 'episode' ? `${folderOf(path)}|${p.season}|${p.episode}` : ''; });
	return issues.flatMap((i) => {
		const list = i.details?.missing, season = i.details?.season;
		if (i.kind !== 'numbering_gap' || !Array.isArray(list) || !i.path) return [i];
		const f = folderOf(i.path), s = shows.get(f), first = s?.get(season)?.[0] ?? 1, before = s?.get(season - 1)?.[1] ?? 0;
		const missing = list.filter((n) => !(before && first > before && n < first) && !unread.includes(`${f}|${season}|${n}`));
		return missing.length ? [{ ...i, details: { ...i.details, missing } }] : [];
	});
}

/** Problems by kind, the worst first. @param {Issue[]} issues @param {Set<string>} [hidden] */
export function groupIssues(issues, hidden = new Set()) {
	/** @type {Map<string, { kind: string, label: string, level: 'bad'|'warn'|'info', next: string, list: (Issue & { key: string, more: string })[] }>} */
	const by = new Map();
	for (const i of issues) {
		const key = issueKey(i), kind = kindOf(i);
		if (!kind || hidden.has(key)) continue;
		const about = ISSUES[kind] ?? { label: kind.replaceAll('_', ' '), level: 'info', next: '' };
		if (!by.has(kind)) by.set(kind, { kind, ...about, list: [] });
		by.get(kind)?.list.push({ ...i, key, more: moreOf(i) });
	}
	return [...by.values()].sort((a, b) => LEVELS[a.level] - LEVELS[b.level] || b.list.length - a.list.length);
}

const ART = /** @type {Record<string, string>} */ ({ poster: 'plakatu', backdrop: 'baneru', logo: 'logo' });
/** One more fact from the server's details, when it has a shape the panel knows. @param {Issue} i */
function moreOf(i) {
	const d = i.details ?? {}, list = Array.isArray(d.missing) ? d.missing : null;
	if (i.kind === 'numbering_gap' && list) return `Sezon ${d.season}, brakuje: ${list.slice(0, 12).join(', ')}${list.length > 12 ? '…' : ''}`;
	if (d.season != null && d.episode != null) return `S${two(d.season)}E${two(d.episode)}`;
	if (i.kind === 'missing_artwork' && list) return `Nie ma: ${list.map((/** @type {string} */ x) => ART[x] ?? x).join(', ')}`;
	return '';
}

// ---- The same thing twice ----

/** @typedef {{ item: Item, facts: import('./media-facts.js').Facts|null }} Copy */
/** @typedef {{ key: string, title: string, library: string, type: string, how: 'same'|'copies'|'versions'|'season'|'number', extra: number, copies: Item[] }} Twice */
/**
 * Films and episodes the library has more than once. "same": probably one file twice, "copies": two files of one film,
 * "season" and "number": rather different episodes or films with a slip in the name (notTwice),
 * "versions": the server already shows them as versions of one film, or they are different cuts, so all is well.
 * @param {Item[]} items @returns {Twice[]}
 */
export function findTwice(items) {
	/** @type {Map<string, Item[]>} */
	const by = new Map();
	for (const m of items) {
		if (m.state === 'missing') continue;
		const ids = takeIds(m.path.split('/').slice(-2).join(' ')).ids, id = ids.imdb ?? (ids.tmdb ? `tmdb${ids.tmdb}` : '');
		const key = m.type === 'episode' ? (m.episode == null ? '' : `${m.library}|${foldTitle((m.series ?? '').split('/').pop() ?? '')}|${m.season}|${m.episode}`) : m.type === 'movie' ? id || (m.title && m.year ? `${foldTitle(m.title)}|${m.year}` : '') : '';
		if (key) by.set(key, [...(by.get(key) ?? []), m]);
	}
	// The same film once with a number in its name and once without it.
	for (const [key, list] of by) {
		const m = list[0], other = m.type === 'movie' && m.year ? `${foldTitle(m.title)}|${m.year}` : '';
		if (other && other !== key && by.has(other)) { list.push(...(by.get(other) ?? [])); by.delete(other); }
	}
	/** @type {Twice[]} */
	const out = [];
	for (const [key, all] of by) {
		if (all.length < 2) continue;
		const copies = all.toSorted((a, b) => (b.size ?? 0) - (a.size ?? 0)), cuts = new Set(copies.map((m) => cutOf(stem(m.path.split('/').pop() ?? ''))));
		const ids = new Set(copies.map((m) => m.id)), joined = copies.filter((m) => m.versionOf && ids.has(m.versionOf)).length >= copies.length - 1;
		const same = copies.every((m) => m.size && m.size === copies[0].size && Math.abs((m.duration ?? 0) - (copies[0].duration ?? 0)) < 1);
		const not = same ? null : notTwice(copies.map((m) => m.path));
		out.push({ key, title: name(copies[0]), library: copies[0].library, type: copies[0].type, how: same ? 'same' : not === 'season' || not === 'number' ? not : joined || cuts.size === copies.length ? 'versions' : 'copies', extra: copies.slice(1).reduce((s, m) => s + (m.size ?? 0), 0), copies });
	}
	return out.sort((a, b) => Number(a.how === 'versions') - Number(b.how === 'versions') || b.extra - a.extra);
}
const two = (/** @type {number|null} */ n) => String(n ?? 0).padStart(2, '0');
/** "Dark S01E02", "Blade Runner (1982)". @param {Item} m */
export const name = (m) => (m.type === 'episode' ? `${showOf(m)} S${two(m.season)}E${two(m.episode)}` : `${m.title}${m.year ? ` (${m.year})` : ''}`);
/** @param {Item} m */
export const showOf = (m) => (m.series ?? '').split('/').pop()?.replace(/\s*[[(].*$/, '').replace(/_/g, ' ').trim() || m.title;

// ---- What each app does with a file ----

// From the lists the apps send to the server when a film starts (Capabilities in each app, checked 2026-12-27).
// `maybe`: depends on the phone, the television or the browser.
/** @typedef {{ label: string, icon: string, box: string[], video: string[], maybeVideo: string[], audio: string[], maybeAudio: string[], channels: number, hdr: boolean, interlaced: boolean }} Player */
export const PLAYERS = /** @type {Record<string, Player>} */ ({
	desktop: { label: 'Komputer (aplikacja)', icon: 'desktop', box: ['mp4', 'webm', 'mkv', 'ts', 'avi', 'mov'], video: ['h264', 'h264_10bit', 'hevc', 'hevc_10bit', 'av1', 'av1_10bit', 'vp9', 'vp9_10bit', 'mpeg2video', 'vc1', 'mpeg4'], maybeVideo: [], audio: ['aac', 'mp3', 'opus', 'flac', 'ac3', 'eac3', 'alac', 'dts', 'truehd', 'vorbis'], maybeAudio: [], channels: 0, hdr: true, interlaced: true },
	androidtv: { label: 'Telewizor (Android TV)', icon: 'tv', box: ['mp4', 'mkv', 'webm', 'ts', 'mov'], video: ['h264'], maybeVideo: ['hevc', 'hevc_10bit', 'vp9', 'vp9_10bit', 'av1', 'av1_10bit', 'mpeg2video', 'mpeg4'], audio: ['aac', 'mp3', 'flac', 'opus', 'vorbis'], maybeAudio: ['ac3', 'eac3'], channels: 0, hdr: false, interlaced: false },
	android: { label: 'Telefon z Androidem', icon: 'phone', box: ['mp4', 'mkv', 'webm', 'ts', 'mov'], video: ['h264'], maybeVideo: ['hevc', 'hevc_10bit', 'vp9', 'vp9_10bit', 'av1', 'av1_10bit', 'mpeg2video', 'mpeg4'], audio: ['aac', 'mp3', 'flac', 'opus', 'vorbis'], maybeAudio: ['ac3', 'eac3'], channels: 2, hdr: false, interlaced: false },
	ios: { label: 'iPhone i iPad', icon: 'phone', box: ['mp4', 'mov'], video: ['h264', 'hevc', 'hevc_10bit'], maybeVideo: [], audio: ['aac', 'mp3', 'ac3', 'eac3', 'flac', 'alac'], maybeAudio: [], channels: 2, hdr: false, interlaced: false },
	web: { label: 'Przeglądarka', icon: 'network', box: ['mp4', 'webm'], video: ['h264'], maybeVideo: ['h264_10bit', 'hevc', 'hevc_10bit', 'av1', 'av1_10bit', 'vp9', 'vp9_10bit'], audio: ['aac', 'mp3', 'opus', 'flac'], maybeAudio: ['ac3', 'eac3', 'alac', 'dts'], channels: 2, hdr: false, interlaced: false }
});
/** direct: the file as it is, light: the picture as it is and only the sound or the packing changed, convert: the machine works out the whole picture again. */
export const WAYS = /** @type {Record<string, { label: string, level: string, icon: string }>} */ ({
	direct: { label: 'Bez zmian', level: 'ok', icon: 'ok' },
	light: { label: 'Obraz bez zmian, dźwięk przeliczany', level: 'ok', icon: 'ok' },
	convert: { label: 'Serwer przelicza obraz', level: 'warn', icon: 'warn' },
	unknown: { label: 'Nie udało się potwierdzić', level: 'info', icon: 'info' }
});

/** What the server will decide for this file and app (its decide()), as far as it can be known without the device. @param {Item} m @param {string} app @returns {{ way: 'direct'|'light'|'convert'|'unknown', why: string[] }} */
export function wayFor(m, app) {
	const p = PLAYERS[app], s = m.streams ?? [], v = s.find((x) => x.t === 'video');
	if (!p || !m.probed || !v?.c) return { way: 'unknown', why: ['Serwer jeszcze nie zajrzał do tego pliku'] };
	const kind = (v.b ?? 8) > 8 ? `${v.c}_${v.b}bit` : v.c, codec = `${fold(v.c)}${(v.b ?? 8) > 8 ? ` ${v.b} bit` : ''}`;
	/** @type {string[]} */
	const heavy = [], doubt = [], light = [];
	if (v.dv === 5) heavy.push('Dolby Vision bez zwykłej wersji obrazu');
	else if ((v.dv != null || v.x === 'smpte2084' || v.x === 'arib-std-b67') && !p.hdr) doubt.push('Obraz HDR: serwer zamienia go na zwykły, jeśli ma to włączone');
	if (p.maybeVideo.includes(kind)) doubt.push(`Obraz ${codec}: zależy od urządzenia`);
	else if (!p.video.includes(kind)) heavy.push(`Obraz ${codec}`);
	if (v.i && !/^(progressive|unknown)$/.test(v.i) && !p.interlaced) heavy.push('Obraz z przeplotem');
	const a = s.find((x) => x.t === 'audio' && x.d) ?? s.find((x) => x.t === 'audio'), sound = fold(a?.c);
	if (a?.c && !p.audio.includes(a.c)) light.push(p.maybeAudio.includes(a.c) ? `Dźwięk ${sound}: zależy od urządzenia` : `Dźwięk ${sound}`);
	else if (a?.ch && p.channels && a.ch > p.channels) light.push(`Dźwięk na ${a.ch} kanałów zamieniany na stereo`);
	const box = boxOf(m);
	if (!p.box.includes(box)) light.push(`Plik ${box.toUpperCase()} trzeba przepakować`);
	// Old kinds of picture cannot be repacked, so a small reason becomes a big one.
	if (light.length && !/^(h264|hevc|av1|vp9)$/.test(v.c)) heavy.push(...light);
	return heavy.length ? { way: 'convert', why: heavy } : doubt.length ? { way: 'unknown', why: [...doubt, ...light] } : { way: light.length ? 'light' : 'direct', why: light };
}

/** @typedef {{ id: string, title: string, path: string, app: string|null, platform: string|null, device: string|null, method: string, reasons: string[]|null, n: number, stalls: number|null, dropped: number|null, seconds: number|null, last: number }} Play one row of the helper's lib-plays */
/** Reasons that come from the viewer's choice or the connection, so they say nothing about the file. */
const CHOSEN = new Set(['forced_by_client', 'resolution_above_requested', 'bitrate_above_limit', 'subtitle_burn_in', 'downmix_requested', 'subtitle_needs_hls', 'audio_track_not_first']);
const METHODS = /** @type {Record<string, 'direct'|'light'|'convert'>} */ ({ direct_play: 'direct', remux: 'light', transcode: 'convert' });
/** What really happened, so far as it says something about the file. @param {Play} p @returns {'direct'|'light'|'convert'|null} */
export const happened = (p) => (p.method === 'transcode' && p.reasons?.length && p.reasons.every((r) => CHOSEN.has(r)) ? null : METHODS[p.method] ?? null);
/** Files with the same picture and sound behave alike on one device. @param {Item} m */
const likeness = (m) => { const v = m.streams?.find((x) => x.t === 'video'), a = m.streams?.find((x) => x.t === 'audio' && x.d) ?? m.streams?.find((x) => x.t === 'audio'); return v?.c ? [v.c, v.b ?? 8, v.dv ?? '', v.x ?? '', a?.c ?? '', a?.ch ?? '', boxOf(m)].join('|') : ''; };

/**
 * For every file and app: what the rules say, corrected by what was seen. `seen`: this very file was played,
 * `alike`: a file of the same kind was. One device is not all devices, so "alike" only settles what was unknown.
 * @param {Item[]} items @param {Play[]} plays
 */
export function compatibility(items, plays) {
	/** @type {Map<string, { way: 'direct'|'light'|'convert', last: number, n: number, stalls: number }>} */
	const own = new Map(), like = new Map();
	const byId = new Map(items.map((m) => [m.id, m]));
	const put = (/** @type {typeof own} */ map, /** @type {string} */ key, /** @type {'direct'|'light'|'convert'} */ way, /** @type {Play} */ p) => {
		const o = map.get(key), newer = !o || p.last >= o.last;
		map.set(key, { way: newer ? way : o.way, last: Math.max(p.last, o?.last ?? 0), n: (o?.n ?? 0) + p.n, stalls: (o?.stalls ?? 0) + (p.stalls ?? 0) });
	};
	for (const p of plays) {
		const way = happened(p), m = byId.get(p.id);
		if (!way || !p.app || !PLAYERS[p.app] || !m) continue;
		put(own, `${p.app}|${p.id}`, way, p);
		if (likeness(m)) put(like, `${p.app}|${likeness(m)}`, way, p);
	}
	return items.filter((m) => m.state !== 'missing').map((m) => ({
		item: m,
		apps: Object.fromEntries(Object.keys(PLAYERS).map((app) => {
			const rule = wayFor(m, app), seen = own.get(`${app}|${m.id}`), alike = rule.way === 'unknown' ? like.get(`${app}|${likeness(m)}`) : undefined;
			return [app, seen ? { way: seen.way, why: seen.way === rule.way || seen.way === 'convert' ? rule.why : [], by: 'seen', n: seen.n, stalls: seen.stalls } : alike ? { way: alike.way, why: rule.why, by: 'alike', n: alike.n, stalls: 0 } : { ...rule, by: 'rule', n: 0, stalls: 0 }];
		}))
	}));
}

// ---- Space ----

/**
 * How a disk will look in 30 and 90 days if it goes on filling as it has. Straight line through what the panel wrote
 * down; under three days of notes nothing is said.
 * @param {[number, number][]} used [time, bytes used] @param {{ size: number, free: number }} disk
 */
export function outlook(used, { size, free }) {
	const span = used.length ? used[used.length - 1][0] - used[0][0] : 0;
	if (used.length < 24 || span < 3 * 864e5) return null;
	const n = used.length, mx = used.reduce((s, p) => s + p[0], 0) / n, my = used.reduce((s, p) => s + p[1], 0) / n;
	const num = used.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0), den = used.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
	const perDay = (num / den) * 864e5, pct = (/** @type {number} */ d) => Math.min(100, Math.max(0, Math.round(((size - free + Math.max(0, perDay) * d) / size) * 100)));
	return { perDay, days: Math.round(span / 864e5), left: perDay > 1e6 ? free / perDay : null, in30: pct(30), in90: pct(90) };
}
