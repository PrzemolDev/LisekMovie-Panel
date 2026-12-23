// Sign in with a passkey: { op: "options" }, then { op: "verify", response }. The browser offers the
// passkeys it has for this address, so no user name is typed.
import { error, json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { accountBlock, signIn } from '#lib/server/sessions.js';
import { authenticationOptions, finishAuthentication } from '#lib/server/passkeys.js';

/** Only follow redirects inside the panel. @param {unknown} next */
const safeNext = (next) => (typeof next === 'string' && /^\/(?!\/)[\w\-/#?=&.%]*$/.test(next) ? next : '/');

export async function POST({ request, cookies, url, getClientAddress }) {
	const a = app();
	const body = await request.json().catch(() => null);
	if (!body) error(400);
	const ip = getClientAddress();
	const keys = ['ip:' + ip];
	const wait = a.limiter.blocked(keys);
	if (wait) return json({ error: `Za dużo nieudanych prób. Spróbuj ponownie za ${wait} min.` }, { status: 429 });

	if (body.op === 'options') return json({ options: await authenticationOptions({ db: a.db, cookies, url, purpose: 'login' }) });
	if (body.op === 'verify') {
		const res = await finishAuthentication({ db: a.db, cookies, url, response: body.response, purpose: 'login' });
		if (!res.ok) {
			a.limiter.fail(keys);
			audit(a.db, '(nieznana nazwa)', 'logowanie', ip, 'odrzucone: klucz dostępu');
			return json({ error: res.error }, { status: 400 });
		}
		a.limiter.reset(keys);
		const user = /** @type {any} */ (a.db.prepare('SELECT id, name FROM users WHERE id = ?').get(res.userId));
		const off = accountBlock(a.db, res.userId);
		if (off) {
			audit(a.db, user?.name ?? '?', 'logowanie', ip, 'odrzucone: konto wyłączone');
			return json({ error: off }, { status: 403 });
		}
		signIn(a, user, { cookies, url, request, ip });
		audit(a.db, user?.name ?? '?', 'logowanie', ip, 'ok, klucz dostępu');
		return json({ ok: true, next: safeNext(body.next) });
	}
	error(400);
}
