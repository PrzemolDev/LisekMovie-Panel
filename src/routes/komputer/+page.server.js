// Komputer: every machine the panel looks after, the server's and the owner's own, as cards of one kind.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { hostReport } from '#lib/server/host.js';
import { wake } from '#lib/server/pc-remote.js';

/** Address in the home network: the card with a way out first, never a virtual one. @param {any} s */
const address = (s) => {
	const up = (s?.ifaces ?? []).filter((/** @type {any} */ i) => i.ip && i.state !== 'down' && !i.virtual && !/^(lo|docker|br-|veth|wg)/.test(i.name));
	return (up.find((/** @type {any} */ i) => i.main) ?? up[0])?.ip ?? null;
};
/** @param {any} s @param {any} r */
const numbers = (s, r) => ({ cpu: s?.cpu ?? null, mem: r.mem, temp: r.temp, os: s?.os ?? null, uptime: s?.uptime ?? null, ip: address(s), model: [s?.machine?.vendor, s?.machine?.version || s?.machine?.product].filter(Boolean).join(' '), disk: [...r.disks].sort((/** @type {any} */ a, /** @type {any} */ b) => b.pct - a.pct)[0] ?? null });

export function load({ depends }) {
	depends('app:host');
	depends('app:pc');
	const { host, pcs, remotes } = app();
	const h = host.get();
	/** @type {any[]} */
	const machines = [];
	if (h.configured) {
		const r = hostReport(h.status, h);
		machines.push({ id: 'server', kind: 'server', name: h.name || h.status?.hostname || h.target, href: '/maszyna', ok: h.ok, off: h.off, okAt: h.okAt, checkedAt: h.checkedAt, verdict: r.items[0], ...numbers(h.status, r), ip: h.target.split('@').pop() });
	}
	for (const p of pcs.list()) {
		const g = p.get();
		const r = p.report();
		machines.push({ id: p.id, kind: 'pc', here: p.id === 'local', name: g.name, href: `/komputer/${p.id}`, wake: p.far && !g.ok && !g.off && !!remotes.list().find((x) => x.id === p.id)?.mac, ok: g.ok, off: g.off, okAt: g.okAt, checkedAt: g.checkedAt, verdict: r.items[0], ...numbers(g.status, r) });
	}
	return { machines, serverMissing: !h.configured, localMissing: !pcs.find('local') };
}

/** @param {FormData} f */
const pick = (f) => {
	const id = String(f.get('id') ?? '');
	return id === 'server' ? app().host : app().pcs.find(id);
};

export const actions = {
	check: async () => {
		const { host, pcs } = app();
		await Promise.all([host.check(), ...pcs.list().map((p) => p.check())]);
		return { ok: 'Sprawdzone.' };
	},
	wake: async ({ request, locals }) => {
		const { pcs, remotes, db, actionsEnabled } = app();
		if (!actionsEnabled) return fail(403, { error: 'Akcje są wyłączone. Włącza je administrator (PANEL_ACTIONS=1 w pliku .env).' });
		const id = String((await request.formData()).get('id') ?? '');
		const r = remotes.list().find((x) => x.id === id), pc = pcs.find(id);
		if (!r || !pc) return fail(404, { error: 'Nie ma takiej maszyny.' });
		try {
			await wake(r.mac);
			audit(db, locals.user?.name ?? '?', 'Komputer: obudź', pc.name(), 'wysłano sygnał');
			for (const s of [20, 45, 90]) setTimeout(() => pc.check().catch(() => {}), s * 1000).unref();
			return { ok: 'Wysłano sygnał budzenia. Komputer powinien pojawić się tu w ciągu dwóch minut.' };
		} catch (e) {
			audit(db, locals.user?.name ?? '?', 'Komputer: obudź', pc.name(), 'błąd: ' + /** @type {Error} */ (e).message);
			return fail(502, { error: /** @type {Error} */ (e).message });
		}
	},
	connect: async ({ request, locals }) => {
		const f = await request.formData();
		const m = pick(f);
		if (!m) return fail(404, { error: 'Nie ma takiej maszyny.' });
		const on = f.get('on') === '1';
		const name = m === app().host ? app().host.get().status?.hostname ?? 'serwer' : /** @type {any} */ (m).name();
		m.connect(on);
		audit(app().db, locals.user?.name ?? '?', on ? 'Połącz komputer' : 'Rozłącz komputer', name, 'ok');
		if (on) await m.check();
		return { ok: on ? 'Połączono.' : 'Rozłączono. Panel nie pyta już tej maszyny o stan.' };
	}
};
