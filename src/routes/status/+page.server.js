// Public status page (PANEL_PUBLIC_STATUS=1): is the LisekMovie server up, without signing in.
// Signed-in administrators can set a short note on it (e.g. planned maintenance).
import { error, fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit, setSetting } from '#lib/server/db.js';
import { publicStatus } from '#lib/server/status.js';
import { canDo } from '#lib/roles.js';

export function load({ locals, setHeaders }) {
	const on = process.env.PANEL_PUBLIC_STATUS === '1';
	if (!on && !locals.user) error(404, 'Nie ma takiej strony');
	setHeaders({ 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' });
	return { ...publicStatus(), on, admin: canDo(locals.user?.role, 'admin') };
}

export const actions = {
	note: async ({ request, locals }) => {
		if (!locals.user || !canDo(locals.user.role, 'admin')) return fail(403, { error: 'Tylko administrator.' });
		const note = String((await request.formData()).get('note') ?? '').trim().slice(0, 300);
		setSetting(app().db, 'status_note', note);
		audit(app().db, locals.user.name, 'Komunikat na stronie statusu', note || '(usunięty)', 'ok');
		return { saved: true };
	}
};
