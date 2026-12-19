// Second check before dangerous actions: the signed-in user types a current 2FA code again.
import { checkTotp } from './auth.js';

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
	const step = checkTotp(row.totp_secret, user.name, String(code ?? ''), row.totp_last);
	if (step == null) return 'Zły albo już użyty kod z aplikacji 2FA. Wpisz nowy kod (zmienia się co 30 sekund).';
	db.prepare('UPDATE users SET totp_last = ? WHERE id = ?').run(step, user.id);
	return null;
}
