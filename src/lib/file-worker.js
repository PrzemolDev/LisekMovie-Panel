// Work on chosen files away from the page, so it stays smooth: checksums of the parts being sent, and what is inside
// a film (mediainfo.js reads a few megabytes of it, never the whole file). Both are WebAssembly, which the page's own
// security policy does not allow; a worker has its own.
import mediaInfoFactory from 'mediainfo.js';
import wasmUrl from 'mediainfo.js/MediaInfoModule.wasm?url';
import { sha256 } from 'hash-wasm';

/** @type {Promise<any>|null} */
let reader = null;
let busy = Promise.resolve();

/** @param {File} file */
async function look(file) {
	reader ??= mediaInfoFactory({ format: 'object', locateFile: () => wasmUrl });
	const mi = await reader;
	return mi.analyzeData(file.size, async (/** @type {number} */ size, /** @type {number} */ offset) => new Uint8Array(await file.slice(offset, offset + size).arrayBuffer()));
}

self.onmessage = ({ data }) => {
	const { id, what, file } = data;
	const done = (/** @type {any} */ value) => self.postMessage({ id, value });
	const fail = (/** @type {any} */ e) => self.postMessage({ id, error: String(e?.message ?? e) });
	if (what === 'sha256') file.arrayBuffer().then((/** @type {ArrayBuffer} */ b) => sha256(new Uint8Array(b))).then(done, fail);
	// One film at a time: the reader keeps its place between calls.
	else busy = busy.then(() => look(file)).then(done, (e) => { reader = null; fail(e); });
};
