import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { accountBlock, signIn } from '#lib/server/sessions.js';
import { STATE_COOKIE, hop, oauthConfig, takeState, whoIs } from '#lib/server/oauth.js';

/** @param {string} msg */
const back = (msg, to = '/login') => hop(`${to}?gh=${encodeURIComponent(msg)}`);

export async function GET({ url, cookies, request, getClientAddress }) {
	const cfg = oauthConfig();
	if (!cfg) return back('Logowanie przez GitHub nie jest włączone.');
	const a = app();
	const ip = getClientAddress();
	const wait = a.limiter.blocked(['ip:' + ip]);
	if (wait) return back(`Za dużo nieudanych prób. Spróbuj ponownie za ${wait} min.`);
	const st = takeState(url.searchParams.get('state'), cookies.get(STATE_COOKIE));
	cookies.delete(STATE_COOKIE, { path: '/login/github' });
	if (!st) {
		a.limiter.fail(['ip:' + ip]);
		return back('Logowanie wygasło albo zostało przerwane. Spróbuj jeszcze raz.');
	}
	const code = url.searchParams.get('code');
	if (!code) return back('Anulowano logowanie na GitHubie.', st.mode === 'link' ? '/ustawienia' : '/login');
	let who;
	try {
		who = await whoIs(cfg, code, `${url.origin}/login/github/callback`);
	} catch (e) {
		return back(/** @type {Error} */ (e).message, st.mode === 'link' ? '/ustawienia' : '/login');
	}
	if (st.mode === 'link') {
		const user = /** @type {any} */ (a.db.prepare('SELECT id, name FROM users WHERE id = ?').get(st.userId));
		if (!user) return back('Konto nie istnieje.');
		a.db.prepare('UPDATE users SET github_id = NULL, github_login = NULL WHERE github_id = ?').run(who.id);
		a.db.prepare('UPDATE users SET github_id = ?, github_login = ? WHERE id = ?').run(who.id, who.login, user.id);
		audit(a.db, user.name, 'połączono konto GitHub', who.login, 'ok');
		return hop('/ustawienia?gh=' + encodeURIComponent(`Połączono z kontem GitHub ${who.login}.`) + '&zakladka=konto#konto');
	}
	const user = /** @type {any} */ (a.db.prepare('SELECT id, name FROM users WHERE github_id = ?').get(who.id));
	if (!user) {
		a.limiter.fail(['ip:' + ip]);
		audit(a.db, who.login, 'logowanie przez GitHub', ip, 'odrzucone: konto niepołączone');
		return back(`Konto GitHub ${who.login} nie jest połączone z żadnym użytkownikiem panelu. Zaloguj się hasłem i połącz je w Ustawieniach.`);
	}
	a.limiter.reset(['ip:' + ip]);
	const off = accountBlock(a.db, user.id);
	if (off) {
		audit(a.db, user.name, 'logowanie przez GitHub', ip, 'odrzucone: konto wyłączone');
		return back(off);
	}
	signIn(a, user, { cookies, url, request, ip });
	audit(a.db, user.name, 'logowanie przez GitHub', `${who.login} · ${ip}`, 'ok');
	return hop('/');
}
