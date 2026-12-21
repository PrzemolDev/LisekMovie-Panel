import { deviceHistory } from '#lib/server/devices.js';
// Disk: how full, when it runs out, what takes the space, and a safe cleanup with a preview.
// Cleanup removes only fixed, re-creatable things (build files, caches, old logs); never media.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { cleanupInfo, diskForecast, explainAgent, folderKind, hostReport } from '#lib/server/host.js';
import { checkReauth } from '#lib/server/reauth.js';

/** Last scan, kept between page loads (a scan of 200 GB takes a while). */
const G = /** @type {any} */ (globalThis);
const scans = (G.__lmpDiskScans ??= { usage: null, cleanup: null, at: null, running: false });

/** Disjoint big folders: the deepest listed entries (no listed child), biggest first. @param {{size: number, path: string}[]} entries */
function leaves(entries) {
	const paths = entries.map((e) => e.path);
	return entries.filter((e) => !paths.some((p) => p !== e.path && p.startsWith(e.path === '/' ? '/' : e.path + '/')));
}

export function load({ depends }) {
	depends('app:host');
	const { host, actionsEnabled } = app();
	const h = host.get();
	if (!h.configured) return { configured: false };
	const r = h.ok ? hostReport(h.status, h) : null;
	const history=deviceHistory(app().db,h.status,'24h');
	const disks = (r?.disks ?? []).map((/** @type {any} */ d) => ({ ...d, forecast: diskForecast((history['mount:'+d.mount] ?? []).map(([t,,diskUsed]) => ({t,diskUsed,diskMount:d.mount})), d) }));
	let usage = null;
	if (scans.usage) {
		const big = leaves(scans.usage.entries).sort((a, b) => b.size - a.size).slice(0, 20).map((e) => ({ ...e, kind: folderKind(e.path) }));
		/** @type {Record<string, number>} */
		const kinds = {};
		for (const e of leaves(scans.usage.entries)) kinds[folderKind(e.path)] = (kinds[folderKind(e.path)] ?? 0) + e.size;
		usage = { partial: !!scans.usage.partial, big, kinds: Object.entries(kinds).sort((a, b) => b[1] - a[1]) };
	}
	const cleanup = scans.cleanup ? { root: !!scans.cleanup.root, items: scans.cleanup.items.map((/** @type {any} */ i) => ({ ...i, ...cleanupInfo(i.id) })).sort((/** @type {any} */ a, /** @type {any} */ b) => b.bytes - a.bytes) } : null;
	return { configured: true, ok: h.ok, history, status: h.ok ? {drives:h.status?.drives,disks:h.status?.disks} : null, error: h.error, disks, usage, cleanup, scannedAt: scans.at, scanning: scans.running, actionsEnabled, rootHelper: !!h.status?.rootHelper };
}

async function scan() {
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

export const actions = {
	scan: async () => {
		if (scans.running) return { scanned: true };
		try {
			await scan();
			return { scanned: true };
		} catch (e) {
			return fail(502, { err: /** @type {Error} */ (e).message });
		}
	},
	clean: async ({ request, locals }) => {
		const { host, db, actionsEnabled } = app();
		if (!actionsEnabled) return fail(403, { err: 'Akcje są wyłączone (PANEL_ACTIONS=1 w pliku .env).' });
		const f = await request.formData();
		const known = new Map((scans.cleanup?.items ?? []).map((/** @type {any} */ i) => [i.id, i]));
		const ids = f.getAll('id').map(String).filter((id) => known.has(id));
		if (!ids.length) return fail(400, { err: 'Nic nie zaznaczono.' });
		const who = locals.user?.name ?? '?';
		const needsCode = ids.some((id) => known.get(id).root || !cleanupInfo(id).safe);
		if (needsCode) {
			const bad = checkReauth(db, locals.user, f.get('totp'));
			if (bad) {
				audit(db, who, 'Sprzątanie dysku', ids.join(', '), 'odrzucone: zły kod 2FA');
				return fail(403, { err: bad });
			}
		}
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
		await host.check().catch(() => {});
		await scan().catch(() => {});
		return { results };
	}
};
