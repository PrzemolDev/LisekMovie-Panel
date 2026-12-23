// The audit log (with the page's filters) as a CSV file for a spreadsheet. The export itself is logged.
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { auditFilter, csvCell } from '#lib/server/auditlog.js';

export function GET({ url, locals }) {
	const { db } = app();
	const f = auditFilter(url.searchParams, locals.user?.role === 'admin');
	const rows = /** @type {any[]} */ (db.prepare(`SELECT at, user, action, target, result FROM audit ${f.sql} ORDER BY id DESC LIMIT 100000`).all(...f.args));
	audit(db, locals.user?.name ?? '?', 'Eksport dziennika zdarzeń', `${rows.length} wpisów`, 'ok');
	const lines = [['Kiedy', 'Kto', 'Co', 'Czego dotyczy', 'Wynik'].join(';')];
	for (const r of rows) lines.push([new Date(r.at).toISOString(), r.user, r.action, r.target, r.result].map(csvCell).join(';'));
	const day = new Date().toISOString().slice(0, 10);
	// BOM: Excel then reads Polish letters right.
	return new Response('\ufeff' + lines.join('\r\n') + '\r\n', {
		headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="dziennik-panelu-${day}.csv"` }
	});
}
