// Forgiving search in Polish texts, shared by Help and the terminal.
/** Lower case, without accents. @param {string} x */
export const plain = (x) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('ł', 'l');

/** Polish words change their endings ("kopia", "kopii") and people skip accents: compare word stems without accents. @param {string} text @param {string} need */
export function matches(text, need) {
	const at = plain(text);
	return plain(need).split(/\s+/).filter(Boolean).every((w) => at.includes(w.length > 7 ? w.slice(0, -3) : w.length > 4 ? w.slice(0, -1) : w));
}
