// The changing numbers of one of the owner's computers, for its page only. The reader starts with the first
// open page and stops soon after the last one closes.
import { app } from '#lib/server/app.js';

export function GET({ url }) {
	const pc = app().pcs.find(url.searchParams.get('id') ?? '');
	if (!pc || pc.get().off) return new Response('no such computer', { status: 404 });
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
			const unsub = pc.live.subscribe((e) => send(e.type === 'error' ? 'fail' : 'sample', e.data));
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
	return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' } });
}
