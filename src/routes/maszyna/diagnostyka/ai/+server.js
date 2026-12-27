// The report for an AI assistant: ?format=md|json, ?tytuly=1 with titles of problems, ?dziennik=1 with the end of the
// server's log, ?pobierz=1 as a file. Nothing is sent anywhere: the person reads it first and decides.
import { error } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { runChecks } from '#lib/server/diagnose.js';
import { fsRoots } from '#lib/server/files.js';
import { devices, health, space } from '#lib/server/library.js';
import { machineRead } from '#lib/server/machine.js';
import { buildReport, canWatch, scrubAll, timeline, toMarkdown } from '#lib/server/report.js';
import { canDo } from '#lib/roles.js';

export async function GET({ url, locals }) {
	if (!locals.user) error(401, 'Zaloguj się');
	if (!canDo(locals.user.role, 'operator')) error(403, 'Raport mogą pobrać operator i administrator.');
	const { host, db, updater } = app();
	if (!host.config.configured) error(404, 'Maszyna nie jest podłączona.');
	const on = (/** @type {string} */ k) => url.searchParams.get(k) === '1', json = url.searchParams.get('format') === 'json';
	const st = host.get().status, root = !!st?.rootHelper, full = root && (st?.agent ?? 0) >= 13;
	const soft = (/** @type {Promise<any>} */ p) => p.catch(() => null);
	const [checks, folders, library, dev, sp, log] = await Promise.all([runChecks({ fresh: false }), root ? fsRoots() : null, full ? soft(health()) : null, full ? soft(devices()) : null, full ? soft(space()) : null, on('dziennik') ? machineRead('logs', { ttlMs: 20000 }) : null]);
	const media = folders && !folders.error ? folders.roots.filter((/** @type {any} */ r) => r.kind === 'media') : null;
	const report = buildReport({ version: updater.get().version, status: st, checks, watch: canWatch(checks, media), moments: timeline(db, { days: 7 }), library, devices: dev, disks: sp?.disks, log: log?.text ?? null, titles: on('tytuly') });
	const hostOf = (/** @type {string|undefined} */ u) => { try { return u ? new URL(u).hostname : ''; } catch { return ''; } };
	const [user = '', address = ''] = String(host.config.target ?? '').split('@');
	const names = [.../** @type {any[]} */ (db.prepare('SELECT name, github_login FROM users').all()).flatMap((u) => [u.name, u.github_login]), host.config.name, st?.hostname, user === 'root' ? '' : user, address, hostOf(process.env.LISEK_SERVER_URL?.trim()), hostOf(process.env.ORIGIN)].map((x) => String(x ?? ''));
	const clean = scrubAll(report, names), body = json ? JSON.stringify(clean, null, 2) : toMarkdown(clean);
	if (on('pobierz')) audit(db, locals.user.name, 'Pobierz raport dla AI', json ? 'JSON' : 'Markdown', 'ok');
	return new Response(body, { headers: { 'Content-Type': `${json ? 'application/json' : 'text/plain'}; charset=utf-8`, 'Cache-Control': 'no-store', ...(on('pobierz') ? { 'Content-Disposition': `attachment; filename="lisek-raport-ai-${new Date().toISOString().slice(0, 10)}.${json ? 'json' : 'md'}"` } : {}) } });
}
