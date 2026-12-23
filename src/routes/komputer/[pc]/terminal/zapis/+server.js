// A recorded session of this computer's terminal as plain text.
import { error } from '@sveltejs/kit';
import { audit } from '#lib/server/db.js';
import { openPc } from '#lib/server/pc-gate.js';

export function GET({ locals, url, params }) {
	const { a, user } = openPc(locals, params.pc);
	const f = String(url.searchParams.get('f') ?? '');
	const text = a.pcTerminals.recording(f);
	if (text == null) error(404, 'Nie ma takiego zapisu.');
	audit(a.db, user.name, 'Terminal: pobrano zapis', f, 'ok');
	return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="${f.replace(/\.jsonl$/, '.txt')}"` } });
}
