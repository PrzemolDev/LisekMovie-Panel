// The folder "Do dodania": GET says what waits there; POST { look: true } looks now, { place: [...] } puts files in
// their places (in the background), { auto: true|false } lets sure ones in without asking (administrator).
import { error, json } from '@sveltejs/kit';
import { actionsOff, app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { canDo } from '#lib/roles.js';
import { fsRoots } from '#lib/server/files.js';

export function GET({ locals }) {
	if (!locals.user) error(401, 'Zaloguj się');
	return json(app().inbox.get());
}

export async function POST({ request, locals }) {
	if (!canDo(locals.user?.role, 'operator') || !locals.user) error(403, 'Ta akcja wymaga roli Operator.');
	const { inbox, db, actionsEnabled } = app(), b = await request.json().catch(() => ({}));
	if (b.look) { await inbox.look(); return json(inbox.get()); }
	if (!actionsEnabled) return json({ ok: false, message: actionsOff() });
	if (typeof b.auto === 'boolean') {
		if (!canDo(locals.user.role, 'admin')) return json({ ok: false, message: 'To ustawienie zmienia tylko administrator.' });
		inbox.setAuto(b.auto);
		audit(db, locals.user.name, 'Automatyczne dodawanie', '', b.auto ? 'włączone' : 'wyłączone');
		return json({ ok: true });
	}
	const { roots } = await fsRoots(), list = Array.isArray(b.place) ? b.place.map((/** @type {any} */ f) => inbox.check(f, roots)) : [];
	if (!list.length || list.length > 2000 || list.includes(null)) return json({ ok: false, message: 'Zła lista plików. Odśwież stronę i spróbuj jeszcze raz.' });
	if (inbox.get().moving) return json({ ok: false, message: 'Panel jeszcze układa poprzednie pliki. Poczekaj chwilę.' });
	inbox.place(/** @type {any} */ (list), locals.user.name).catch((e) => console.error('[inbox]', e.message));
	return json({ ok: true });
}
