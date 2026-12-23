import { fail, redirect } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { app, hasUsers } from '#lib/server/app.js';
import {
	SESSION_COOKIE, checkTotp, sameCode, cookieOptions, createSession, hashPassword, hashRecovery,
	newRecoveryCodes, newTotpSecret, passwordProblem, totpFor
} from '#lib/server/auth.js';
import { audit } from '#lib/server/db.js';
import { showOnce } from '#lib/server/setup-state.js';
import { ROLES, roleOf } from '#lib/roles.js';
import { BackupError } from '#lib/server/backups.js';
import { checkNewAccount } from '#lib/server/new-account.js';

/** Accounts being created: setup cookie -> data. Lives only in memory, 20 minutes. */
const pending = new Map();

const PENDING_COOKIE = 'lmp_setup';

/** @param {import('@sveltejs/kit').Cookies} cookies */
function current(cookies) {
	const p = pending.get(cookies.get(PENDING_COOKIE) ?? '');
	return p && Date.now() - p.at < 20 * 60 * 1000 ? p : null;
}

export async function load({ cookies, url }) {
	const p = current(cookies);
	// After the first account, this page only serves people with an invite from an administrator.
	const invited = hasUsers(app().db);
	if (invited && !p && !url.searchParams.has('zaproszenie')) redirect(303, '/login');
	if (!p) return { step: 'start', invited, code: url.searchParams.get('zaproszenie')?.slice(0, 40) ?? '' };
	const uri = totpFor(p.secret, p.name).toString();
	return { step: 'totp', invited, role: p.role ? ROLES[roleOf(p.role)].label : null, name: p.name, secret: p.secret.replace(/(.{4})/g, '$1 ').trim(), qr: await QRCode.toString(uri, { type: 'svg', margin: 1 }) };
}

export const actions = {
	start: async ({ request, cookies, url, getClientAddress }) => {
		const a = app();
		const f = await request.formData();
		const code = String(f.get('code') ?? ''), name = String(f.get('name') ?? '').trim();
		const pw = String(f.get('password') ?? ''), pw2 = String(f.get('password2') ?? '');
		const keys = ['ip:' + getClientAddress()];
		const wait = a.limiter.blocked(keys);
		if (wait) return fail(429, { name, code, error: `Za dużo nieudanych prób. Spróbuj ponownie za ${wait} min.` });
		const chk = checkNewAccount(a, code, name);
		if ('error' in chk) {
			a.limiter.fail(keys);
			return fail(400, { name, code, error: chk.error });
		}
		const invite = chk.invite;
		const problem = passwordProblem(pw, name);
		if (problem) return fail(400, { name, code, error: problem });
		if (pw !== pw2) return fail(400, { name, code, error: 'Hasła się różnią. Wpisz to samo hasło dwa razy.' });
		const id = randomBytes(24).toString('base64url');
		pending.set(id, { name, pwHash: await hashPassword(pw), secret: newTotpSecret(), at: Date.now(), inviteId: invite?.id ?? null, role: invite ? roleOf(invite.role) : 'admin' });
		cookies.set(PENDING_COOKIE, id, { ...cookieOptions(url.protocol === 'https:'), expires: new Date(Date.now() + 20 * 60 * 1000) });
		redirect(303, '/setup');
	},
	/** A new, empty panel takes over everything from the old computer's file instead of making an account. */
	importFile: async ({ request, getClientAddress }) => {
		const a = app();
		if (hasUsers(a.db)) redirect(303, '/login');
		const keys = ['ip:' + getClientAddress()];
		const wait = a.limiter.blocked(keys);
		if (wait) return fail(429, { importError: `Za dużo nieudanych prób. Spróbuj ponownie za ${wait} min.` });
		const f = await request.formData();
		const setupCode = a.getSetupCode();
		if (!setupCode || !sameCode(String(f.get('code') ?? ''), setupCode)) {
			a.limiter.fail(keys);
			return fail(400, { importError: 'Zły kod pierwszego uruchomienia. Znajdziesz go w oknie, w którym działa panel, albo w pliku data/KOD-PIERWSZEGO-URUCHOMIENIA.txt.' });
		}
		const file = f.get('file');
		if (!(file instanceof File) || !file.size) return fail(400, { importError: 'Wybierz plik zapisany na starym komputerze.' });
		try {
			const r = a.backups.importFile(Buffer.from(await file.arrayBuffer()), String(f.get('filePassword') ?? ''), 'pierwsze uruchomienie');
			a.setupDone();
			return { imported: r.how, byHand: r.byHand };
		} catch (e) {
			if (!(e instanceof BackupError)) console.error(e);
			a.limiter.fail(keys);
			return fail(400, { importError: e instanceof BackupError ? e.message : 'Nie udało się wczytać pliku. Szczegóły są w oknie, w którym działa panel.' });
		}
	},
	confirm: async ({ request, cookies, url }) => {
		const a = app();
		const p = current(cookies);
		if (!p) return fail(400, { error: 'Kreator wygasł. Zacznij od nowa.' });
		if (!p.inviteId && hasUsers(a.db)) redirect(303, '/login');
		const code = String((await request.formData()).get('totp') ?? '');
		const step = checkTotp(p.secret, p.name, code, 0);
		if (step == null) return fail(400, { error: 'Kod się nie zgadza. Sprawdź, czy zegar w telefonie jest ustawiony automatycznie, i wpisz aktualny kod (zmienia się co 30 sekund).' });

		const codes = newRecoveryCodes();
		if (a.db.prepare('SELECT 1 FROM users WHERE name = ?').get(p.name)) return fail(400, { error: 'Ta nazwa jest już zajęta. Zacznij od nowa z inną.' });
		// The invite is spent in the same step as the account is made: a code works only once.
		if (p.inviteId && !a.db.prepare('UPDATE invites SET used_at = ?, used_by = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?').run(Date.now(), p.name, p.inviteId, Date.now()).changes) {
			return fail(400, { error: 'To zaproszenie zostało już użyte albo wygasło. Poproś administratora o nowe.' });
		}
		const res = a.db.prepare('INSERT INTO users (name, pw_hash, totp_secret, totp_last, created_at, role) VALUES (?, ?, ?, ?, ?, ?)').run(p.name, p.pwHash, p.secret, step, Date.now(), p.role);
		const userId = Number(res.lastInsertRowid);
		const ins = a.db.prepare('INSERT INTO recovery_codes (user_id, hash) VALUES (?, ?)');
		for (const c of codes) ins.run(userId, hashRecovery(c));
		audit(a.db, p.name, 'konto utworzone', `${p.name} (${ROLES[roleOf(p.role)].label})`, p.inviteId ? 'ok, z zaproszenia' : 'ok');

		pending.delete(cookies.get(PENDING_COOKIE));
		cookies.delete(PENDING_COOKIE, { path: '/' });
		a.setupDone();
		const s = createSession(a.db, userId);
		cookies.set(SESSION_COOKIE, s.token, cookieOptions(url.protocol === 'https:', s.expires));
		showOnce.set(userId, codes);
		redirect(303, '/setup/kody');
	}
};
