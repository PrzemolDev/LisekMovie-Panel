// Formatting shared by server and browser. Polish, plain words.
import { dateLocale } from './i18n.js';

/** Where notifications go. @type {Record<string, string>} */
export const CHANNEL_TEXT = { discord: 'Discord', webhook: 'webhook', email: 'e-mail' };

/** @param {string|number|null|undefined} iso */
export function ago(iso, now = Date.now()) {
	if (!iso) return '—';
	const s = Math.round((now - new Date(iso).getTime()) / 1000);
	if (s < 60) return 'przed chwilą';
	const m = Math.round(s / 60);
	if (m < 60) return `${m} min temu`;
	const h = Math.round(m / 60);
	if (h < 48) return `${h} godz. temu`;
	const d = Math.round(h / 24);
	return d < 60 ? `${d} dni temu` : `${Math.round(d / 30)} mies. temu`;
}

/** @param {string|null|undefined} iso */
export function when(iso) {
	return iso ? new Date(iso).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

/** @param {string|null|undefined} a @param {string|null|undefined} b */
export function dur(a, b) {
	if (!a) return '—';
	const s = Math.max(0, Math.round(((b ? new Date(b).getTime() : Date.now()) - new Date(a).getTime()) / 1000));
	const m = Math.floor(s / 60);
	if (m >= 60) return `${Math.floor(m / 60)} h ${m % 60} min`;
	return m ? `${m} min ${s % 60} s` : `${s} s`;
}

/** How long something lasted: "1 godz. 5 min". @param {number} ms */
export function span(ms) {
	const m = Math.max(1, Math.round(ms / 60e3));
	return m < 60 ? `${m} min` : `${Math.floor(m / 60)} godz.${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** @param {number} n */
export function bytes(n) {
	// Polish style: decimal comma and a non-breaking space before the unit ("2,67 GB").
	if (n >= 1073741824) return (n / 1073741824).toFixed(2).replace('.', ',') + '\u00a0GB';
	if (n >= 1048576) return (n / 1048576).toFixed(1).replace('.', ',') + '\u00a0MB';
	return Math.max(1, Math.round(n / 1024)) + '\u00a0KB';
}

/** How long a machine has been on. @param {number|null|undefined} sec */
export function uptime(sec) {
	if (sec == null) return '?';
	const d = Math.floor(sec / 86400);
	const h = Math.floor((sec % 86400) / 3600);
	const m = Math.floor((sec % 3600) / 60);
	return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}

/** "zostało około 6 min" @param {number} s seconds */
export function timeLeft(s) {
	const m = Math.ceil(s / 60);
	return s < 50 ? 'zostało mniej niż minutę' : m < 60 ? `zostało około ${m} min` : `zostało około ${Math.floor(m / 60)} godz. ${m % 60} min`;
}

/** @param {number} n @param {string} one @param {string} few @param {string} many */
export function plural(n, one, few, many) {
	if (n === 1) return one;
	const d = n % 10, h = n % 100;
	return d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
}

/** Same rules as the server's analyze.state(), for the browser. @param {{status?: string|null, conclusion?: string|null}} x */
export function state(x) {
	if (['queued', 'waiting', 'pending', 'requested'].includes(x.status ?? '')) return 'queued';
	if (x.status && x.status !== 'completed') return 'run';
	if (x.conclusion === 'success') return 'ok';
	if (['failure', 'timed_out', 'startup_failure', 'action_required'].includes(x.conclusion ?? '')) return 'bad';
	if (x.conclusion === 'cancelled' || x.conclusion === 'stale') return 'cancelled';
	return 'skipped';
}

export const STATE_TEXT = /** @type {Record<string, string>} */ ({
	ok: 'sukces',
	bad: 'błąd',
	run: 'w trakcie',
	queued: 'w kolejce',
	cancelled: 'anulowane',
	skipped: 'pominięte',
	warn: 'uwaga',
	info: 'info'
});

export const STATE_HELP = /** @type {Record<string, string>} */ ({
	ok: 'Wszystko przeszło. Nic nie musisz robić.',
	bad: 'Coś naprawdę się nie udało (testy albo budowanie). Trzeba to sprawdzić.',
	run: 'Właśnie trwa. Panel sam pokaże wynik.',
	queued: 'Czeka, aż GitHub da wolną maszynę. Zwykle kilka sekund lub minut.',
	cancelled: 'Zatrzymane: ręcznie, przez GitHuba albo dlatego, że przyszła nowsza zmiana. Zwykle to nie jest błąd w programie.',
	skipped: 'Nie było potrzebne tym razem (np. pakowanie, gdy nie ma wydania).'
});

export const LEVEL_ICON = /** @type {Record<string, string>} */ ({ ok: '✅', warn: '⚠️', bad: '❌', run: '⏳', info: 'ℹ️' });
