// "Sprawdź seriale": what is wrong or missing in a library of series, in plain words. Reads only.
// The layout (lisek-metadata/src/layout.rs): "Show (2011) [tmdbid-1399]" with poster.jpg, backdrop.jpg, logo.png and
// season01-poster.jpg, in it "Season 01" with the episodes. The number in a file's name wins over the folder's.
import { stem } from './file-kinds.js';
import { bareEpisode, folderName, freeNumber, idTag, inTurn, innerDirs, isFilm, parseName, pictureFlaws, seasonOf, showName, takeIds } from './media-names.js';

/** @typedef {import('./media-names.js').Entry} Entry */
/** @typedef {import('./media-names.js').Checked & { episodes: number }} Show */
/** @typedef {{ name: string, entries: Entry[], canRead?: boolean, error?: string, cut?: boolean }} Dir */
/** The groups the page can filter by. */
export const SHOW_FLAWS = /** @type {Record<string, string>} */ ({ film: 'Pliki odcinków', loose: 'Odcinek bez folderu', year: 'Rok', season: 'Foldery sezonów', id: 'Numer serialu', number: 'Numery odcinków', gap: 'Brakujące odcinki', twice: 'Powtórzone', poster: 'Plakat', backdrop: 'Baner', logo: 'Logo', seasonPoster: 'Plakaty sezonów', read: 'Odczyt' });

