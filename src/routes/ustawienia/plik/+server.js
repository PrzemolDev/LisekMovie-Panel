import { json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { passwordProblem } from '#lib/server/auth.js';
import { checkReauth } from '#lib/server/reauth.js';

/** The file that moves the whole panel to another computer. Administrators only (roles.js), after the second check. */
export async function POST({ request, locals }) {
	const { db, backups } = app();
	const f = await request.formData();
	const pw = String(f.get('password') ?? '');
	const problem = passwordProblem(pw, locals.user?.name ?? '');
	if (problem) return json({ error: problem }, { status: 400 });
	if (pw !== String(f.get('password2') ?? '')) return json({ error: 'Hasła się różnią. Wpisz to samo hasło dwa razy.' }, { status: 400 });
	const bad = checkReauth(db, locals.user, f.get('totp'));
	if (bad) return json({ error: bad }, { status: 403 });
	const who = locals.user?.name ?? '?';
	try {
		const file = backups.exportFile(pw);
		audit(db, who, 'zapis pliku do przeniesienia panelu', '', 'ok');
		return new Response(new Uint8Array(file), {
			headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="lisekmovie-panel-${new Date().toISOString().slice(0, 10)}.lmpanel"` }
		});
	} catch (e) {
		console.error(e);
		audit(db, who, 'zapis pliku do przeniesienia panelu', '', 'błąd');
		return json({ error: 'Nie udało się przygotować pliku. Sprawdź, czy na dysku komputera z panelem jest miejsce.' }, { status: 500 });
	}
}
