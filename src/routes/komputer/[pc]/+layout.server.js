import { error } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';

export function load({ params, depends }) {
	depends('app:pc');
	const pc = app().pcs.find(params.pc);
	if (!pc) error(404, 'Nie ma takiego komputera.');
	const g = pc.get();
	return { pc: { id: g.id, name: g.name, ok: g.ok, off: g.off, okAt: g.okAt, checkedAt: g.checkedAt, error: g.error, here: g.id === 'local' } };
}
