// Upload in chunks (the page sends 32 MB at a time): ?dir=&name=&offset= appends, ?done=SIZE finishes,
// ?abort=1 drops a half-sent file, ?have=SIZE tells how much of it the machine already has (to go on from
// there), ?mkdir=A/B makes folders under dir. Each chunk goes to the machine over SSH as it arrives. Operator.
import { error, json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { explainAgent, pathArg } from '#lib/server/host.js';
import { backupBlock, cleanName, cleanPath } from '#lib/server/files.js';
import { forgetReads } from '#lib/server/machine.js';

const CHUNK = 32 * 1024 * 1024;

/** @type {Map<string, Promise<any>>} */
const last = new Map();
/** One thing at a time per file: a chunk cut off by "pause" may still be on its way when the page asks how much is there. @template T @param {string} key @param {() => Promise<T>} run @returns {Promise<T>} */
function inTurn(key, run) {
	const p = (last.get(key) ?? Promise.resolve()).then(run, run);
	last.set(key, p);
	const clean = () => { if (last.get(key) === p) last.delete(key); };
	p.then(clean, clean);
	return p;
}

export async function POST({ url, request, locals }) {
	if (!locals.user) error(401, 'Zaloguj się');
	const { host, db, actionsEnabled } = app();
	if (!actionsEnabled) error(403, 'Akcje są wyłączone (PANEL_ACTIONS=1 w pliku .env).');
	const dir = cleanPath(url.searchParams.get('dir'));
	const no = dir && (await backupBlock(locals.user, [dir]));
	if (no) error(403, no);
	if (dir && url.searchParams.has('mkdir')) {
		const parts = String(url.searchParams.get('mkdir')).split('/').map(cleanName);
		if (!parts.length || parts.length > 8 || parts.includes(null)) error(400, 'Zła nazwa folderu.');
		let at = dir;
		for (const n of parts) {
			at += '/' + n;
			/** @type {any} */
			let r;
			try {
				r = await host.call(`fs-mkdir ${pathArg(at)}`);
			} catch (e) {
				return json({ ok: false, message: /** @type {Error} */ (e).message }, { status: 502 }); // no connection: the page tries again
			}
			if (r?.ok) audit(db, locals.user.name, 'Nowy folder', at, 'ok (wgrywanie)');
			else if (r?.message !== 'already exists') return json({ ok: false, message: explainAgent(r?.message) });
		}
		forgetReads();
		return json({ ok: true, dir: at });
	}
	const name = cleanName(url.searchParams.get('name'));
	if (!dir || !name) error(400, 'Zła nazwa pliku albo folder.');
	const target = `${pathArg(dir)} ${pathArg('/' + name)}`;
	try {
		if (url.searchParams.has('abort')) return json(await inTurn(target, () => host.call(`fs-put-abort ${target}`)));
		if (url.searchParams.has('have')) {
			// Adding nothing at the full size: the helper answers how much it really has and changes nothing.
			const size = Number(url.searchParams.get('have'));
			if (!Number.isSafeInteger(size) || size < 1) error(400, 'Zły rozmiar.');
			const r = await inTurn(target, () => host.send(`fs-put ${target} ${size}`, Buffer.alloc(0)));
			return json({ ok: true, have: r?.ok ? size : Number(/^offset (\d+)$/.exec(r?.message ?? '')?.[1] ?? 0) });
		}
		if (url.searchParams.has('done')) {
			const size = Number(url.searchParams.get('done'));
			if (!Number.isSafeInteger(size) || size < 0) error(400, 'Zły rozmiar.');
			const r = await inTurn(target, () => host.call(`fs-put-done ${target} ${size}`, 60000));
			audit(db, locals.user.name, 'Wgraj plik na maszynę', `${dir}/${name}`, r?.ok ? `ok (${size} B)` : 'odmowa: ' + r?.message);
			forgetReads();
			if (!r?.ok) return json({ ok: false, message: explainAgent(r?.message) });
			// Into a library: ask the server to look at it (same queue as its own "Scan" button; harmless when already queued).
			if (url.searchParams.get('scan') === '1') {
				const s = await host.call(`lib-scan ${pathArg(dir)}`, 30000).catch(() => null);
				if (s?.ok) audit(db, locals.user.name, 'Odśwież bibliotekę', `${s.library} (po wgraniu)`, 'ok');
				return json({ ...r, scan: s?.ok ? s.library : null });
			}
			return json(r);
		}
		const offset = Number(url.searchParams.get('offset'));
		if (!Number.isSafeInteger(offset) || offset < 0) error(400, 'Zły offset.');
		const buf = Buffer.from(await request.arrayBuffer());
		if (buf.length > CHUNK) error(413, 'Za duży kawałek.');
		const r = await inTurn(target, () => host.send(`fs-put ${target} ${offset}`, buf));
		return json(r?.ok ? r : { ok: false, message: explainAgent(r?.message), raw: r?.message });
	} catch (e) {
		if (/** @type {any} */ (e)?.status) throw e;
		return json({ ok: false, message: /** @type {Error} */ (e).message }, { status: 502 });
	}
}
