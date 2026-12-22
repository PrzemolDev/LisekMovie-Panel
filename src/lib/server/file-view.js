// Files shown in the browser (Maszyna → Pliki): the shared checks and the machine's "one JSON line, then bytes" answers.
import { error } from '@sveltejs/kit';
import { Readable } from 'node:stream';
import { app } from './app.js';
import { canDo } from '../roles.js';
import { explainAgent } from './host.js';
import { cleanPath, fsRoots, rootOf } from './files.js';

/** The file asked for in ?p=, when this person may see it. @param {URL} url @param {App.Locals} locals */
export async function viewable(url, locals) {
	if (!locals.user) error(401, 'Zaloguj się');
	if (!canDo(locals.user.role, 'operator')) error(403, 'Podgląd plików wymaga roli Operator.');
	const path = cleanPath(url.searchParams.get('p'));
	if (!path) error(400, 'Zła ścieżka');
	const root = rootOf((await fsRoots()).roots, path);
	if (!root) error(404, 'Poza dozwolonymi folderami');
	if (root.kind === 'backup') error(403, 'Kopii bazy nie da się podejrzeć.');
	return path;
}

/**
 * Run a command that answers with a JSON line and then raw bytes.
 * @param {string} cmd
 * @returns {Promise<{ head: any, body: ReadableStream, kill: () => void }>}
 */
export async function openBytes(cmd) {
	const p = app().host.stream(cmd);
	const out = /** @type {import('node:stream').Readable} */ (p.stdout);
	p.stderr?.resume();
	p.on('error', () => out.destroy());
	const it = out[Symbol.asyncIterator]();
	let buf = Buffer.alloc(0), nl = -1;
	while (nl < 0 && buf.length < 4096) {
		const { value, done } = await it.next().catch(() => ({ value: null, done: true }));
		if (done) break;
		buf = Buffer.concat([buf, value]);
		nl = buf.indexOf(10);
	}
	let head;
	try {
		head = JSON.parse((nl < 0 ? buf : buf.subarray(0, nl)).toString('utf8'));
	} catch {
		head = null;
	}
	if (!head?.ok) {
		p.kill();
		error(head ? 404 : 502, head ? explainAgent(head.message) : 'Maszyna nie odpowiedziała. Spróbuj ponownie.');
	}
	const rest = buf.subarray(nl + 1);
	const body = Readable.toWeb(Readable.from((async function* () {
		try {
			if (rest.length) yield rest;
			for (let r = await it.next(); !r.done; r = await it.next()) yield r.value;
		} finally {
			p.kill(); // the person closed the window or moved to another moment
		}
	})(), { objectMode: false, highWaterMark: 256 * 1024 }));
	return { head, body: /** @type {ReadableStream} */ (body), kill: () => p.kill() };
}

/** One range of a Range header against a size: null = none, "bad" = cannot be served. @param {string|null} h @param {number} size */
export function parseRange(h, size) {
	const m = /^bytes=(\d*)-(\d*)$/.exec(h ?? '');
	if (!m || (!m[1] && !m[2])) return null;
	const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
	const to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
	return from >= size || from > to ? 'bad' : { from, to };
}

/** Bytes from the machine never act as a page of this panel. */
export const VIEW_HEADERS = { 'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' };
