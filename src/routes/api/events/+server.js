// Server-Sent Events: tells open pages that fresh data arrived, so they reload it without a page refresh.
import { app } from '#lib/server/app.js';

export function GET() {
	const { collector, host, pcs } = app();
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
			const unsub = collector.subscribe((s) => send('update', { updatedAt: s.updatedAt }));
			const unsubHost = host.subscribe((h) => send('host', { checkedAt: h.checkedAt }));
			const unsubPc = pcs.subscribe(() => send('pc', {}));
			const ping = setInterval(() => send('ping', Date.now()), 25000);
			stop = () => {
				unsub();
				unsubHost();
				unsubPc();
				clearInterval(ping);
			};
			send('hello', { updatedAt: collector.get().updatedAt });
		},
		cancel() {
			stop();
		}
	});
	return new Response(stream, {
		headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }
	});
}
