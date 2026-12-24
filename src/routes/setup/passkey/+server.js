// Create an account with a passkey instead of a password and a 2FA code (first run or with an invite).
// Step 1 { op: "options", code, name }: the same checks as the password form, then WebAuthn options.
// Step 2 { op: "verify", response }: check the new passkey, spend the invite, make the account, sign in.
import { error, json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { signIn } from '#lib/server/sessions.js';
import { checkNewAccount } from '#lib/server/new-account.js';
import { deviceLabel, finishRegistration, registrationOptions } from '#lib/server/passkeys.js';
import { needsToken } from '#lib/server/token-check.js';
import { ROLES, roleOf } from '#lib/roles.js';

export async function POST({ request, cookies, url, getClientAddress }) {
	const a = app();
	const body = await request.json().catch(() => null);
	if (!body) error(400);
	const ip = getClientAddress();
	const keys = ['ip:' + ip];
	const wait = a.limiter.blocked(keys);
	if (wait) return json({ error: `Za dużo nieudanych prób. Spróbuj ponownie za ${wait} min.` }, { status: 429 });

	if (body.op === 'options') {
		const code = String(body.code ?? ''), name = String(body.name ?? '').trim();
		const chk = checkNewAccount(a, code, name);
		if ('error' in chk) {
			a.limiter.fail(keys);
			return json({ error: chk.error }, { status: 400 });
		}
		const options = await registrationOptions({
			db: a.db, cookies, url, userId: null, userName: name, purpose: 'setup',
			data: { name, code, inviteId: chk.invite?.id ?? null, role: chk.invite ? roleOf(chk.invite.role) : 'admin' }
		});
		return json({ options });
	}

	if (body.op === 'verify') {
		/** @type {string|null} */
		let problem = null;
		const res = await finishRegistration({
			db: a.db, cookies, url, response: body.response, purpose: 'setup', name: deviceLabel(request.headers.get('user-agent') ?? ''),
			makeUser: (d) => {
				// Checked again: the invite or the name could have been taken while the browser asked for the passkey.
				const chk = checkNewAccount(a, d.code, d.name);
				if ('error' in chk) throw (problem = chk.error);
				if (d.inviteId && !a.db.prepare('UPDATE invites SET used_at = ?, used_by = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?').run(Date.now(), d.name, d.inviteId, Date.now()).changes) {
					throw (problem = 'To zaproszenie zostało już użyte albo wygasło. Poproś administratora o nowe.');
				}
				// No password and no 2FA secret: this account signs in only with its passkeys.
				const r = a.db.prepare("INSERT INTO users (name, pw_hash, totp_secret, totp_last, created_at, role) VALUES (?, '', '', 0, ?, ?)").run(d.name, Date.now(), d.role);
				return Number(r.lastInsertRowid);
			}
		}).catch((e) => ({ ok: /** @type {const} */ (false), error: problem ?? String(e?.message ?? e) }));
		if (!res.ok) {
			a.limiter.fail(keys);
			return json({ error: res.error }, { status: 400 });
		}
		const firstRun = !res.data.inviteId;
		audit(a.db, res.data.name, 'konto utworzone', `${res.data.name} (${ROLES[roleOf(res.data.role)].label})`, firstRun ? 'ok, klucz dostępu' : 'ok, z zaproszenia, klucz dostępu');
		if (firstRun) a.setupDone();
		signIn(a, { id: res.userId, name: res.data.name }, { cookies, url, request, ip: getClientAddress() });
		return json({ ok: true, next: needsToken(a, { role: roleOf(res.data.role) }) ? '/setup/github' : '/ustawienia?zakladka=konto#konto' });
	}
	error(400);
}
