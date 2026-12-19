// File manager helpers: the allowed folders and which one a path belongs to.
import { machineRead } from './machine.js';

/** @typedef {{ label: string, kind: 'media'|'upload'|'backup'|'extra', path: string, exists: boolean, serverRead: boolean, serverWrite: boolean, free: number|null }} Root */

/** @returns {Promise<{ roots: Root[], serverUser?: string, uploadMax?: number, error?: string }>} */
export async function fsRoots() {
	const r = await machineRead('fs-roots', { ttlMs: 30000 });
	if (r.error) return { roots: [], error: r.error };
	return { roots: r.roots ?? [], serverUser: r.serverUser, uploadMax: r.uploadMax };
}

/** The allowed folder that holds a path (longest match). @param {Root[]} roots @param {string} path */
export function rootOf(roots, path) {
	return [...roots].sort((a, b) => b.path.length - a.path.length).find((r) => path === r.path || path.startsWith(r.path + '/')) ?? null;
}

/** A path from the browser: absolute, no "..", no control characters. @param {unknown} p */
export function cleanPath(p) {
	const s = String(p ?? '');
	if (!s.startsWith('/') || s.length > 1000 || /[\0-\x1f]/.test(s) || s.split('/').includes('..')) return null;
	return s.replace(/\/+$/, '') || '/';
}

/** A single file or folder name. @param {unknown} n */
export function cleanName(n) {
	const s = String(n ?? '').trim();
	if (!s || s === '.' || s === '..' || s.includes('/') || s.startsWith('.lisek-') || /[\0-\x1f]/.test(s) || Buffer.byteLength(s) > 255) return null;
	return s;
}
