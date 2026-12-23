import { error, redirect } from '@sveltejs/kit';
import { STATE_COOKIE, authorizeUrl, newState, oauthConfig, takeLink } from '#lib/server/oauth.js';

// GET /login/github: go to GitHub to sign in. ?link=1 (logged in): link this panel user to a GitHub account,
// right after the second check in Ustawienia → Konto.
export function GET({ url, cookies, locals }) {
	const cfg = oauthConfig();
	if (!cfg) error(404, 'Logowanie przez GitHub nie jest włączone.');
	const link = url.searchParams.get('link') === '1';
	if (link && !locals.user) redirect(303, '/login');
	// A linked GitHub account is one more way in, so it needs the same second check as a new passkey (action ghLink).
	if (link && !takeLink(/** @type {any} */ (locals.user).id)) redirect(303, '/ustawienia?zakladka=konto&gh=' + encodeURIComponent('Kliknij „Połącz z GitHubem” i potwierdź kodem 2FA albo kluczem dostępu.'));
	const state = newState(link ? 'link' : 'login', link ? (locals.user?.id ?? null) : null);
	cookies.set(STATE_COOKIE, state, { path: '/login/github', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:', maxAge: 600 });
	// External address: Kit's redirect() only allows the panel's own paths.
	return new Response(null, { status: 303, headers: { Location: authorizeUrl(cfg, state, `${url.origin}/login/github/callback`), 'Cache-Control': 'no-store' } });
}
