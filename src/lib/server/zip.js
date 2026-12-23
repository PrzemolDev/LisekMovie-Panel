// A folder sent as one .zip while it is being read, so nothing is written to the disk first. Files over 4 GB
// and archives over 4 GB work (zip64). Quick compression only: films do not get smaller anyway.
import { createReadStream } from 'node:fs';
import { crc32, createDeflateRaw } from 'node:zlib';

const BIG = 0xffffffff;
/** Close to 4 GB already counts as big: packing can make a file a little larger. */
const NEAR = 4_200_000_000;

/** @param {Date} d */
function dosTime(d) {
	const y = Math.max(1980, Math.min(2107, d.getFullYear()));
	return [(d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()];
}

/** @param {number[]} sizes bytes per field @param {(number|bigint)[]} values */
function pack(sizes, values) {
	const b = Buffer.alloc(sizes.reduce((a, n) => a + n, 0));
	let at = 0;
	sizes.forEach((n, i) => {
		if (n === 8) b.writeBigUInt64LE(BigInt(values[i]), at);
		else if (n === 4) b.writeUInt32LE(Number(values[i]) >>> 0, at);
		else b.writeUInt16LE(Number(values[i]), at);
		at += n;
	});
	return b;
}

/**
 * @param {AsyncIterable<{ name: string, path: string|null, mtime: Date, size: number }>} entries name inside the
 *   archive with "/" between folders; path null = an empty folder
 * @param {{ signal?: AbortSignal, onSkip?: (name: string) => void }} [o] a file that cannot be read is left out
 * @returns {AsyncGenerator<Buffer>}
 */
export async function* zip(entries, { signal, onSkip } = {}) {
	let at = 0, count = 0;
	/** @type {Buffer[]} */
	const central = [];
	for await (const e of entries) {
		signal?.throwIfAborted();
		const name = Buffer.from(e.path ? e.name : e.name.replace(/\/?$/, '/'));
		const [t, d] = dosTime(e.mtime);
		const big = e.size >= NEAR;
		const start = at;
		let crc = 0, raw = 0, packed = 0;
		/** @type {import('node:fs').ReadStream|null} */
		let file = null;
		if (e.path) {
			try {
				file = createReadStream(e.path, { highWaterMark: 1 << 20, signal });
				await new Promise((ok, bad) => { file?.once('open', ok); file?.once('error', bad); });
			} catch {
				signal?.throwIfAborted();
				onSkip?.(e.name);
				continue;
			}
		}
		const method = file ? 8 : 0, flags = file ? 0x808 : 0x800;
		const extra = big ? pack([2, 2, 8, 8], [1, 16, 0, 0]) : Buffer.alloc(0);
		const head = Buffer.concat([pack([4, 2, 2, 2, 2, 2, 4, 4, 4, 2, 2], [0x04034b50, big ? 45 : 20, flags, method, t, d, 0, big ? BIG : 0, big ? BIG : 0, name.length, extra.length]), name, extra]);
		yield head;
		at += head.length;
		if (file) {
			const z = createDeflateRaw({ level: 1 });
			const src = file;
			src.on('data', (/** @type {any} */ c) => {
				crc = crc32(c, crc);
				raw += c.length;
			});
			// A read error half way: finish the file as far as it went rather than break the whole archive.
			src.on('error', () => { onSkip?.(e.name); z.end(); });
			src.pipe(z);
			for await (const c of z) {
				packed += c.length;
				yield c;
			}
			signal?.throwIfAborted();
			const tail = big ? pack([4, 4, 8, 8], [0x08074b50, crc, packed, raw]) : pack([4, 4, 4, 4], [0x08074b50, crc, packed, raw]);
			yield tail;
			at += packed + tail.length;
		}
		const far = start >= BIG, wide = big || raw >= BIG || packed >= BIG;
		const more = wide || far ? pack([2, 2, ...(wide ? [8, 8] : []), ...(far ? [8] : [])], [1, (wide ? 16 : 0) + (far ? 8 : 0), ...(wide ? [raw, packed] : []), ...(far ? [start] : [])]) : Buffer.alloc(0);
		central.push(Buffer.concat([pack([4, 2, 2, 2, 2, 2, 2, 4, 4, 4, 2, 2, 2, 2, 2, 4, 4], [0x02014b50, 45, wide || far ? 45 : 20, flags, method, t, d, crc, wide ? BIG : packed, wide ? BIG : raw, name.length, more.length, 0, 0, 0, file ? 0 : 0x10, far ? BIG : start]), name, more]));
		count++;
	}
	const dir = Buffer.concat(central), dirAt = at;
	yield dir;
	at += dir.length;
	if (count >= 0xffff || dirAt >= BIG || dir.length >= BIG) {
		yield pack([4, 8, 2, 2, 4, 4, 8, 8, 8, 8], [0x06064b50, 44, 45, 45, 0, 0, count, count, dir.length, dirAt]);
		yield pack([4, 4, 8, 4], [0x07064b50, 0, at, 1]);
	}
	yield pack([4, 2, 2, 2, 2, 4, 4, 2], [0x06054b50, 0, 0, Math.min(count, 0xffff), Math.min(count, 0xffff), Math.min(dir.length, BIG), Math.min(dirAt, BIG), 0]);
}
