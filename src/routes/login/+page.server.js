import { fail, redirect } from '@sveltejs/kit';
import { app, hasUsers } from '#lib/server/app.js';
import { SESSION_COOKIE, checkTotp, cookieOptions, createSession, hashPassword, hashRecovery, verifyPassword } from '#lib/server/auth.js';
import { audit } from '#lib/server/db.js';
import { oauthConfig } from '#lib/server/oauth.js';

// Used when the user name doesn't exist, so a wrong name takes as long as a wrong password.
/** @type {Promise<string>|null} */
let dummy = null;

export function load({ locals, url }) {
	if (locals.user) redirect(303, '/');
	if (!hasUsers(app().db)) redirect(303, '/setup');
	return { github: !!oauthConfig(), ghMessage: url.searchParams.get('gh')?.slice(0, 300) ?? null };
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

		const user = /** @type {any} */ (a.db.prepare('SELECT * FROM users WHERE name = ?').get(name));
		const pwOk = await verifyPassword(password, user?.pw_hash ?? (await (dummy ??= hashPassword('not-a-user-' + Math.random()))));
		let ok = false;
		if (user && pwOk) {
			if (/^\d{6}$/.test(code.replace(/\s/g, ''))) {
				const step = checkTotp(user.totp_secret, user.name, code, user.totp_last);
				if (step != null) {
					a.db.prepare('UPDATE users SET totp_last = ? WHERE id = ?').run(step, user.id);
					ok = true;
				}
			} else if (code) {
				const rc = /** @type {any} */ (a.db.prepare('SELECT id FROM recovery_codes WHERE user_id = ? AND hash = ? AND used_at IS NULL').get(user.id, hashRecovery(code)));
				if (rc) {
					a.db.prepare('UPDATE recovery_codes SET used_at = ? WHERE id = ?').run(Date.now(), rc.id);
					audit(a.db, user.name, 'logowanie kodem odzyskiwania', '', 'ok');
					ok = true;
				}
			}
		}
		if (!ok) {
			a.limiter.fail(keys);
			await new Promise((r) => setTimeout(r, 400));
			return fail(400, { name, error: 'Nazwa, hasło albo kod się nie zgadzają.' });
		}
		a.limiter.reset(keys);
		const s = createSession(a.db, user.id);
		cookies.set(SESSION_COOKIE, s.token, cookieOptions(url.protocol === 'https:', s.expires));
		audit(a.db, user.name, 'logowanie', ip, 'ok');
		redirect(303, safeNext(url.searchParams.get('next')));
	}
};