/** "2, 5–8, 11": numbers as people write them, the first few runs. @param {number[]} list */
export function runs(list) {
	/** @type {[number, number][]} */
	const out = [];
	for (const n of [...list].sort((a, b) => a - b)) {
		const last = out.at(-1);
		if (last && n === last[1] + 1) last[1] = n;
		else out.push([n, n]);
	}
	return out.slice(0, 8).map(([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a}, ${b}` : `${a}–${b}`)).join(', ') + (out.length > 8 ? '…' : '');
}
const between = (/** @type {Iterable<number>} */ have) => {
	const s = new Set(have), out = [];
	for (let i = Math.min(...s) + 1; i < Math.max(...s); i++) if (!s.has(i)) out.push(i);
	return out;
};
const DAY = /(?:^|\D)(?:19|20)\d{2}[\s._-]\d{1,2}[\s._-]\d{1,2}(?:\D|$)/;
const two = (/** @type {number} */ n) => String(n).padStart(2, '0');

/** A number of a service with a slip of the finger in front: "tvdbi-447248". @param {string} odd @returns {Record<string, string>} */
function slip(odd) {
	const m = /^([a-z]{3,8})\s*[-=:]\s*(\d{1,10}|tt\d{5,10})$/i.exec(odd), k = m?.[1].toLowerCase() ?? '';
	if (!m) return {};
	return m[2].startsWith('tt') ? { imdb: m[2] } : /^t[vdb]*v/.test(k) ? { tvdb: m[2] } : /^t[mdb]*m/.test(k) ? { tmdb: m[2] } : {};
}

/** One series. @param {string} path @param {Entry[]} entries @param {Dir[]} dirs the folders in it @param {{ canRead?: boolean }} [o] @returns {Show} */
export function checkShow(path, entries, dirs, { canRead = true } = {}) {
	const name = path.split('/').pop() ?? path, { ids, rest } = takeIds(name), show = showName(name), files = entries.filter((e) => !e.dir);
	/** @type {Show['flaws']} */
	const flaws = [];
	const say = (/** @type {'bad'|'warn'|'info'} */ level, /** @type {string} */ kind, /** @type {string} */ text) => flaws.push({ level, kind, text });

	if (!canRead) say('bad', 'read', 'Serwer nie może czytać tego folderu. Napraw uprawnienia w menu folderu.');
	for (const d of dirs) {
		if (d.error) say('bad', 'read', `Folder „${d.name}”: ${d.error}`);
		else if (d.canRead === false) say('bad', 'read', `Serwer nie może czytać folderu „${d.name}”. Napraw uprawnienia w menu folderu.`);
	}

	const bareYear = show.year ? null : /[\s_.[]((?:19|20)\d{2})\]?\s*$/.exec(rest)?.[1];
	// With its number the server knows the series without a year.
	if (!show.year) say(Object.keys(ids).length ? 'info' : 'warn', 'year', bareYear ? `Rok w nazwie folderu zapisz w nawiasie: (${bareYear}).` : 'W nazwie folderu nie ma roku, np. (1999).');
	const odd = [...rest.matchAll(/[[{]([^\]}]*)[\]}]/g)].map((m) => m[1].trim()).find((t) => t && !/^\d{4}$/.test(t));
	if (!Object.keys(ids).length) say('warn', 'id', odd ? `W nawiasie jest „${odd}”, a serwer szuka tam numeru serialu, np. [tmdbid-00000] z numerem tego serialu zamiast zer.` : 'Brakuje numeru serialu w nawiasie kwadratowym, np. [tmdbid-00000] z numerem tego serialu zamiast zer.');

	// ---- the episodes, by the number the server will read ----
	/** @type {Map<number, Map<number, string[]>>} */
	const seasons = new Map();
	let episodes = 0;
	/** @param {Entry[]} list @param {number|null} season the folder's @param {string} where */
	const read = (list, season, where) => {
		const films = list.filter(isFilm), half = list.filter((e) => !e.dir && /\.(part|crdownload|!qb|!ut|partial|filepart)$/i.test(e.name)), empty = films.filter((e) => !e.size);
		episodes += films.length;
		if (half.length) say('bad', 'film', `Plik „${half[0].name}” nie jest skończony: pobieranie albo wgrywanie przerwano.`);
		if (empty.length) say('bad', 'film', `Plik „${empty[0].name}” jest pusty.`);
		if (!films.length && !half.length && where) say('warn', 'film', list.some((e) => /\.(rar|zip|7z|r\d\d|iso)$/i.test(e.name)) ? `W folderze „${where}” jest tylko archiwum (np. RAR albo ISO). Trzeba je rozpakować.` : `W folderze „${where}” nie ma żadnego odcinka.`);
		const lost = [], glued = [], strange = [];
		for (const e of films) {
			const p = parseName(stem(e.name)), bare = p.type === 'episode' ? null : bareEpisode(stem(e.name));
			if (p.type !== 'episode' && DAY.test(e.name)) continue; // a daily show: the day is its number
			const g = p.type === 'episode' || !(bare == null || season == null) ? null : parseName(freeNumber(stem(e.name)));
			if (g?.type === 'episode') {
				// The server cannot read it, but the episode is not missing.
				glued.push(e.name);
				const have = seasons.get(g.season) ?? new Map();
				seasons.set(g.season, have);
				if (!have.has(g.episode)) have.set(g.episode, []);
				continue;
			}
			if (g) { lost.push(e.name); continue; }
			const s = p.type === 'episode' ? p.season : /** @type {number} */ (season), from = p.type === 'episode' ? p.episode : /** @type {number} */ (bare);
			if (season != null && s !== season) strange.push(e.name);
			const have = seasons.get(s) ?? new Map();
			seasons.set(s, have);
			// "S01E02-E03" holds both; a wild end is a slip, not a hundred episodes.
			const to = p.type === 'episode' && p.last && p.last > from && p.last - from < 10 ? p.last : from;
			for (let i = from; i <= to; i++) have.set(i, [...(have.get(i) ?? []), ...(season != null && s !== season ? [] : [e.name])]); // a wrong season is a slip in the name, not the same episode twice
		}
		if (glued.length) say('bad', 'number', `Między numerem odcinka a dalszym tekstem brakuje spacji (${glued.length}), np. „${glued[0]}”. Serwer pomija takie pliki.`);
		if (lost.length) say('bad', 'number', lost.length === 1 ? `Plik „${lost[0]}” nie ma numeru odcinka, np. S01E02. Serwer go nie rozpozna.` : `Plików bez numeru odcinka, np. S01E02: ${lost.length}. Pierwszy to „${lost[0]}”. Serwer ich nie rozpozna.`);
		if (strange.length) say('warn', 'number', `W folderze „${where}” są pliki z numerem innego sezonu (${strange.length}), np. „${strange[0]}”. Serwer wierzy nazwie pliku.`);
	};
	const loose = files.filter(isFilm);
	read(files, null, '');
	// The season in the file's name is enough for the server.
	if (loose.length) say(loose.every((e) => parseName(stem(e.name)).type === 'episode') ? 'info' : 'warn', 'season', `Odcinki leżą bez folderu sezonu (${loose.length}). Powinien być np. „Season 01”.`);
	for (const d of dirs) {
		const n = seasonOf(d.name);
		if (n == null && d.entries.some(isFilm)) say('warn', 'season', `Folder „${d.name}” nie wygląda na sezon. Powinien się nazywać np. „Season 01”.`);
		if (!d.error && (n != null || d.entries.some(isFilm))) read(d.entries, n, d.name);
	}
	if (!episodes && !flaws.some((f) => f.kind === 'film' || f.kind === 'read')) say('bad', 'film', 'Nie ma żadnego odcinka.');

	// ---- what is missing between the first and the last one; nobody here knows how many there should be ----
	const real = [...seasons.keys()].filter((n) => n > 0).sort((a, b) => a - b);
	let before = 0;
	for (const n of real) {
		const have = [.../** @type {Map<number, string[]>} */ (seasons.get(n)).keys()], first = Math.min(...have), gap = between(have);
		if (gap.length) say('warn', 'gap', `Sezon ${n}: brakuje odcinków ${runs(gap)}.`);
		// Some series count on through the seasons: season 2 begins with 13.
		if (first > 1 && !(before && first > before)) say('info', 'gap', `Sezon ${n} zaczyna się od odcinka ${first}.`);
		before = Math.max(...have);
	}
	if (real.length > 1 && between(real).length) say('warn', 'gap', `Brakuje sezonów: ${runs(between(real))}.`);
	const twice = [...seasons].flatMap(([s, have]) => [...have].filter(([, f]) => f.length > 1).map(([e]) => `S${two(s)}E${two(e)}`));
	if (twice.length) say('warn', 'twice', `Te same numery ma więcej niż jeden plik: ${twice.slice(0, 5).join(', ')}${twice.length > 5 ? '…' : ''}.`);

	pictureFlaws(files, say);
	const bald = [...seasons.keys()].sort((a, b) => a - b).filter((n) => !files.some((e) => e.name === (n ? `season${two(n)}-poster.jpg` : 'season-specials-poster.jpg')));
	if (bald.length) say('info', 'seasonPoster', `Bez własnego plakatu są sezony: ${runs(bald)}. To tylko dodatek.`);
	const year = show.year ?? (bareYear ? Number(bareYear) : null), known = Object.keys(ids).length ? ids : slip(odd ?? '');
	const title = (bareYear ? show.name.replace(/[\s.[]*\d{4}\]?\s*$/, '') : show.name).replace(/\s*[[{][^\]}]*[\]}]/g, '').trim();
	return { path, name, should: folderName(title, year, idTag(known)), title, year, ids, flaws, episodes };
}

/**
 * Look at every series of a library. A folder that only holds folders of series is looked into, not reported.
 * @param {string} root @param {(dir: string) => Promise<{ entries: Entry[], error?: string, canRead?: boolean, cut?: boolean }>} ls
 * @param {(done: number, all: number) => void} [seen] @param {() => boolean} [stop]
 * @returns {Promise<{ films: Show[], error?: string, partial: import('./media-names.js').Partial[] }>}
 */
export async function checkShows(root, ls, seen = () => {}, stop = () => false) {
	const top = await ls(root);
	if (top.error) return { films: [], error: top.error, partial: [] };
	/** @type {import('./media-names.js').Partial[]} */
	const partial = top.cut ? [{ path: root, why: 'cut' }] : [];
	/** @type {Show[]} */
	const films = top.entries.filter(isFilm).map((e) => ({ path: root, name: e.name, should: '', title: '', year: null, ids: {}, episodes: 1, flaws: [{ level: 'warn', kind: 'loose', text: 'Odcinek leży luzem. Powinien być w folderze serialu i sezonu.' }] }));
	/** @param {string} path @param {number} deep */
	async function visit(path, deep) {
		const r = await ls(path);
		if (r.error) {
			partial.push({ path, why: 'read' });
			return void films.push({ ...checkShow(path, [], []), flaws: [{ level: 'bad', kind: 'read', text: r.error }] });
		}
		if (r.cut) partial.push({ path, why: 'cut' });
		const inside = innerDirs(r.entries);
		/** @type {Dir[]} */
		const dirs = [];
		for (const d of inside) dirs.push({ name: d.name, ...(await ls(`${path}/${d.name}`)) });
		// "Scooby Doo/" with a folder for each series.
		if (deep < 2 && dirs.length && !r.entries.some(isFilm) && dirs.every((d) => seasonOf(d.name) == null && !d.entries.some(isFilm) && d.entries.some((e) => e.dir && seasonOf(e.name) != null))) {
			for (const d of inside) await visit(`${path}/${d.name}`, deep + 1);
			return;
		}
		for (const d of dirs) {
			const why = d.error ? 'read' : d.cut ? 'cut' : !d.entries.some(isFilm) && innerDirs(d.entries).length ? 'deep' : null;
			if (why) partial.push({ path: `${path}/${d.name}`, why });
		}
		films.push(checkShow(path, r.entries, dirs, { canRead: r.canRead }));
	}
	await inTurn(innerDirs(top.entries), (d) => visit(`${root}/${d.name}`, 1), seen, stop);
	for (const f of films) {
		const twin = films.find((o) => o !== f && Object.keys(f.ids).some((k) => o.ids[k] === f.ids[k]));
		if (twin) f.flaws.push({ level: 'warn', kind: 'twice', text: `Ten sam numer serialu ma też „${twin.name}”.` });
	}
	films.sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true }));
	return { films, partial };
}
