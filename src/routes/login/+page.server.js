import { fail, redirect } from '@sveltejs/kit';
import { app, hasUsers } from '#lib/server/app.js';
import { checkTotp, cookieOptions, hashPassword, hashRecovery, verifyPassword } from '#lib/server/auth.js';
import { audit } from '#lib/server/db.js';
import { oauthConfig } from '#lib/server/oauth.js';
import { deviceLabel } from '#lib/server/passkeys.js';
import { accountBlock, signIn } from '#lib/server/sessions.js';
import { TRUST_COOKIE, touchTrusted, trustDevice, trustedUser } from '#lib/server/trusted.js';

// Used when the user name doesn't exist, so a wrong name takes as long as a wrong password.
/** @type {Promise<string>|null} */
let dummy = null;

export function load({ locals, url, cookies }) {
	if (locals.user) redirect(303, '/');
	if (!hasUsers(app().db)) redirect(303, '/setup');
	// A remembered computer: the person types only the password here.
	const trusted = trustedUser(app().db, cookies.get(TRUST_COOKIE));
	return { github: !!oauthConfig(), ghMessage: url.searchParams.get('gh')?.slice(0, 300) ?? null, trustedName: trusted?.name ?? null };
}

/** Only follow redirects inside the panel. @param {string|null} next */
const safeNext = (next) => (next && /^\/(?!\/)[\w\-/#?=&.%]*$/.test(next) ? next : '/');

export const actions = {
	default: async ({ request, cookies, getClientAddress, url }) => {
		const a = app();
		const f = await request.formData();
		const name = String(f.get('name') ?? '').trim();
		const password = String(f.get('password') ?? '');
		const code = String(f.get('code') ?? '').trim();
		const ip = getClientAddress();
		const keys = ['ip:' + ip, 'user:' + name.toLowerCase()];

		const wait = a.limiter.blocked(keys);
		if (wait) return fail(429, { name, error: `Za dużo nieudanych prób. Spróbuj ponownie za ${wait} min.` });
		// Counted before the slow password check: many guesses sent at the same moment must not all get in under the limit.
		a.limiter.fail(keys);

		const user = /** @type {any} */ (a.db.prepare('SELECT * FROM users WHERE name = ?').get(name));
		const pwOk = await verifyPassword(password, user?.pw_hash ?? (await (dummy ??= hashPassword('not-a-user-' + Math.random()))));
		let ok = false;
		let full = false;
		const trusted = trustedUser(a.db, cookies.get(TRUST_COOKIE));
		if (user && pwOk) {
			if (!code && trusted && trusted.userId === user.id) {
				touchTrusted(a.db, trusted.id);
				ok = true;
			} else if (/^\d{6}$/.test(code.replace(/\s/g, ''))) {
				const step = checkTotp(user.totp_secret, user.name, code, user.totp_last);
				if (step != null) {
					a.db.prepare('UPDATE users SET totp_last = ? WHERE id = ?').run(step, user.id);
					ok = full = true;
				}
			} else if (code) {
				const rc = /** @type {any} */ (a.db.prepare('SELECT id FROM recovery_codes WHERE user_id = ? AND hash = ? AND used_at IS NULL').get(user.id, hashRecovery(code)));
				if (rc) {
					a.db.prepare('UPDATE recovery_codes SET used_at = ? WHERE id = ?').run(Date.now(), rc.id);
					audit(a.db, user.name, 'logowanie kodem odzyskiwania', '', 'ok');
					ok = full = true;
				}
			}
		}
		if (!ok) {
			// Never the typed name of an unknown person: people type their password there by mistake.
			audit(a.db, user?.name ?? '(nieznana nazwa)', 'logowanie', ip, a.limiter.blocked(keys) ? 'odrzucone, kolejne próby zablokowane na 15 min' : 'odrzucone: zła nazwa, hasło albo kod');
			await new Promise((r) => setTimeout(r, 400));
			return fail(400, { name, error: 'Nazwa, hasło albo kod się nie zgadzają.' });
		}
		a.limiter.reset(keys);
		const off = accountBlock(a.db, user.id);
		if (off) {
			audit(a.db, user.name, 'logowanie', ip, 'odrzucone: konto wyłączone');
			return fail(403, { name, error: off });
		}
		signIn(a, user, { cookies, url, request, ip });
		if (full && f.get('remember')) {
			const t = trustDevice(a.db, user.id, deviceLabel(request.headers.get('user-agent') ?? ''));
			cookies.set(TRUST_COOKIE, t.token, { ...cookieOptions(url.protocol === 'https:', t.expires) });
		}
		audit(a.db, user.name, 'logowanie', ip, full ? 'ok' : 'ok, zapamiętany komputer');
		redirect(303, safeNext(url.searchParams.get('next')));
	}
};
