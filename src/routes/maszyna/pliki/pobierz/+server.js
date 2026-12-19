// Download one file from an allowed folder, streamed from the machine (operator; database backups: administrator).
import { error } from '@sveltejs/kit';
import { Readable } from 'node:stream';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { pathArg } from '#lib/server/host.js';
import { cleanPath, fsRoots, rootOf } from '#lib/server/files.js';
import { canDo } from '#lib/roles.js';

export async function GET({ url, locals }) {
	if (!locals.user) error(401, 'Zaloguj się');
	const path = cleanPath(url.searchParams.get('p'));
	if (!path) error(400, 'Zła ścieżka');
	const { host, db } = app();
	const root = rootOf((await fsRoots()).roots, path);
	if (!root) error(404, 'Poza dozwolonymi folderami');
	const need = root.kind === 'backup' ? 'admin' : 'operator';
	if (!canDo(locals.user.role, need)) error(403, need === 'admin' ? 'Kopie bazy pobiera tylko administrator.' : 'Pobieranie wymaga roli Operator.');
	const p = host.stream(`fs-get ${pathArg(path)}`);
	const out = /** @type {import('node:stream').Readable} */ (p.stdout);
	// The first bytes tell a file from the agent's refusal ({"ok":false,...} and nothing else).
	const first = await new Promise((resolve) => {
		out.once('readable', () => resolve(out.read() ?? Buffer.alloc(0)));
		p.once('close', () => resolve(Buffer.alloc(0)));
	});
	const head = /** @type {Buffer} */ (first);
	if (head.length < 400 && /^\{"ok":false/.test(head.toString('utf8'))) {
		p.kill();
		error(404, JSON.parse(head.toString('utf8').trim()).message ?? 'Nie znaleziono');
	}
	audit(db, locals.user.name, 'Pobierz plik z maszyny', path, 'ok');
	const name = path.split('/').pop() || 'plik';
	const body = Readable.toWeb(Readable.from((async function* () {
		if (head.length) yield head;
		for await (const c of out) yield c;
	})()));
	return new Response(/** @type {ReadableStream} */ (body), {
		headers: {
			'Content-Type': 'application/octet-stream',
			'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
			'Cache-Control': 'no-store',
			'X-Content-Type-Options': 'nosniff'
		}
	});
}
