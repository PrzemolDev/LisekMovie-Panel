// Find files by name, in a folder and below it.
import { error, json } from '@sveltejs/kit';
import { openPc } from '#lib/server/pc-gate.js';
import { explainFs } from '#lib/server/pc-files.js';

export async function GET({ url, locals, params, request }) {
	const { a } = openPc(locals, params.pc);
	try {
		return json(await a.pcFiles.search(url.searchParams.get('dir'), url.searchParams.get('q'), AbortSignal.any([request.signal, a.pcAccess.signal()])));
	} catch (e) {
		error(400, explainFs(e, 'Szukanie'));
	}
}
