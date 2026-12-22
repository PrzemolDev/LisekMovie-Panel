// A file for the browser to show: pictures, sound and films it can play itself (with ranges, so seeking works),
// text up to 512 KB, and subtitles as WebVTT (?vtt=1&t=seconds). Operator.
import { error } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { pathArg } from '#lib/server/host.js';
import { VIEW_HEADERS, openBytes, parseRange, viewable } from '#lib/server/file-view.js';
import { AUDIO, IMAGE, VIDEO, ext, kindOf, toVtt } from '#lib/file-kinds.js';

/** Polish subtitles are often in the old Windows encoding. @param {Buffer} b */
function decode(b) {
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(b);
	} catch {
		return new TextDecoder('windows-1250').decode(b);
	}
}

export async function GET({ url, request, locals }) {
	const path = await viewable(url, locals);
	const name = path.split('/').pop() ?? '', kind = kindOf(name), e = ext(name), arg = pathArg(path);
	if (kind === 'other') error(415, 'Tego rodzaju pliku przeglądarka nie pokaże. Możesz go pobrać.');
	if (kind === 'text') {
		const { body } = await openBytes(`fs-read ${arg} 0 ${512 * 1024}`);
		const raw = Buffer.from(await new Response(body).arrayBuffer());
		// A cut-off last character would make the whole text look like the old encoding.
		const text = decode(raw.length === 512 * 1024 ? raw.subarray(0, raw.lastIndexOf(10) + 1 || raw.length) : raw);
		const vtt = url.searchParams.has('vtt');
		return new Response(vtt ? toVtt(text, Number(url.searchParams.get('t')) || 0) : text, { headers: { ...VIEW_HEADERS, 'Content-Type': vtt ? 'text/vtt; charset=utf-8' : 'text/plain; charset=utf-8' } });
	}
	const type = IMAGE[e] ?? AUDIO[e] ?? VIDEO[e];
	const h = request.headers.get('range');
	const { size } = await app().host.call(`fs-read ${arg} 0 0`).then((r) => (r?.ok ? r : error(404, r?.message ?? 'Nie znaleziono')));
	const r = parseRange(h, size);
	if (r === 'bad') return new Response(null, { status: 416, headers: { ...VIEW_HEADERS, 'Content-Range': `bytes */${size}` } });
	const from = r ? r.from : 0, len = r ? r.to - r.from + 1 : size;
	const headers = { ...VIEW_HEADERS, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(len) };
	if (!len) return new Response(null, { headers });
	const { body } = await openBytes(`fs-read ${arg} ${from} ${len}`);
	return new Response(body, { status: r ? 206 : 200, headers: r ? { ...headers, 'Content-Range': `bytes ${r.from}-${r.to}/${size}` } : headers });
}
