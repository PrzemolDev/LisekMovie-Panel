// The folders in a folder, for choosing where to move something.
import { error, json } from '@sveltejs/kit';
import { openPc } from '#lib/server/pc-gate.js';
import { explainFs } from '#lib/server/pc-files.js';

export async function GET({ url, locals, params }) {
	const { a } = openPc(locals, params.pc);
	try {
		const l = await a.pcFiles.list(url.searchParams.get('p'));
		return json({ path: l.path, parent: l.parent, dirs: l.rows.filter((r) => r.dir && !r.hidden && !r.locked).map((r) => r.name).sort((x, y) => x.localeCompare(y, 'pl', { numeric: true })) });
	} catch (e) {
		error(400, explainFs(e, 'Otwarcie folderu'));
	}
}
