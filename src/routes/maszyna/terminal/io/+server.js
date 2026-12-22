// Terminal stream: GET ?id= sends what the machine prints (server-sent events, base64),
// POST ?id= with {"d": "keys"} sends keys. Only the administrator who opened the session.
import { error, json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { canDo } from '#lib/roles.js';

/** @param {App.Locals} locals @param {URL} url */
function session(locals, url) {
	if (!locals.user || !canDo(locals.user.role, 'admin')) error(403, 'Tylko administrator.');
	const s = app().terminals.get(String(url.searchParams.get('id') ?? ''), locals.user.id);
	if (!s) error(404, 'Ta sesja terminala już się skończyła.');
	return s;
}

export function GET({ locals, url }) {
	const s = session(locals, url);
	const { terminals } = app();
	/** @type {() => void} */
	let stop = () => {};
	const stream = new ReadableStream({
		start(ctrl) {
			const enc = new TextEncoder();
			const send = (/** @type {string} */ ev, /** @type {any} */ data) => {
				try {
					ctrl.enqueue(enc.encode(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`));
				} catch {
					stop();
				}
			};
			send('hello', { ends: s.ends, cols: s.cols, rows: s.rows, history: terminals.history(s) });
			const l = (/** @type {string} */ ev, /** @type {any} */ data) => {
				send(ev, data);
				if (ev === 'end') {
					stop();
					try {
						ctrl.close();
					} catch {}
				}
			};
			s.listeners.add(l);
			const ping = setInterval(() => send('ping', Date.now()), 20000);
			stop = () => {
				s.listeners.delete(l);
				clearInterval(ping);
			};
		},
		cancel() {
			stop();
		}
	});
	return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' } });
}

export async function POST({ locals, url, request }) {
	// JSON body: a page on another site cannot send this without the browser asking first (CORS).
	if (!/^application\/json\b/.test(request.headers.get('content-type') ?? '')) error(415, 'JSON');
	const origin = request.headers.get('origin');
	if (origin && origin !== url.origin) error(403, 'Zła strona');
	const s = session(locals, url);
	const body = await request.json().catch(() => ({}));
	const d = typeof body?.d === 'string' ? body.d : '';
	if (d.length > 65536) error(413, 'Za dużo naraz.');
	return json({ ok: app().terminals.input(s, d) });
}
