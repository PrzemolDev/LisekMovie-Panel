// Upload in chunks (the page sends 32 MB at a time): ?dir=&name=&offset= appends, ?done=SIZE finishes,
// ?abort=1 drops a half-sent file. Each chunk goes to the machine over SSH as it arrives. Operator.
import { error, json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { explainAgent, pathArg } from '#lib/server/host.js';
import { cleanName, cleanPath } from '#lib/server/files.js';
import { forgetReads } from '#lib/server/machine.js';

const CHUNK = 32 * 1024 * 1024;

export async function POST({ url, request, locals }) {
	if (!locals.user) error(401, 'Zaloguj się');
	const { host, db, actionsEnabled } = app();
	if (!actionsEnabled) error(403, 'Akcje są wyłączone (PANEL_ACTIONS=1 w pliku .env).');
	const dir = cleanPath(url.searchParams.get('dir'));
	const name = cleanName(url.searchParams.get('name'));
	if (!dir || !name) error(400, 'Zła nazwa pliku albo folder.');
	const target = `${pathArg(dir)} ${pathArg('/' + name)}`;
	try {
		if (url.searchParams.has('abort')) return json(await host.call(`fs-put-abort ${target}`));
		if (url.searchParams.has('done')) {
			const size = Number(url.searchParams.get('done'));
			if (!Number.isSafeInteger(size) || size < 0) error(400, 'Zły rozmiar.');
			const r = await host.call(`fs-put-done ${target} ${size}`, 60000);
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
		const r = await host.send(`fs-put ${target} ${offset}`, buf);
		return json(r?.ok ? r : { ok: false, message: explainAgent(r?.message), raw: r?.message });
	} catch (e) {
		if (/** @type {any} */ (e)?.status) throw e;
		return json({ ok: false, message: /** @type {Error} */ (e).message }, { status: 502 });
	}
}
