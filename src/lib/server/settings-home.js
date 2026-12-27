// What the front page of Settings says: is the panel safe, and the state of every section.
import { getSetting } from './db.js';
import { plural } from './analyze.js';
import { tmdbKey } from './tmdb.js';

/** @typedef {{ level: 'ok'|'warn'|'bad', title: string, text: string, href?: string, button?: string }} Check */
const KEYS = '/ustawienia?zakladka=konto#konto';
const DAY = 864e5;

/**
 * The checklist "Bezpieczeństwo panelu". What only an administrator can fix is left out for everybody else.
 * @param {{ admin: boolean, hasPassword: boolean, hasTotp: boolean, keys: { name: string }[], codes: number,
 *   token: boolean, tokenAlerts: { level: 'warn'|'bad', title: string, text: string }[],
 *   reach: { level: 'here'|'home'|'public', why: string }, copy: number|null, copyError: string|null,
 *   update: { behind: number, checkedAt: any, error?: string|null, version: string }, now?: number }} o
 * @returns {Check[]}
 */
export function securityChecks({ admin, hasPassword, hasTotp, keys, codes, token, tokenAlerts, reach, copy, copyError, update, now = Date.now() }) {
	/** @type {Check[]} */
	const out = [];
	const names = keys.map((k) => k.name).slice(0, 3).join(', ');
	if (admin) {
		const t = tokenAlerts[0];
		out.push(!token ? { level: 'bad', title: 'Brak tokena GitHuba', text: 'Bez niego panel odświeża dane o aplikacjach rzadko i nie widzi wszystkiego.', href: '/ustawienia?zakladka=repozytoria#github', button: 'Dodaj token' }
			: t ? { level: t.level, title: t.title, text: `${t.text} Nowy token zajmie 2 minuty.`, href: '/ustawienia?zakladka=repozytoria#github', button: 'Odnów token' }
				: { level: 'ok', title: 'Token GitHuba', text: 'działa' });
	}
	out.push(keys.length || hasTotp
		? { level: 'ok', title: 'Logowanie z drugim zabezpieczeniem', text: keys.length && hasTotp ? 'klucz dostępu i kod z telefonu' : keys.length ? 'klucz dostępu' : 'kod z telefonu' }
		: { level: 'bad', title: 'Samo hasło', text: 'Dodaj klucz dostępu, żeby samo hasło nie wystarczyło do wejścia.', href: KEYS, button: 'Dodaj klucz' });
	out.push(keys.length >= 2
		? { level: 'ok', title: 'Dwa klucze dostępu', text: names }
		: { level: 'warn', title: keys.length ? 'Masz jeden klucz dostępu' : 'Nie masz klucza dostępu', text: keys.length ? 'Dodaj drugi, np. na telefonie. Gdy zgubisz jeden, wejdziesz drugim.' : 'Klucz loguje jednym dotknięciem i nie da się go wyłudzić.', href: KEYS, button: 'Dodaj klucz' });
	if (hasPassword) out.push(codes >= 3
		? { level: 'ok', title: 'Kody odzyskiwania', text: `zostało ${codes} z 10` }
		: { level: codes ? 'warn' : 'bad', title: codes ? 'Kończą się kody odzyskiwania' : 'Nie masz kodów odzyskiwania', text: 'Kod wpuści cię do panelu, gdy zgubisz telefon. Zrób nowe i schowaj je poza komputerem.', href: KEYS, button: 'Zrób nowe' });
	if (!admin) return out;
	out.push(reach.level === 'public'
		? { level: 'bad', title: 'Panel widać z internetu', text: reach.why, href: '/komputer/local/bezpieczenstwo', button: 'Jak to zamknąć' }
		: { level: 'ok', title: 'Panel tylko w domu', text: reach.level === 'here' ? 'słucha na tym komputerze, nie w internecie' : 'działa w sieci domowej i VPN, nie w internecie' });
	const old = !copy || now - copy > 2 * DAY;
	out.push(copyError || old
		? { level: 'warn', title: copy ? 'Kopia panelu jest stara' : 'Nie ma jeszcze kopii panelu', text: copyError ?? 'Panel robi kopię sam raz dziennie, gdy działa. Możesz też zrobić ją teraz.', href: '/ustawienia?zakladka=kopie#kopie', button: 'Zobacz kopie' }
		: { level: 'ok', title: 'Kopia panelu', text: dayWord(copy, now) });
	out.push(update.behind > 0
		? { level: 'warn', title: 'Jest nowsza wersja panelu', text: `${update.behind} ${plural(update.behind, 'zmiana', 'zmiany', 'zmian')} do pobrania.`, href: '/ustawienia?zakladka=kopie#aktualizacja', button: 'Zaktualizuj' }
		: { level: 'ok', title: 'Panel aktualny', text: update.checkedAt && !update.error ? 'najnowsza wersja' : `wersja ${update.version}, jeszcze nie sprawdzono` });
	return out;
}

