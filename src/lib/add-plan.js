// What the panel thinks about one film or episode before it goes to the library: ready, needs a look, already there
// or broken, and why. The same rules for the window "Dodać pliki?" and for the folder "Do dodania".
import { niceName, parseName, safeName } from './media-names.js';
import { compareCopies, polish, polishText } from './media-facts.js';

/** @typedef {import('./media-facts.js').Facts} Facts */
/** @typedef {{ level: 'ok'|'info'|'warn'|'bad', text: string }} Note */
/** @typedef {{ state: 'ready'|'look'|'there'|'bad', notes: Note[], sure: boolean }} Verdict sure: nothing at all to decide, it may go in by itself */
/** ready: may go, look: a person should decide, there: the library has it, bad: the file is broken */
export const STATES = /** @type {Record<string, { text: string, icon: string, level: string }>} */ ({
	ready: { text: 'Gotowe', icon: 'ok', level: 'ok' },
	look: { text: 'Wymaga uwagi', icon: 'warn', level: 'warn' },
	there: { text: 'Już jest', icon: 'info', level: 'info' },
	bad: { text: 'Uszkodzone', icon: 'bad', level: 'bad' }
});

/** A film much shorter or longer than it should be: a sample, a cut-off download or another film. @param {number|null|undefined} seconds @param {number|null|undefined} minutes */
export const oddLength = (seconds, minutes) => !!seconds && !!minutes && minutes > 5 && Math.abs(seconds / 60 - minutes) > Math.max(15, minutes * 0.2);

/**
 * @param {{ nice: string, size: number, type: string|null|undefined, there?: boolean, files?: { name: string, size: number }[], facts?: Facts|null,
 *   polish?: import('./media-facts.js').Polish|null, id?: string, films?: any[], asked?: string|null, wrong?: string|null, unknownEpisode?: boolean, known?: boolean }} v
 *   type: of the library, facts: undefined while nobody has read them, null when the file cannot be read, id: the chosen number, films: the ones to choose from,
 *   asked: why the number could not be asked for, wrong: the title the number in the name really belongs to, known: the series has its folder already
 * @returns {Verdict}
 */
export function judge(v) {
	const p = parseName(v.nice), episode = p.type === 'episode';
	/** @type {Note[]} */
	const notes = [];
	let state = /** @type {Verdict['state']} */ ('ready');
	const look = (/** @type {string} */ text) => { state = 'look'; notes.push({ level: 'warn', text }); };
	if (!safeName(v.nice)) look('Wpisz nazwę.');
	else if (!episode && v.type === 'tv_shows') look('Dopisz numer odcinka, np. S01E02.');
	else if (episode && v.type === 'movies') look('To wygląda na odcinek serialu, a wybrana jest biblioteka filmów.');
	else if (!episode && !/\(\d{4}\)/.test(v.nice)) look('Dopisz rok, np. (2024), żeby serwer nie pomylił filmu.');
	else if (v.wrong) look(`Numer w nazwie należy do „${v.wrong}”, a nie do tego ${episode ? 'serialu' : 'filmu'}. Wybierz właściwy.`);
	else if (!v.id && !v.known) look(v.films?.length ? (episode ? 'Wybierz, który to serial.' : 'Wybierz, który to film.') : v.asked ?? (episode ? 'Nie znam numeru tego serialu.' : 'Nie znam numeru tego filmu.'));
	const film = v.films?.find((f) => f.tag === v.id);
	if (v.unknownEpisode) look('Baza TMDB nie zna takiego odcinka. Sprawdź numer sezonu i odcinka.');
	if (v.facts) {
		if (!episode && oddLength(v.facts.duration, film?.runtime)) look(`Ten plik trwa ${Math.round(/** @type {number} */ (v.facts.duration) / 60)} min, a film powinien trwać około ${film.runtime} min.`);
		if (v.polish) { const t = polishText(v.polish); notes.push(t); }
	}
	if (!v.there && !episode && v.files?.length) look('W bibliotece jest już inna wersja tego filmu. Ta trafi obok niej, do tego samego folderu.');
	if (!v.size) { state = 'bad'; notes.unshift({ level: 'bad', text: 'Plik jest pusty.' }); }
	else if (v.facts === null) { state = 'bad'; notes.unshift({ level: 'bad', text: 'Nie udało się odczytać tego filmu. Plik może być uszkodzony albo niedokończony.' }); }
	else if (v.there) state = 'there';
	return { state, notes, sure: state === 'ready' && !!v.facts && notes.every((n) => n.level !== 'warn') };
}

/** The copy in the library against the new one, in words. @param {{ facts: Facts|null, name: string, size: number, files?: string[], original?: string }} mine @param {{ facts: Facts|null, name: string, size: number }} there */
export function versus(mine, there) {
	const c = compareCopies({ ...mine, polish: polish(mine.facts, mine) }, { ...there, polish: polish(there.facts, { name: there.name, original: mine.original }) });
	const text = { better: 'Nowy plik wygląda na lepszy', worse: 'Plik w bibliotece wygląda na lepszy', same: 'Oba pliki mają taką samą jakość', mixed: 'Każdy z plików ma coś lepszego', unknown: 'Nie udało się porównać plików' }[c.verdict];
	return { ...c, text };
}

/** The name for a second version beside the first: "Title (1999) - 4K". @param {string} nice @param {Facts|null} facts @param {string[]} taken versions that are there */
export function asVersion(nice, facts, taken) {
	const p = parseName(nice), low = taken.map((t) => t.toLowerCase());
	if (p.type !== 'movie' || !p.year) return nice;
	const base = p.version || facts?.res || 'Wersja 2';
	let name = base;
	for (let i = 2; low.includes(name.toLowerCase()); i++) name = `${base === 'Wersja 2' ? 'Wersja' : base} ${base === 'Wersja 2' ? i + 1 : i}`;
	return niceName({ ...p, version: name });
}
