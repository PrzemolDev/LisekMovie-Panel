// Second check before dangerous actions: the signed-in user types a current 2FA code again, or confirms with
// one of their passkeys (the browser then puts a one-time "pk:…" token in the same field).
import { checkTotp, createLimiter } from './auth.js';
import { useReauthToken } from './passkeys.js';

/** Wrong codes per account: without a limit, someone with a stolen session could try them all. */
const limiter = createLimiter();

/**
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{id: number, name: string}|null|undefined} user
 * @param {FormDataEntryValue|null} code
 * @returns {string|null} an error for the page, or null when the code is right
 */
export function checkReauth(db, user, code) {
	if (!user) return 'Zaloguj się ponownie.';
	const row = /** @type {any} */ (db.prepare('SELECT totp_secret, totp_last FROM users WHERE id = ?').get(user.id));
	if (!row) return 'Zaloguj się ponownie.';
	const c = String(code ?? '');
	if (c.startsWith('pk:')) return useReauthToken(c, user.id) ? null : 'Potwierdzenie kluczem dostępu wygasło. Spróbuj jeszcze raz.';
	if (!row.totp_secret) return 'To konto nie ma kodu 2FA. Potwierdź kluczem dostępu (przycisk „Potwierdź kluczem”).';
	const keys = ['reauth:' + user.id];
	const wait = limiter.blocked(keys);
	if (wait) return `Za dużo złych kodów 2FA. Spróbuj ponownie za ${wait} min.`;
	const step = checkTotp(row.totp_secret, user.name, c, row.totp_last);
	if (step == null) {
		limiter.fail(keys);
		return 'Zły albo już użyty kod z aplikacji 2FA. Wpisz nowy kod (zmienia się co 30 sekund).';
	}
	limiter.reset(keys);
	db.prepare('UPDATE users SET totp_last = ? WHERE id = ?').run(step, user.id);
	return null;
}
