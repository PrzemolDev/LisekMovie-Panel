// GET: what the shell prints (server-sent events, base64). POST {"d": "keys"} or {"size": [cols, rows]}.
import { error, json } from '@sveltejs/kit';
import { openPc, sameSite } from '#lib/server/pc-gate.js';
import { eventStream } from '#lib/server/term-stream.js';

/** @param {App.Locals} locals @param {URL} url @param {string} pc @param {boolean} touch */
function session(locals, url, pc, touch) {
	const { a, user } = openPc(locals, pc, touch);
	const s = a.pcTerminals.get(String(url.searchParams.get('id') ?? ''), user.id);
	if (!s) error(404, 'Ta sesja terminala już się skończyła.');
	return { t: a.pcTerminals, s };
}

export function GET({ locals, url, params }) {
	const { t, s } = session(locals, url, params.pc, false);
	return eventStream(t, s);
}

export async function POST({ locals, url, params, request }) {
	// JSON body: a page on another site cannot send this without the browser asking first (CORS).
	if (!/^application\/json\b/.test(request.headers.get('content-type') ?? '')) error(415, 'JSON');
	sameSite(request, url);
	const body = await request.json().catch(() => ({}));
	const d = typeof body?.d === 'string' ? body.d : '';
	if (d.length > 65536) error(413, 'Za dużo naraz.');
	// Only typing keeps the terminal open; a window that changes its size does not.
	const { t, s } = session(locals, url, params.pc, d !== '');
	if (Array.isArray(body?.size)) t.resize(s, Number(body.size[0]), Number(body.size[1]));
	return json({ ok: d ? t.input(s, d) : true });
}
