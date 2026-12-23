// A file of this computer as an answer to the browser: whole, or the part it asks for (seeking, going on with a
// broken download).
import { Readable } from 'node:stream';
import { parseRange } from './file-view.js';

/**
 * @param {{ size: number, mtime: Date, tag: string, read: (from: number, to: number, signal?: AbortSignal) => import('node:stream').Readable }} f
 * @param {Request} request @param {Record<string, string>} headers @param {AbortSignal} signal
 */
export function sendFile(f, request, headers, signal) {
	const base = { ...headers, 'Accept-Ranges': 'bytes', ETag: f.tag, 'Last-Modified': f.mtime.toUTCString() };
	// "Go on, if it is still the same file": otherwise the whole new one.
	const same = request.headers.get('if-range');
	const r = same && same !== f.tag && same !== f.mtime.toUTCString() ? null : parseRange(request.headers.get('range'), f.size);
	if (r === 'bad') return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${f.size}` } });
	const from = r ? r.from : 0, to = r ? r.to : f.size - 1;
	const h = { ...base, 'Content-Length': String(to - from + 1), ...(r ? { 'Content-Range': `bytes ${from}-${to}/${f.size}` } : {}) };
	if (!f.size) return new Response(null, { headers: h });
	return new Response(/** @type {any} */ (Readable.toWeb(f.read(from, to, signal))), { status: r ? 206 : 200, headers: h });
}

/** @param {string} name */
export const asDownload = (name) => ({ 'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
