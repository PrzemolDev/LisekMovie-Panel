// "Sprawdź wszystko": server, database, disk, services, network, GPU/transcoding, certificate, in one list,
// with a repair button where the panel knows how to help, and the history of failures.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { needsCode } from '#lib/server/cleanup.js';
import { runChecks } from '#lib/server/diagnose.js';
import { incidentList } from '#lib/server/incidents.js';
import { forgetReads } from '#lib/server/machine.js';
import { checkReauth } from '#lib/server/reauth.js';
import { FIXES, isFix, plan, run } from '#lib/server/repair.js';

export function load({ depends, url }) {
	depends('app:host');
	const { host, db } = app();
	if (!host.config.configured) return { configured: false };
	const more = url.searchParams.get('historia') === 'cala';
	return {
		configured: true,
		result: runChecks({ fresh: false }),
		incidents: incidentList(db, more ? 1000 : 20),
		fixes: Object.fromEntries(Object.entries(FIXES).map(([k, f]) => [k, { label: f.label, icon: f.icon, interrupts: !!f.interrupts }]))
	};
}

export const actions = {
	check: async () => {
		forgetReads();
		return { result: await runChecks() };
	},
	/** What a repair will do, before anyone agrees to it. Changes nothing. */
	plan: async ({ request }) => {
		const fix = String((await request.formData()).get('fix') ?? '');
		if (!isFix(fix)) return fail(400, { actError: 'Nieznana naprawa.' });
		return { plan: await plan(fix) };
	},
	repair: async ({ request, locals }) => {
		const { db, actionsEnabled } = app();
		if (!actionsEnabled) return fail(403, { actError: 'Akcje są wyłączone. Włącza je administrator (PANEL_ACTIONS=1 w pliku .env).' });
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
		return { repair, result: await runChecks() };
	}
};
