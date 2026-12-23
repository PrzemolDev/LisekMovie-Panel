// Passkeys of the signed-in person.
// { op: "reauth-options" } / { op: "reauth-verify", response }: confirm a dangerous action with a passkey;
//   answers a one-time "pk:…" token for the 2FA field.
// { op: "add-options", totp } / { op: "add-verify", response }: add a passkey; needs a 2FA code or a "pk:…" token.
import { error, json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { securityEvent } from '#lib/server/sessions.js';
import { authenticationOptions, deviceLabel, finishAuthentication, finishRegistration, issueReauthToken, passkeysOf, registrationOptions } from '#lib/server/passkeys.js';
import { checkReauth } from '#lib/server/reauth.js';

export async function POST({ request, cookies, url, locals }) {
	const user = locals.user;
	if (!user) error(401);
	const { db } = app();
	const body = await request.json().catch(() => null);
	if (!body) error(400);

	if (body.op === 'reauth-options') {
		if (!passkeysOf(db, user.id).length) return json({ error: 'Nie masz jeszcze klucza dostępu.' }, { status: 400 });
		return json({ options: await authenticationOptions({ db, cookies, url, userId: user.id, purpose: 'reauth' }) });
	}
	if (body.op === 'reauth-verify') {
		const res = await finishAuthentication({ db, cookies, url, response: body.response, purpose: 'reauth' });
		if (!res.ok || res.userId !== user.id) return json({ error: res.ok ? 'To klucz innej osoby.' : res.error }, { status: 400 });
		return json({ token: issueReauthToken(user.id) });
	}
	if (body.op === 'add-options') {
		const bad = checkReauth(db, user, String(body.totp ?? ''));
		if (bad) return json({ error: bad }, { status: 400 });
		return json({ options: await registrationOptions({ db, cookies, url, userId: user.id, userName: user.name, purpose: 'add' }) });
	}
	if (body.op === 'add-verify') {
		const name = String(body.name ?? '').trim() || deviceLabel(request.headers.get('user-agent') ?? '');
		const res = await finishRegistration({ db, cookies, url, response: body.response, purpose: 'add', name });
		if (!res.ok) return json({ error: res.error }, { status: 400 });
		if (res.userId !== user.id) error(403);
		audit(db, user.name, 'dodany klucz dostępu', name, 'ok');
		app().notifier.push([securityEvent(`🔑 Konto ${user.name}: nowy klucz dostępu`, `Klucz: ${name}. Jeśli to nie ty, usuń go w Ustawieniach → Konto i zmień hasło.`)]);
		return json({ ok: true });
	}
	error(400);
}
