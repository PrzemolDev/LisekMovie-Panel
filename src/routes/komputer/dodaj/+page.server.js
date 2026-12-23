// Connect another computer: a command to paste there, and the code it gives back.
import { fail, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { connectCommand, panelKey, readCode } from '#lib/server/pc-remote.js';
import { canDo } from '#lib/roles.js';

export function load({ locals }) {
	const a = app();
	const admin = canDo(locals.user?.role, 'admin');
	try {
		return { admin, actionsEnabled: a.actionsEnabled, command: admin && a.actionsEnabled ? connectCommand(panelKey(a.dataDir)) : '', error: '' };
	} catch (e) {
		return { admin, actionsEnabled: a.actionsEnabled, command: '', error: /** @type {Error} */ (e).message };
	}
}

export const actions = {
	default: async ({ request, locals }) => {
		const a = app();
		if (!a.actionsEnabled) return fail(403, { error: 'Akcje są wyłączone. Włącza je administrator (PANEL_ACTIONS=1 w pliku .env).' });
		const c = readCode((await request.formData()).get('code'));
		if (!c) return fail(400, { error: 'To nie jest cały kod. Skopiuj go jeszcze raz: zaczyna się od LISEK-.' });
		const user = locals.user?.name ?? '?';
		const known = a.remotes.list().find((x) => x.key === c.key);
		/** @type {import('#lib/server/pc-remote.js').Remote|null} */
		let r = null;
		let why = '';
		// The computer may have several addresses (cable, Wi-Fi, VPN): the first one that answers wins.
		for (const host of c.ips) {
			r = a.remotes.add({ name: c.name, host, port: c.port, mac: c.mac, key: c.key });
			const pc = a.pcs.add(r);
			pc.connect(true);
			await pc.check();
			if (pc.get().ok) {
				audit(a.db, user, 'Komputer: podłącz', `${pc.name()} (${host})`, 'ok');
				redirect(303, `/komputer/${r.id}`);
			}
			why = pc.get().error ?? '';
		}
		audit(a.db, user, 'Komputer: podłącz', c.name, 'błąd: ' + why);
		// A computer that was here before stays, at its old address.
		if (known) a.pcs.add(a.remotes.add(known));
		else if (r) {
			a.pcs.remove(r.id);
			a.remotes.remove(r.id);
		}
		return fail(502, { error: `Kod jest dobry, ale komputer nie odpowiada. ${why}` });
	}
};
