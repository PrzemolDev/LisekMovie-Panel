// What a terminal prints, sent to the browser as server-sent events. Shared by the server machine's terminal
// and the one of the owner's computer.

/** @param {ReturnType<typeof import('./terminal.js').createTerminals>} terminals @param {any} s */
export function eventStream(terminals, s) {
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
