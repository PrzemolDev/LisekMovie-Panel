/**
 * Interface language. The panel is written in Polish; English comes from a dictionary keyed by the
 * Polish text (src/lib/i18n/en.js), so a missing entry simply shows the Polish text.
 *
 * - The language is `auto` (from the browser's Accept-Language, which follows the system language),
 *   `pl` or `en`, kept in the `lmp_lang` cookie and chosen in Settings → Wygląd.
 * - Components get `tr` with `const tr = useTr()`; markup text and `{expressions}` go through it.
 * - Text made at run time (e.g. "Ostatnia zmiana 5 min temu") matches dictionary templates with
 *   numbered gaps: `{0} min temu` → `{0} min ago`. Longer text is also tried sentence by sentence.
 * - `npm run i18n` lists texts that have no English yet.
 */
import { getContext, setContext } from 'svelte';
import { EN } from './i18n/en.js';

export const LANGS = /** @type {const} */ (['auto', 'pl', 'en']);
const KEY = Symbol('lang');

/**
 * The language to show: the saved choice, otherwise the first of Polish or English in Accept-Language,
 * otherwise English.
 * @param {string | undefined} saved @param {string | null | undefined} accept
 * @returns {'pl' | 'en'}
 */
export function pickLang(saved, accept) {
	if (saved === 'pl' || saved === 'en') return saved;
	const tags = String(accept ?? '')
		.split(',')
		.map((p, i) => {
			const [tag, ...params] = p.trim().toLowerCase().split(';');
			const q = params.map((x) => x.trim()).find((x) => x.startsWith('q='));
			return { lang: tag.split('-')[0], q: q ? Number(q.slice(2)) || 0 : 1, i };
		})
		.filter((t) => t.lang && t.q > 0)
		.sort((a, b) => b.q - a.q || a.i - b.i);
	for (const t of tags) if (t.lang === 'pl' || t.lang === 'en') return t.lang;
	return 'en';
}

/** @type {Map<string, string>} */
const exact = new Map();
/** @type {{ re: RegExp, en: string, fixed: number }[]} */
const templates = [];
for (const [pl, en] of Object.entries(EN)) {
	if (/\{\d\}/.test(pl)) {
		const src = pl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{(\d)\\\}/g, '(?<g$1>[\\s\\S]+?)');
		templates.push({ re: new RegExp('^' + src + '$'), en, fixed: pl.replace(/\{\d\}/g, '').length });
	} else exact.set(pl, en);
}
// Most of its own words first, so "{0} z {1}" does not win over "Usługi z błędem: {0}".
templates.sort((a, b) => b.fixed - a.fixed);

/** @type {Map<string, string>} */
const cache = new Map();
const LETTER = /\p{L}/u;

/** @param {string} s @param {number} depth @returns {string | null} */
function lookup(s, depth) {
	const hit = exact.get(s);
	if (hit !== undefined) return hit;
	for (const t of templates) {
		const m = t.re.exec(s);
		if (m) return t.en.replace(/\{(\d)\}/g, (_, n) => { const v = m.groups?.['g' + n] ?? ''; return depth < 2 ? translate('en', v, depth + 1) : v; });
	}
	return null;
}

/**
 * Translate one text. Anything that is not a string, or has no English, comes back unchanged.
 * @template T @param {'pl' | 'en'} lang @param {T} s @param {number} [depth] @returns {T}
 */
export function translate(lang, s, depth = 0) {
	if (lang !== 'en' || typeof s !== 'string' || !LETTER.test(s)) return s;
	const c = cache.get(s);
	if (c !== undefined) return /** @type {any} */ (c);
	let out = null;
	// Keep the spaces around the text where they were.
	const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
	const [, lead, core, trail] = /** @type {RegExpExecArray} */ (m);
	out = lookup(core, depth);
	if (out === null && depth === 0) {
		// Sentence by sentence, then "label: text" parts, for text put together from several pieces.
		const parts = core.split(/(?<=[.!?])\s+(?=\p{Lu})|(?<=\S):\s+|\s+·\s+/u);
		if (parts.length > 1) {
			const seps = core.match(/(?<=[.!?])\s+(?=\p{Lu})|(?<=\S):\s+|\s+·\s+/gu) ?? [];
			const done = parts.map((p) => lookup(p, 1));
			if (done.some((d) => d !== null)) out = parts.map((p, i) => (done[i] ?? p) + (seps[i] ?? '')).join('');
		}
	}
	const res = out === null ? s : lead + out + trail;
	if (cache.size > 20000) cache.clear();
	cache.set(s, res);
	return /** @type {any} */ (res);
}

/** The language of the page being shown (set by the root layout; rendering is synchronous, so this is per request). */
let current = /** @type {() => 'pl' | 'en'} */ (() => 'pl');

/** Root layout: make the current language available to every component. @param {() => 'pl' | 'en'} get */
export function provideLang(get) {
	current = get;
	setContext(KEY, get);
}

/** The locale for dates and numbers in the current language, e.g. for `toLocaleString(dateLocale(), …)`. */
export function dateLocale() {
	return current() === 'en' ? 'en-GB' : 'pl-PL';
}

/** The translate function for a component; call while the component starts. */
export function useTr() {
	const get = /** @type {(() => 'pl' | 'en') | undefined} */ (getContext(KEY));
	/** @template T @param {T} s @returns {T} */
	return (s) => translate(get ? get() : 'pl', s);
}
