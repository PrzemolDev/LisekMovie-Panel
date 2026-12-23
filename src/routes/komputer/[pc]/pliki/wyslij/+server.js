// Uploads in chunks, the same way as on Maszyna → Pliki: ?dir=&name=&offset= adds a piece, ?done=SIZE finishes
// (&over=1 replaces a file with this name), ?have= tells how much is here already, ?abort=1 forgets it,
// ?mkdir=A/B makes folders. ?taken=1 with a JSON list of names: which of them exist.
import { error, json } from '@sveltejs/kit';
import { audit } from '#lib/server/db.js';
import { openPc, sameSite } from '#lib/server/pc-gate.js';
import { explainFs } from '#lib/server/pc-files.js';

const CHUNK = 32 * 1024 * 1024;
/** @type {Map<string, Promise<any>>} */
const last = new Map();
/** One thing at a time per file: a piece cut off by "pause" may still be on its way. @template T @param {string} key @param {() => Promise<T>} run @returns {Promise<T>} */
function inTurn(key, run) {
	const p = (last.get(key) ?? Promise.resolve()).then(run, run);
	last.set(key, p);
	const clean = () => { if (last.get(key) === p) last.delete(key); };
	p.then(clean, clean);
	return p;
}

export async function POST({ url, request, locals, params }) {
	if (!/^application\/(json|octet-stream)\b/.test(request.headers.get('content-type') ?? '')) error(415, 'Zły rodzaj danych.');
	sameSite(request, url);
	const { a, user, pc } = openPc(locals, params.pc);
	const q = url.searchParams, up = a.pcFiles.upload;
	const dir = q.get('dir'), name = q.get('name'), key = `${dir}|${name}`;
	const number = (/** @type {string} */ k) => {
		const n = Number(q.get(k));
		if (!Number.isSafeInteger(n) || n < 0) error(400, 'Zły rozmiar.');
		return n;
	};
	const note = (/** @type {string} */ what, /** @type {string} */ on, /** @type {string} */ r) => audit(a.db, user.name, what, `${pc.name()}: ${on}`.slice(0, 1500), r);
	try {
		if (q.has('taken')) {
			const names = await request.json();
			return json({ taken: Array.isArray(names) ? await a.pcFiles.taken(dir, names) : [] });
		}
		if (q.has('mkdir')) {
			const p = await a.pcFiles.mkdirs(dir, q.get('mkdir'));
			return json({ ok: true, dir: p });
		}
		if (q.has('abort')) {
			await inTurn(key, () => up.drop(dir, name));
			return json({ ok: true });
		}
		if (q.has('have')) return json({ ok: true, have: Math.min(number('have'), await inTurn(key, () => up.have(dir, name))) });
		if (q.has('done')) {
			const size = number('done');
			const r = await inTurn(key, () => up.finish(dir, name, size, q.get('over') === '1'));
			note(r.replaced ? 'Pliki: wyślij (zastąpiono stary plik)' : 'Pliki: wyślij', `${dir} · ${r.name}`, `ok (${size} B)`);
			return json({ ok: true, message: r.name });
		}
		const offset = number('offset');
		const bytes = new Uint8Array(await request.arrayBuffer());
		if (bytes.length > CHUNK) error(413, 'Za duży kawałek.');
		return json(await inTurn(key, () => up.write(dir, name, offset, bytes)));
	} catch (e) {
		if (/** @type {any} */ (e)?.status && !(e instanceof Error)) throw e;
		const m = explainFs(e, 'Wysyłanie');
		if (q.has('done') || q.get('offset') === '0') note('Pliki: wyślij', `${dir} · ${name}`, 'błąd: ' + m);
		return json({ ok: false, message: m });
	}
}
