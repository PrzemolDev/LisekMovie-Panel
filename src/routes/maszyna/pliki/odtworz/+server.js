// A film the browser cannot play itself: the machine turns it into MP4 while it is watched, from ?t= seconds on.
// One at a time per person, two in all, because converting loads the machine that also serves everyone else.
import { error } from '@sveltejs/kit';
import { pathArg } from '#lib/server/host.js';
import { VIEW_HEADERS, openBytes, viewable } from '#lib/server/file-view.js';

const MAX = 2;
/** @type {Map<number, { kill: () => void }>} */
const playing = new Map();

export async function GET({ url, locals, request }) {
	const path = await viewable(url, locals);
	const id = /** @type {number} */ (locals.user?.id);
	const t = Math.floor(Number(url.searchParams.get('t')) || 0);
	if (t < 0 || t > 999999) error(400, 'Zły czas.');
	playing.get(id)?.kill();
	playing.delete(id);
	if (playing.size >= MAX) error(429, 'Dwie osoby już oglądają podgląd, a maszyna przerabia dla nich film. Spróbuj za chwilę.');
	const slot = { kill: () => {} };
	playing.set(id, slot);
	const free = () => playing.get(id) === slot && playing.delete(id);
	try {
		const s = await openBytes(`fs-play ${pathArg(path)} ${t}`);
		slot.kill = s.kill;
		request.signal.addEventListener('abort', () => { s.kill(); free(); });
		const body = s.body.pipeThrough(new TransformStream({ flush: () => void free() }));
		return new Response(body, { headers: { ...VIEW_HEADERS, 'Content-Type': 'video/mp4' } });
	} catch (e) {
		free();
		throw e;
	}
}
