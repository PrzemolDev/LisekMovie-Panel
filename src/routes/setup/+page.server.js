import { fail, redirect } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { app, hasUsers } from '#lib/server/app.js';
import {
	SESSION_COOKIE, checkTotp, cookieOptions, createSession, hashPassword, hashRecovery,
	newRecoveryCodes, newTotpSecret, passwordProblem, sameCode, totpFor
} from '#lib/server/auth.js';
import { audit } from '#lib/server/db.js';
import { showOnce } from '#lib/server/setup-state.js';

/** Accounts being created: setup cookie -> data. Lives only in memory, 20 minutes. */
const pending = new Map();

const PENDING_COOKIE = 'lmp_setup';

/** @param {import('@sveltejs/kit').Cookies} cookies */
function current(cookies) {
	const p = pending.get(cookies.get(PENDING_COOKIE) ?? '');
	return p && Date.now() - p.at < 20 * 60 * 1000 ? p : null;
}

export async function load({ cookies }) {
	if (hasUsers(app().db)) redirect(303, '/login');
	const p = current(cookies);
	if (!p) return { step: 'start' };
	const uri = totpFor(p.secret, p.name).toString();
	return { step: 'totp', name: p.name, secret: p.secret.replace(/(.{4})/g, '$1 ').trim(), qr: await QRCode.toString(uri, { type: 'svg', margin: 1 }) };
}

export const actions = {
	start: async ({ request, cookies, url }) => {
		const a = app();
		if (hasUsers(a.db)) redirect(303, '/login');
		const f = await request.formData();
		const code = String(f.get('code') ?? ''), name = String(f.get('name') ?? '').trim();
		const pw = String(f.get('password') ?? ''), pw2 = String(f.get('password2') ?? '');
		const setupCode = a.getSetupCode();
		if (!setupCode || !sameCode(code, setupCode)) return fail(400, { name, error: 'Zły kod pierwszego uruchomienia. Znajdziesz go w oknie, w którym działa panel, albo w pliku data/KOD-PIERWSZEGO-URUCHOMIENIA.txt.' });
		if (!/^[\p{L}\d._-]{2,32}$/u.test(name)) return fail(400, { name, error: 'Nazwa użytkownika: 2–32 znaki, litery, cyfry, kropka, myślnik lub podkreślnik.' });
		const problem = passwordProblem(pw, name);
		if (problem) return fail(400, { name, error: problem });
		if (pw !== pw2) return fail(400, { name, error: 'Hasła się różnią. Wpisz to samo hasło dwa razy.' });
		const id = randomBytes(24).toString('base64url');
		pending.set(id, { name, pwHash: await hashPassword(pw), secret: newTotpSecret(), at: Date.now() });
		cookies.set(PENDING_COOKIE, id, { ...cookieOptions(url.protocol === 'https:'), expires: new Date(Date.now() + 20 * 60 * 1000) });
		redirect(303, '/setup');
	},
	confirm: async ({ request, cookies, url }) => {
		const a = app();
		if (hasUsers(a.db)) redirect(303, '/login');
		const p = current(cookies);
		if (!p) return fail(400, { error: 'Kreator wygasł. Zacznij od nowa.' });
		const code = String((await request.formData()).get('totp') ?? '');
		const step = checkTotp(p.secret, p.name, code, 0);
		if (step == null) return fail(400, { error: 'Kod się nie zgadza. Sprawdź, czy zegar w telefonie jest ustawiony automatycznie, i wpisz aktualny kod (zmienia się co 30 sekund).' });

		const codes = newRecoveryCodes();
		const res = a.db.prepare('INSERT INTO users (name, pw_hash, totp_secret, totp_last, created_at) VALUES (?, ?, ?, ?, ?)').run(p.name, p.pwHash, p.secret, step, Date.now());
		const userId = Number(res.lastInsertRowid);
		const ins = a.db.prepare('INSERT INTO recovery_codes (user_id, hash) VALUES (?, ?)');
		for (const c of codes) ins.run(userId, hashRecovery(c));
		audit(a.db, p.name, 'konto utworzone', p.name, 'ok');

		pending.delete(cookies.get(PENDING_COOKIE));
		cookies.delete(PENDING_COOKIE, { path: '/' });
		a.setupDone();
		const s = createSession(a.db, userId);
		cookies.set(SESSION_COOKIE, s.token, cookieOptions(url.protocol === 'https:', s.expires));
		showOnce.set(userId, codes);
		redirect(303, '/setup/kody');
	}
};
