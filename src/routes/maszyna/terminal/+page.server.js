// Etap 4: terminal. Off by default (PANEL_TERMINAL=1 + `npm run host-setup -- --terminal`), advanced mode,
// administrator only, opened with the password and a 2FA code or a passkey, time-limited, recorded.
// An account without a password (passkeys only) opens it with the passkey alone: a passkey checks the device
// and the person (PIN, fingerprint, face), so it counts as two factors, like at sign-in.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { verifyPassword } from '#lib/server/auth.js';
import { checkReauth } from '#lib/server/reauth.js';
import { canDo } from '#lib/roles.js';
import { machineRead } from '#lib/server/machine.js';

/** Names of containers for the hints; without Docker or the root helper there are none. */
const containers = () =>
	machineRead('docker-list', { ttlMs: 60000 }).then(
		(l) => (l.containers ?? []).flatMap((/** @type {string} */ x) => {
			try {
				return [String(JSON.parse(x).Names)];
			} catch {
				return [];
			}
		}),
		() => []
	);

export function load({ locals }) {
	const { terminals, actionsEnabled, host } = app();
	const admin = canDo(locals.user?.role, 'admin');
	const u = /** @type {any} */ (locals.user ? app().db.prepare('SELECT pw_hash FROM users WHERE id = ?').get(locals.user.id) : null);
	const s = admin && locals.user ? terminals.forUser(locals.user.id) : null;
	return {
		term: terminals.ready(),
		actionsEnabled,
		admin,
		hasPassword: !!u?.pw_hash,
		advanced: locals.mode === 'advanced',
		session: s ? { id: s.id, ends: s.ends, started: s.started } : null,
		containers: s ? containers() : null,
		recordings: admin ? terminals.recordings() : [],
		unit: String(host.get().status?.service?.name ?? '').replace(/\.service$/, '')
	};
}

export const actions = {
	unlock: async ({ request, locals, getClientAddress }) => {
		const a = app();
		const user = locals.user;
		if (!user || !canDo(user.role, 'admin')) return fail(403, { error: 'Terminal jest tylko dla administratora.' });
		const t = a.terminals.ready();
		if (!t.enabled || !t.key || !t.configured || !a.actionsEnabled) return fail(400, { error: 'Terminal jest wyłączony.' });
		if (locals.mode !== 'advanced') return fail(400, { error: 'Terminal działa tylko w trybie zaawansowanym.' });
		const f = await request.formData();
		const keys = ['ip:' + getClientAddress(), 'user:' + user.name.toLowerCase()];
		const wait = a.limiter.blocked(keys);
		if (wait) return fail(429, { error: `Za dużo nieudanych prób. Spróbuj ponownie za ${wait} min.` });
		const row = /** @type {any} */ (a.db.prepare('SELECT pw_hash FROM users WHERE id = ?').get(user.id));
		const code = String(f.get('totp') ?? '');
		// Without a password checkReauth accepts only a passkey: such an account has no 2FA code either.
		const pwOk = row && (row.pw_hash ? await verifyPassword(String(f.get('password') ?? ''), row.pw_hash) : code.startsWith('pk:'));
		if (!pwOk || checkReauth(a.db, user, code)) {
			a.limiter.fail(keys);
			audit(a.db, user.name, 'Terminal: start', a.host.config.name || a.host.config.target, 'odrzucone: złe hasło, kod 2FA albo klucz dostępu');
			await new Promise((r) => setTimeout(r, 400));
			return fail(400, { error: row?.pw_hash ? 'Hasło albo potwierdzenie (kod lub klucz dostępu) się nie zgadza. Spróbuj jeszcze raz.' : 'Potwierdzenie kluczem dostępu wygasło. Spróbuj jeszcze raz.' });
		}
		a.limiter.reset(keys);
		const s = a.terminals.open(user, Number(f.get('cols')) || 100, Number(f.get('rows')) || 30);
		return { opened: s.id };
	},
	close: async ({ locals }) => {
		const a = app();
		const s = locals.user ? a.terminals.forUser(locals.user.id) : null;
		if (s) a.terminals.close(s, 'zamknięte w panelu');
		return { closed: true };
	}
};
