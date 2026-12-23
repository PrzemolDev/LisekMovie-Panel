// One of the owner's computers: verdict, live numbers, history and the programs that use the most.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { deviceHistory } from '#lib/server/devices.js';
import { RANGES, oldest, series } from '#lib/server/metrics.js';
import { PC_LIMITS, explainPc } from '#lib/server/pc.js';

export function load({ params, url, depends }) {
	depends('app:pc');
	const { db, pcs, actionsEnabled } = app();
	const pc = /** @type {NonNullable<ReturnType<typeof pcs.find>>} */ (pcs.find(params.pc));
	const g = pc.get();
	const want = url.searchParams.get('zakres') ?? '24h';
	const range = Object.hasOwn(RANGES, want) ? want : '24h';
	const h = series(db, range, pc.history(), Date.now(), pc.id);
	const first = oldest(db, pc.id);
	return {
		status: g.status,
		report: pc.report(),
		history: h.points,
		historyGap: h.gap,
		devices: deviceHistory(db, g.status, range),
		range,
		ranges: Object.entries(RANGES).map(([key, r]) => ({ key, label: r.label, has: key === '24h' || (first != null && first <= Date.now() - r.ms / 3) })),
		limits: PC_LIMITS,
		actionsEnabled,
		canKill: pcs.windows && !pc.far
	};
}

export const actions = {
	check: async ({ params }) => {
		await app().pcs.find(params.pc)?.check();
		return { ok: 'Sprawdzone.' };
	},
	kill: async ({ params, request, locals }) => {
		const { db, pcs, actionsEnabled, pcAccess } = app();
		if (pcAccess.reach().level === 'public') return fail(403, { error: 'Panel widać z internetu, więc sterowanie komputerem jest zablokowane. Zobacz zakładkę Bezpieczeństwo.' });
		if (!actionsEnabled) return fail(403, { error: 'Akcje są wyłączone. Włącza je administrator (PANEL_ACTIONS=1 w pliku .env).' });
		const pc = pcs.find(params.pc);
		if (!pc || pc.far) return fail(404, { error: 'Nie ma takiego komputera.' });
		const name = String((await request.formData()).get('name') ?? '').slice(0, 200);
		if (!name) return fail(400, { error: 'Nie wiadomo, który program zamknąć.' });
		const note = (/** @type {string} */ r) => audit(db, locals.user?.name ?? '?', 'Zakończ program', `${pc.name()}: ${name}`, r);
		try {
			const r = await pc.kill(name);
			if (!r?.ok) throw new Error(explainPc(r?.message));
			note(`ok (${r.closed})`);
			pc.check().catch(() => {});
			return { ok: r.left ? `Zamknięto część programu ${name}. Reszta działa z wyższymi uprawnieniami.` : `Zamknięto program ${name}.` };
		} catch (e) {
			note('błąd: ' + /** @type {Error} */ (e).message);
			return fail(409, { error: /** @type {Error} */ (e).message });
		}
	}
};
