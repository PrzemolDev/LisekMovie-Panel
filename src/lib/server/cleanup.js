// The disk scan and cleanup, shared by Maszyna → Dysk and the repair button in Diagnostyka.
// Only items from the last scan can be removed: re-creatable files, never media.
import { app } from './app.js';
import { audit } from './db.js';
import { cleanupInfo, explainAgent } from './host.js';

/** Last scan, kept between page loads (a scan of 200 GB takes a while). */
const G = /** @type {any} */ (globalThis);
export const scans = (G.__lmpDiskScans ??= { usage: null, cleanup: null, at: null, running: false });

export async function scan() {
	const { host } = app();
	scans.running = true;
	try {
		const [u, c] = await Promise.all([host.call('disk-usage', 600000), host.call('cleanup-scan', 300000)]);
		if (u?.ok) scans.usage = u;
		if (c?.ok) scans.cleanup = c;
		scans.at = new Date().toISOString();
	} finally {
		scans.running = false;
	}
}

/** What can be removed, without measuring the whole disk. @returns {Promise<any[]>} */
export async function scanCleanup() {
	const c = await app().host.call('cleanup-scan', 300000);
	if (!c?.ok) throw new Error(explainAgent(c?.message));
	scans.cleanup = c;
	return c.items ?? [];
}

/** Items of the last scan, by id. @returns {Map<string, any>} */
export const knownItems = () => new Map((scans.cleanup?.items ?? []).map((/** @type {any} */ i) => [i.id, i]));

/** System items and ones that are not simply re-created need the 2FA code. @param {string[]} ids */
export const needsCode = (ids) => ids.some((id) => knownItems().get(id)?.root || !cleanupInfo(id).safe);

/** Remove the items one by one, each with its audit entry. @param {string} who @param {string[]} ids */
export async function cleanItems(who, ids) {
	const { host, db } = app();
	const known = knownItems();
	/** @type {{id: string, label: string, ok: boolean, msg: string}[]} */
	const results = [];
	for (const id of ids) {
		try {
			const r = await host.call(`clean ${id}`, 900000);
			results.push({ id, label: cleanupInfo(id).label, ok: !!r?.ok, msg: r?.ok ? '' : explainAgent(r?.message) });
			audit(db, who, 'Sprzątanie: ' + cleanupInfo(id).label, id, r?.ok ? `ok (było ${known.get(id).bytes} B)` : 'odmowa: ' + r?.message);
		} catch (e) {
			results.push({ id, label: cleanupInfo(id).label, ok: false, msg: /** @type {Error} */ (e).message });
			audit(db, who, 'Sprzątanie: ' + cleanupInfo(id).label, id, 'błąd: ' + /** @type {Error} */ (e).message);
		}
	}
	return results;
}
