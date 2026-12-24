// Names in a folder, for the folder picker and for "this film is already there".
import { error, json } from '@sveltejs/kit';
import { machineRead } from '#lib/server/machine.js';
import { pathArg } from '#lib/server/host.js';
import { cleanPath, fsRoots, rootOf } from '#lib/server/files.js';

export async function GET({ url, locals }) {
	if (!locals.user) error(401, 'Zaloguj się');
	const p = cleanPath(url.searchParams.get('p'));
	if (!p || !rootOf((await fsRoots()).roots, p)) error(400, 'Zła ścieżka');
	const r = await machineRead(`fs-ls ${pathArg(p)}`, { ttlMs: 5000 });
	if (r.error) return json({ error: r.error, entries: [] });
	return json({ canRead: r.serverRead !== false, cut: !!r.truncated, entries: (r.entries ?? []).map((/** @type {string} */ l) => { const [t, size, , , , ...n] = l.split('\t'); return { dir: t === 'd', size: Number(size), name: n.join('\t') }; }) });
}
