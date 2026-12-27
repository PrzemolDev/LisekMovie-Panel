// The page's side of file-worker.js: ask, and get an answer or null. A browser that cannot run it still uploads.
import { fromMediaInfo } from './media-facts.js';

/** @type {Worker|null} */
let worker = null;
let n = 0;
/** @type {Map<number, (v: any) => void>} */
const waiting = new Map();

function start() {
	if (worker || typeof Worker === 'undefined') return worker;
	const w = new Worker(new URL('./file-worker.js', import.meta.url), { type: 'module' });
	w.onmessage = ({ data }) => { waiting.get(data.id)?.(data.error ? null : data.value); waiting.delete(data.id); };
	w.onerror = () => { for (const f of waiting.values()) f(null); waiting.clear(); w.terminate(); worker = null; };
	return (worker = w);
}
/** @param {'sha256'|'look'} what @param {Blob} file @param {number} ms @returns {Promise<any>} */
function ask(what, file, ms) {
	const w = start();
	if (!w) return Promise.resolve(null);
	return new Promise((ok) => {
		const id = ++n, t = setTimeout(() => { waiting.delete(id); ok(null); }, ms);
		waiting.set(id, (v) => { clearTimeout(t); ok(v); });
		w.postMessage({ id, what, file });
	});
}

/** SHA-256 of a part about to be sent, or null. @param {Blob} part @returns {Promise<string|null>} */
export const checksum = (part) => ask('sha256', part, 60000);
/** What is inside a film, or null when it cannot be read. @param {File} file */
export const look = async (file) => fromMediaInfo(await ask('look', file, 90000));
