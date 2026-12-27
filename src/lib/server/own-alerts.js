// Things about the panel itself that need attention: a GitHub token that is about to stop working and a daily
// copy that could not be made. The Overview, the bell and the notifications take them from here.
import { getSetting, setSetting } from './db.js';
import { plural } from './analyze.js';
import { CHANNEL_TEXT } from '../format.js';

const DAY = 864e5;
/** Remind this many days before the end, and again when it gets closer. */
const STEPS = [14, 3, 0];
const ASK_MS = 12 * 3600e3;

/** Whole days left, rounded up, so the last day is "1 dzień". @param {number} at @param {number} now */
const daysLeft = (at, now) => Math.ceil((at - now) / DAY);

/**
 * @param {{ which: 'read'|'write', expires: number|null }[]} tokens @param {number} [now]
 * @returns {{ which: 'read'|'write', days: number, level: 'warn'|'bad', title: string, text: string, next: string }[]}
 */
export function tokenAlerts(tokens, now = Date.now()) {
	return tokens.flatMap(({ which, expires }) => {
		if (!expires) return [];
		const days = daysLeft(expires, now);
		if (days > STEPS[0]) return [];
		const name = which === 'read' ? 'Token GitHuba' : 'Token GitHuba do akcji';
		return [{
			which, days, level: /** @type {'warn'|'bad'} */ (days <= 0 ? 'bad' : 'warn'),
			title: days <= 0 ? `${name} wygasł` : `${name} wygaśnie za ${days} ${plural(days, 'dzień', 'dni', 'dni')}`,
			text: which === 'read' ? 'Bez niego panel przestanie pokazywać aktualne dane o aplikacjach.' : 'Bez niego nie zadziała powtarzanie testów ani wydawanie wersji.',
			next: 'Odnów go na GitHubie i wklej nowy w Ustawienia → GitHub i repozytoria.'
		}];
	});
}

/**
 * Keeps an eye on both tokens and sends each reminder once.
 * @param {{ db: import('node:sqlite').DatabaseSync, gh: ReturnType<typeof import('./github.js').createGitHub>, writeToken?: () => string|undefined, collector: any, notify: (events: any[]) => void, now?: () => number }} o
 */
export function watchTokens({ db, gh, writeToken = () => undefined, collector, notify, now = Date.now }) {
	/** @type {number|null} */
	let writeEnds = null;
	let asked = 0;
	const list = () => /** @type {{ which: 'read'|'write', expires: number|null }[]} */ ([{ which: 'read', expires: gh.life.expires }, { which: 'write', expires: writeEnds }]);

	async function look() {
		const own = writeToken();
		if (own && now() - asked > ASK_MS) {
			asked = now();
			writeEnds = await gh.expiryOf(own).catch(() => writeEnds);
		}
		/** What was already said: which token -> its end and the step. @type {Record<string, string>} */
		const said = getSetting(db, 'token_reminded', {});
		const events = [];
		for (const a of tokenAlerts(list(), now())) {
			const step = STEPS.filter((s) => a.days <= s).at(-1);
			const mark = `${list().find((t) => t.which === a.which)?.expires}/${step}`;
			if (said[a.which] === mark) continue;
			said[a.which] = mark;
			events.push({ kind: 'token', repo: '', label: 'Panel', title: `🔑 ${a.title}`, text: `${a.text} ${a.next}`, url: 'https://github.com/settings/personal-access-tokens', level: a.level });
		}
		if (!events.length) return;
		setSetting(db, 'token_reminded', said);
		notify(events);
	}
	collector.subscribe(() => look().catch(() => {}));
	/** Another token for actions: its end is not known yet. */
	const forget = () => {
		writeEnds = null;
		asked = 0;
	};
	return { look, list, forget, alerts: () => tokenAlerts(list(), now()) };
}

/** For the lists of things to do. @param {{ tokens: { alerts: () => ReturnType<typeof tokenAlerts> }, backups: { error: () => string|null }, notifier?: { trouble: () => string[] } }} a */
export function ownAlerts(a) {
	// When the reading token has ended, GitHub refuses every repository and the list already says why.
	const out = a.tokens.alerts().filter((t) => t.which === 'write' || t.days > 0).map(({ level, title, text, next }) => ({ kind: 'panel', repo: '', label: 'Panel', level, title, text, next, href: '/ustawienia?zakladka=repozytoria#github', button: 'Zrób teraz' }));
	const e = a.backups.error();
	if (e) out.push({ kind: 'panel', repo: '', label: 'Panel', level: 'warn', title: 'Nie udała się dzienna kopia panelu', text: e, next: 'Zrób kopię ręcznie w Ustawieniach.', href: '/ustawienia?zakladka=kopie#kopie', button: 'Zobacz kopie' });
	const lost = a.notifier?.trouble() ?? [];
	if (lost.length) out.push({ kind: 'panel', repo: '', label: 'Panel', level: 'warn', title: `Powiadomienia nie dochodzą: ${lost.map((c) => CHANNEL_TEXT[c]).join(', ')}`, text: 'O awarii możesz się nie dowiedzieć. Przyczyna jest w historii wiadomości.', next: 'Sprawdź adres i wyślij wiadomość testową.', href: '/ustawienia?zakladka=powiadomienia#historia', button: 'Zobacz historię' });
	return out;
}
