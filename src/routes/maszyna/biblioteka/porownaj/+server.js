// Are two files the same? The machine compares their sizes and three samples; it changes nothing.
import { error, json } from '@sveltejs/kit';
import { cleanPath, fsRoots, rootOf } from '#lib/server/files.js';
import { pathArg } from '#lib/server/host.js';
import { machineRead } from '#lib/server/machine.js';

export async function GET({ url, locals }) {
	if (!locals.user) error(401, 'Zaloguj się');
	const [a, b] = ['a', 'b'].map((k) => cleanPath(url.searchParams.get(k))), { roots } = await fsRoots();
	if (!a || !b || [a, b].some((p) => rootOf(roots, p)?.kind !== 'media')) error(400, 'Zła ścieżka');
	return json(await machineRead(`fs-same ${pathArg(a)} ${pathArg(b)}`, { timeoutMs: 120000, ttlMs: 5 * 60000 }));
}
