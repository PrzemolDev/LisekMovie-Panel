import { app } from '#lib/server/app.js';
import { compatMatrix } from '#lib/server/analyze.js';

export function load({ depends }) {
	depends('app:host');
	const { collector, lisek } = app();
	return { m: compatMatrix(collector.get().repos, lisek.get()), stats: lisek.stats() };
}

export const actions = {
	check: async () => {
		await app().lisek.check();
		return { checked: true };
	}
};
