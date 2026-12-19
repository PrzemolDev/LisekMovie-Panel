// A recorded terminal session as plain text. Administrator only, audit-logged.
import { error } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { canDo } from '#lib/roles.js';

export function GET({ locals, url }) {
	if (!locals.user || !canDo(locals.user.role, 'admin')) error(403, 'Tylko administrator.');
	const f = String(url.searchParams.get('f') ?? '');
	const text = app().terminals.recording(f);
	if (text == null) error(404, 'Nie ma takiego zapisu.');
	audit(app().db, locals.user.name, 'Terminal: pobrano zapis', f, 'ok');
	return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="${f.replace(/\.jsonl$/, '.txt')}"` } });
}
