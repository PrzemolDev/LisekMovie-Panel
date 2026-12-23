// Show a file in the browser: pictures, sound and films it can play itself, and text (the end of a long log).
import { open } from 'node:fs/promises';
import { error } from '@sveltejs/kit';
import { openPc } from '#lib/server/pc-gate.js';
import { explainFs } from '#lib/server/pc-files.js';
import { VIEW_HEADERS } from '#lib/server/file-view.js';
import { sendFile } from '#lib/server/send-file.js';
import { AUDIO, IMAGE, VIDEO, ext } from '#lib/file-kinds.js';

const MOST = 512 * 1024;

/** Windows writes text in several ways: UTF-8, UTF-16 (old PowerShell logs) and the old Polish encoding. @param {Buffer} b @param {boolean} wide */
function decode(b, wide) {
	if (wide) return new TextDecoder('utf-16le').decode(b);
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(b);
	} catch {
		return new TextDecoder('windows-1250').decode(b);
	}
}

export async function GET({ url, locals, params, request }) {
	const { a } = openPc(locals, params.pc);
	let f;
	try {
		f = await a.pcFiles.file(url.searchParams.get('p'));
	} catch (e) {
		error(404, explainFs(e, 'Podgląd'));
	}
	const e = ext(f.name), type = IMAGE[e] ?? AUDIO[e] ?? VIDEO[e];
	if (type) return sendFile(f, request, { ...VIEW_HEADERS, 'Content-Type': type }, a.pcAccess.signal());
	const h = await open(f.path).catch((x) => error(403, explainFs(x, 'Podgląd')));
	try {
		const start = Buffer.alloc(2);
		await h.read(start, 0, 2, 0);
		const wide = start[0] === 0xff && start[1] === 0xfe;
		// The newest lines of a log are at its end.
		let from = Math.max(0, f.size - MOST);
		if (wide) from -= from % 2;
		const b = Buffer.alloc(Math.min(MOST + 1, f.size - from));
		const { bytesRead } = await h.read(b, 0, b.length, from);
		let part = b.subarray(0, bytesRead);
		if (!wide && part.subarray(0, 4096).includes(0)) error(415, 'Tego rodzaju pliku przeglądarka nie pokaże. Możesz go pobrać.');
		if (from && !wide) part = part.subarray(part.indexOf(10) + 1);
		return new Response(decode(part, wide), { headers: { ...VIEW_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'X-Cut': from ? '1' : '0' } });
	} finally {
		await h.close();
	}
}