/** "dziś" / "wczoraj" / "3 dni temu". @param {number} at @param {number} [now] */
export function dayWord(at, now = Date.now()) {
	const mid = (/** @type {number} */ t) => new Date(t).setHours(0, 0, 0, 0);
	const n = Math.round((mid(now) - mid(at)) / DAY);
	return n <= 0 ? 'dziś' : n === 1 ? 'wczoraj' : `${n} dni temu`;
}

/** Everything the front page needs. @param {ReturnType<typeof import('./app.js').app>} a @param {any} user @param {{ mode: string, theme: string, lang: string }} view */
export function settingsHome(a, user, view) {
	const { db } = a;
	const admin = user.role === 'admin';
	const one = (/** @type {string} */ sql, /** @type {any[]} */ ...v) => /** @type {any} */ (db.prepare(sql).get(...v))?.n ?? 0;
	const u = /** @type {any} */ (db.prepare('SELECT pw_hash, totp_secret FROM users WHERE id = ?').get(user.id));
	const copies = a.backups.list();
	const copy = copies.length ? Math.max(...copies.map((c) => c.at)) : null;
	const update = a.updater.get();
	const checks = securityChecks({
		admin, hasPassword: !!u?.pw_hash, hasTotp: !!u?.totp_secret,
		keys: /** @type {any[]} */ (db.prepare('SELECT name FROM passkeys WHERE user_id = ?').all(user.id)),
		codes: one('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL', user.id),
		token: a.gh.hasToken, tokenAlerts: a.tokens.alerts(), reach: a.pcAccess.reach(), copy, copyError: a.backups.error(), update
	});
	const mine = checks.filter((c) => c.href === KEYS && c.level !== 'ok');
	const people = one('SELECT COUNT(*) AS n FROM users');
	const repos = one('SELECT COUNT(*) AS n FROM repos');
	const today = one('SELECT COUNT(*) AS n FROM audit WHERE at >= ?', new Date().setHours(0, 0, 0, 0));
	const token = checks.find((c) => c.href?.endsWith('#github'));
	const h = a.host.get();
	const n = getSetting(db, 'notify', /** @type {any} */ ({}));
	const channels = [n.discord && 'Discord', n.email && a.hasMailer && 'e-mail', n.webhook && 'webhook'].filter(Boolean).join(', ');
	const newer = update.behind > 0;
	return {
		checks,
		/** id of a section -> [state, level] */
		states: /** @type {Record<string, [string, string]>} */ ({
			konto: mine.length ? [mine[0].title.toLowerCase(), mine[0].level] : ['w porządku', 'ok'],
			osoby: [`${people} ${plural(people, 'osoba', 'osoby', 'osób')}`, 'ok'],
			repozytoria: token ? [token.title.replace(/^Token GitHuba/, 'token').replace(/^Brak tokena GitHuba/, 'brak tokena'), token.level] : [`${repos} ${plural(repos, 'repozytorium', 'repozytoria', 'repozytoriów')}`, 'ok'],
			filmy: tmdbKey() ? ['klucz TMDB ustawiony', 'ok'] : ['bez klucza TMDB', 'info'],
			maszyna: !h.configured ? ['nie podłączona', 'info'] : h.ok ? ['połączona', 'ok'] : h.error ? ['nie odpowiada', 'warn'] : ['sprawdzam', 'info'],
			powiadomienia: channels ? [channels, 'ok'] : ['wyłączone', 'info'],
			wyglad: [`${{ auto: 'jak w systemie', dark: 'ciemny', light: 'jasny' }[view.theme] ?? 'jak w systemie'}, ${view.lang === 'en' ? 'angielski' : 'polski'}`, 'ok'],
			kopie: newer ? ['jest nowsza wersja', 'warn'] : copy ? [`kopia: ${dayWord(copy)}`, a.backups.error() ? 'warn' : 'ok'] : ['brak kopii', 'warn'],
			zaawansowane: [`${today} ${plural(today, 'wpis', 'wpisy', 'wpisów')} dziś`, 'ok']
		})
	};
}
