// "Sprawdź wszystko": server, database, disk, services, network, GPU/transcoding, certificate, in one list,
// with a repair button where the panel knows how to help, and the history of failures.
import { fail } from '@sveltejs/kit';
import { actionsOff, app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { needsCode } from '#lib/server/cleanup.js';
import { runChecks } from '#lib/server/diagnose.js';
import { incidentList } from '#lib/server/incidents.js';
import { fsRoots } from '#lib/server/files.js';
import { forgetReads } from '#lib/server/machine.js';
import { canWatch, timeline } from '#lib/server/report.js';
import { canDo } from '#lib/roles.js';
import { checkReauth } from '#lib/server/reauth.js';
import { FIXES, isFix, plan, run } from '#lib/server/repair.js';

/** The checks and the one answer that comes from them. @param {{ fresh?: boolean }} [o] */
async function look(o) {
	const root = !!app().host.get().status?.rootHelper;
	const [res, folders] = await Promise.all([runChecks(o), root ? fsRoots() : null]);
	return { ...res, watch: canWatch(res, folders && !folders.error ? folders.roots.filter((/** @type {any} */ r) => r.kind === 'media') : null) };
}

export function load({ depends, url, locals }) {
	depends('app:host');
	const { host, db } = app();
	if (!host.config.configured) return { configured: false };
	const more = url.searchParams.get('historia') === 'cala';
	return {
		configured: true,
		result: look({ fresh: false }),
		moments: timeline(db, { days: 7, admin: canDo(locals.user?.role, 'admin') }),
		incidents: incidentList(db, more ? 1000 : 20),
		fixes: Object.fromEntries(Object.entries(FIXES).map(([k, f]) => [k, { label: f.label, icon: f.icon, interrupts: !!f.interrupts }]))
	};
}

export const actions = {
	check: async () => {
		forgetReads();
		return { result: await look() };
	},
	/** What a repair will do, before anyone agrees to it. Changes nothing. */
	plan: async ({ request }) => {
		const fix = String((await request.formData()).get('fix') ?? '');
		if (!isFix(fix)) return fail(400, { actError: 'Nieznana naprawa.' });
		return { plan: await plan(fix) };
	},
	repair: async ({ request, locals }) => {
		const { db, actionsEnabled } = app();
		if (!actionsEnabled) return fail(403, { actError: actionsOff() });
		const f = await request.formData();
		const fix = String(f.get('fix') ?? '');
		if (!isFix(fix)) return fail(400, { actError: 'Nieznana naprawa.' });
		const who = locals.user?.name ?? '?';
		const items = f.getAll('id').map(String);
		if ((fix === 'disk' || fix === 'boot') && needsCode(items)) {
			const bad = checkReauth(db, locals.user, f.get('totp'));
			if (bad) {
				audit(db, who, 'Sprzątanie dysku', items.join(', '), 'odrzucone: zły kod 2FA');
				return fail(403, { actError: bad });
			}
		}
		const repair = { fix, ...(await run(fix, who, { items })) };
		return { repair, result: await look() };
	}
};
