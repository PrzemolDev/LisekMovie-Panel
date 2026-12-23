// Take a file (?p=, can go on after a break) or folders and several files as one .zip (?z=1&p=…&p=…).
import { Readable } from 'node:stream';
import { error } from '@sveltejs/kit';
import { audit } from '#lib/server/db.js';
import { openPc } from '#lib/server/pc-gate.js';
import { explainFs } from '#lib/server/pc-files.js';
import { asDownload, sendFile } from '#lib/server/send-file.js';

export async function GET({ url, locals, params, request }) {
	const { a, user, pc } = openPc(locals, params.pc);
	const paths = url.searchParams.getAll('p');
	const signal = AbortSignal.any([request.signal, a.pcAccess.signal()]);
	const note = (/** @type {string} */ what, /** @type {string} */ r) => audit(a.db, user.name, 'Pliki: pobierz', `${pc.name()}: ${what}`.slice(0, 1500), r);
	if (!paths.length) error(400, 'Nie wybrano pliku.');
	try {
		if (paths.length === 1 && !url.searchParams.has('z')) {
			const f = await a.pcFiles.file(paths[0]);
			if (!request.headers.has('range')) note(f.path, `ok (${f.size} B)`);
			return sendFile(f, request, { 'Content-Type': 'application/octet-stream', ...asDownload(f.name) }, signal);
		}
		let left = 0;
		const z = await a.pcFiles.archive(paths, signal, () => left++);
		note(z.paths.join(' · '), 'ok (zip)');
		const body = Readable.toWeb(Readable.from((async function* () {
			yield* z.bytes;
			if (left) note(z.paths.join(' · '), `pominięte w zip: ${left} (brak dostępu)`);
		})(), { objectMode: false }));
		return new Response(/** @type {any} */ (body), { headers: { 'Content-Type': 'application/zip', ...asDownload(z.name) } });
	} catch (e) {
		if (/** @type {any} */ (e)?.status && !(e instanceof Error)) throw e;
		error(404, explainFs(e, 'Pobieranie'));
	}
}
