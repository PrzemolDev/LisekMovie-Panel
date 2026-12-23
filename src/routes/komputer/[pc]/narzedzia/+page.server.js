// Restart, shut down, sleep and cleaning of a computer. Each one is confirmed on the page and written to the log.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { gateState, openPc } from '#lib/server/pc-gate.js';
import { bytes } from '#lib/format.js';

const POWER = /** @type {Record<string, [log: string, answer: string]>} */ ({
	restart: ['Komputer: uruchom ponownie', 'Komputer uruchomi się ponownie za minutę. Możesz to jeszcze odwołać.'],
	off: ['Komputer: wyłącz', 'Komputer wyłączy się za minutę. Możesz to jeszcze odwołać.'],
	sleep: ['Komputer: uśpij', 'Komputer za chwilę zaśnie.'],
	cancel: ['Komputer: odwołaj wyłączenie', 'Odwołane. Komputer działa dalej.']
});
/** What was ordered and when it happens, so that it can be called off. @type {Map<string, { what: string, at: number }>} */
const planned = new Map();

export function load({ locals, params, depends }) {
	depends('app:pc');
	const p = planned.get(params.pc);
	if (p && p.at < Date.now() - 5000) planned.delete(params.pc);
	return { gate: gateState(locals), windows: app().pcs.windows || !!app().pcs.find(params.pc)?.far, planned: planned.get(params.pc) ?? null };
}

export const actions = {
	power: async ({ request, locals, params }) => {
		const { a, user, pc } = openPc(locals, params.pc, true, true);
		const what = String((await request.formData()).get('what'));
		const p = Object.hasOwn(POWER, what) ? POWER[what] : null;
		if (!p) return fail(400, { error: 'Nieznana akcja.' });
		try {
			// Written down first: a moment later there may be nobody left to do it.
			audit(a.db, user.name, p[0], pc.name(), 'zlecone');
			await pc.job('power', what);
			if (what === 'restart' || what === 'off') planned.set(pc.id, { what, at: Date.now() + 60000 });
			else planned.delete(pc.id);
			return { ok: p[1] };
		} catch (e) {
			audit(a.db, user.name, p[0], pc.name(), 'błąd: ' + /** @type {Error} */ (e).message);
			return fail(409, { error: /** @type {Error} */ (e).message });
		}
	},
	clean: async ({ request, locals, params }) => {
		const { a, user, pc } = openPc(locals, params.pc);
		const what = String((await request.formData()).get('what'));
		if (what !== 'temp' && what !== 'bin') return fail(400, { error: 'Nieznana akcja.' });
		const log = what === 'bin' ? 'Komputer: opróżnij Kosz' : 'Komputer: usuń pliki tymczasowe';
		try {
			const r = await pc.job('clean', what, 600000);
			audit(a.db, user.name, log, pc.name(), `ok (${r.count}, ${bytes(r.bytes)})`);
			pc.check().catch(() => {});
			return { ok: r.count ? `Zwolniono ${bytes(r.bytes)}.` : 'Nie było czego usuwać albo pliki są teraz używane.' };
		} catch (e) {
			audit(a.db, user.name, log, pc.name(), 'błąd: ' + /** @type {Error} */ (e).message);
			return fail(409, { error: /** @type {Error} */ (e).message });
		}
	}
};
