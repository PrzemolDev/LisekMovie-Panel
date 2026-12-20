// Checks shared by every way of creating an account (password + 2FA, or a passkey).
import { hasUsers } from './app.js';
import { hashInvite, sameCode } from './auth.js';

/** An unused, unexpired invite for this code. @param {any} db @param {string} code */
export const inviteFor = (db, code) =>
	/** @type {any} */ (db.prepare('SELECT * FROM invites WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?').get(hashInvite(code), Date.now())) ?? null;

/**
 * The checks every new account passes, with a password or a passkey: a right invite (or first-run code) and a
 * free, valid name. @param {any} a @param {string} code @param {string} name
 * @returns {{ error: string } | { invite: any }}
 */
export function checkNewAccount(a, code, name) {
	/** @type {any} */
	let invite = null;
	if (hasUsers(a.db)) {
		invite = inviteFor(a.db, code);
		if (!invite) return { error: 'Ten kod zaproszenia jest zły, już użyty albo wygasł. Poproś administratora panelu o nowy.' };
	} else {
		const setupCode = a.getSetupCode();
		if (!setupCode || !sameCode(code, setupCode)) return { error: 'Zły kod pierwszego uruchomienia. Znajdziesz go w oknie, w którym działa panel, albo w pliku data/KOD-PIERWSZEGO-URUCHOMIENIA.txt.' };
	}
	if (!/^[\p{L}\d._-]{2,32}$/u.test(name)) return { error: 'Nazwa użytkownika: 2–32 znaki, litery, cyfry, kropka, myślnik lub podkreślnik.' };
	if (a.db.prepare('SELECT 1 FROM users WHERE name = ?').get(name)) return { error: 'Ta nazwa jest już zajęta. Wybierz inną.' };
	return { invite };
}

