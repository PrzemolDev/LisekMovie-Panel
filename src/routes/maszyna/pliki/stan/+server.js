// Does the LisekMovie server already show an uploaded film? Its entries for a path and the library's last scan.
import { error, json } from '@sveltejs/kit';
import { machineRead } from '#lib/server/machine.js';
import { pathArg } from '#lib/server/host.js';
import { cleanPath, fsRoots, rootOf } from '#lib/server/files.js';

export async function GET({ url, locals }) {
	if (!locals.user) error(401, 'Zaloguj się');
	const p = cleanPath(url.searchParams.get('p'));
	const root = p ? rootOf((await fsRoots()).roots, p) : null;
	if (!p || root?.kind !== 'media') error(400, 'Zła ścieżka');
	const [has, scans] = await Promise.all([machineRead(`lib-has ${pathArg(p)}`, { ttlMs: 2000 }), machineRead('lib-scans', { ttlMs: 2000 })]);
	const job = (scans.jobs ?? []).find((/** @type {any} */ j) => j.library === root.label);
	return json({ title: has.items?.[0]?.title ?? null, unknown: !!has.error, scan: job ? { status: job.status, phase: job.phase, created: job.created, error: job.error } : null });
}
