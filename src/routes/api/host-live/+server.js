// Live numbers from the server machine, once a second, for the Maszyna page only.
// The panel keeps one SSH connection open while at least one page listens.
import { app } from '#lib/server/app.js';

export function GET() {
	const { host } = app();
	if (!host.config.configured) return new Response('not configured', { status: 404 });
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
			const unsub = host.live.subscribe((e) => send(e.type === 'error' ? 'fail' : e.type, e.data));
			const ping = setInterval(() => send('ping', Date.now()), 25000);
			stop = () => {
				unsub();
				clearInterval(ping);
			};
		},
		cancel() {
			stop();
		}
	});
	return new Response(stream, {
		headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }
	});
}
