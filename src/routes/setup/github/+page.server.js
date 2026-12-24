// Last step of the first run: the GitHub token. Pages under /setup are open to people without an account, so this
// one checks by itself who is asking. It only gives a token to a panel that has none; changing one is in Settings.
import { error, fail, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { canDo } from '#lib/roles.js';
import { saveToken, testToken, tokenFields } from '#lib/server/token-check.js';

export function load({ locals }) {
	if (!locals.user) redirect(303, '/login');
	const a = app();
	if (!canDo(locals.user.role, 'admin') || a.tokenStore.blocked('read')) redirect(303, '/');
	const u = /** @type {any} */ (a.db.prepare('SELECT pw_hash FROM users WHERE id = ?').get(locals.user.id));
	// Somebody who signs in only with a passkey should add a second one next.
	return { has: a.gh.hasToken, next: u?.pw_hash ? '/' : '/ustawienia?zakladka=konto#konto' };
}

/** @param {App.Locals} locals */
function guard(locals) {
	if (!locals.user || !canDo(locals.user.role, 'admin')) error(403, 'Tylko administrator.');
	const a = app();
	if (a.gh.hasToken) error(409, 'Panel ma już token. Zmienisz go w Ustawieniach.');
	return { a, user: locals.user };
}

export const actions = {
	tokenTest: async ({ request, locals }) => {
		const { a } = guard(locals);
		const r = await testToken(a, 'read', tokenFields(await request.formData()).token);
		return r.ok ? { token: r } : fail(400, { token: r });
	},
	token: async ({ request, locals }) => {
		const { a, user } = guard(locals);
		const r = await saveToken(a, user.name, 'read', tokenFields(await request.formData()).token);
		return r.ok ? { token: r } : fail(400, { token: r });
	}
};
