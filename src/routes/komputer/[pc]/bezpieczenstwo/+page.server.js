// The switch for the terminal, the files and the power of the owner's computers, and who can reach the panel.
import { fail, redirect } from '@sveltejs/kit';
import { isIPv4 } from 'node:net';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { checkReauth } from '#lib/server/reauth.js';
import { gateState } from '#lib/server/pc-gate.js';
import { OPEN_MINUTES, isHome } from '#lib/server/pc-access.js';
import { removeCommand } from '#lib/server/pc-remote.js';
import { canDo } from '#lib/roles.js';

export function load({ locals, depends, params }) {
	depends('app:pc');
	const r = app().remotes.list().find((x) => x.id === params.pc);
	return { gate: gateState(locals), minutes: OPEN_MINUTES, actionsEnabled: app().actionsEnabled, remote: r ? { host: r.host, mac: r.mac, removeCommand } : null };
}

/** @param {any} event @param {string} what */
async function confirmed({ request, locals, params }, what) {
	const a = app();
	const user = /** @type {{ id: number, name: string, role: string }} */ (locals.user);
	if (!canDo(user?.role, 'admin')) return { bad: fail(403, { error: 'Tylko administrator może to zrobić.' }) };
	const pc = a.pcs.find(params.pc);
	if (!pc) return { bad: fail(404, { error: 'Nie ma takiego komputera.' }) };
	const why = checkReauth(a.db, user, (await request.formData()).get('totp'));
	if (why) {
		audit(a.db, user.name, what, pc.name(), 'odrzucone: złe potwierdzenie');
		return { bad: fail(400, { error: why }) };
	}
	return { a, user, pc };
}

export const actions = {
	on: async (e) => {
		const c = await confirmed(e, 'Sterowanie komputerem: włącz');
		if (c.bad) return c.bad;
		const { a, user, pc } = c;
		if (a.pcAccess.reach().level === 'public') return fail(409, { error: a.pcAccess.blocked() });
		a.pcAccess.set(true);
		a.pcAccess.unlock(e.locals.sid);
		audit(a.db, user.name, 'Sterowanie komputerem: włącz', pc.name(), 'ok');
		return { ok: 'Włączone. Terminal i pliki są gotowe.' };
	},
	// Closing a door never needs a key.
	off: async ({ locals, params }) => {
		const a = app();
		a.pcAccess.set(false);
		a.pcTerminals.closeAll('sterowanie wyłączone');
		audit(a.db, locals.user?.name ?? '?', 'Sterowanie komputerem: wyłącz', a.pcs.find(params.pc)?.name() ?? '?', 'ok');
		return { ok: 'Wyłączone. Nikt nie otworzy terminala ani plików tego komputera.' };
	},
	unlock: async (e) => {
		const c = await confirmed(e, 'Sterowanie komputerem: otwórz');
		if (c.bad) return c.bad;
		const { a, user, pc } = c;
		const why = a.pcAccess.blocked();
		if (why) return fail(409, { error: why });
		a.pcAccess.unlock(e.locals.sid);
		audit(a.db, user.name, 'Sterowanie komputerem: otwórz', pc.name(), `ok (${OPEN_MINUTES} min od ostatniego użycia)`);
		return { ok: 'Otwarte.' };
	},
	lock: async ({ locals, params }) => {
		const a = app();
		a.pcAccess.lock(locals.sid);
		const s = locals.user ? a.pcTerminals.forUser(locals.user.id) : null;
		if (s) a.pcTerminals.close(s, 'zamknięte w panelu');
		audit(a.db, locals.user?.name ?? '?', 'Sterowanie komputerem: zamknij', a.pcs.find(params.pc)?.name() ?? '?', 'ok');
		return { ok: 'Zamknięte. Następnym razem panel znowu poprosi o potwierdzenie.' };
	},
	// Another computer: forget it here. The program there is removed with a command on that computer.
	forget: async ({ locals, params }) => {
		const a = app();
		const pc = a.pcs.find(params.pc);
		if (!pc?.far) return fail(404, { error: 'Nie ma takiego komputera.' });
		const name = pc.name();
		a.pcs.remove(params.pc);
		a.remotes.remove(params.pc);
		audit(a.db, locals.user?.name ?? '?', 'Komputer: usuń z panelu', name, 'ok');
		redirect(303, '/komputer');
	},
	address: async ({ request, locals, params }) => {
		const a = app();
		const pc = a.pcs.find(params.pc);
		const host = String((await request.formData()).get('host') ?? '').trim();
		if (!pc?.far) return fail(404, { error: 'Nie ma takiego komputera.' });
		if (!isIPv4(host) || !isHome(host)) return fail(400, { error: 'Wpisz adres z sieci domowej albo VPN, na przykład 192.168.1.30.' });
		a.remotes.move(params.pc, host);
		audit(a.db, locals.user?.name ?? '?', 'Komputer: zmień adres', `${pc.name()}: ${host}`, 'ok');
		await pc.check();
		return pc.get().ok ? { ok: 'Zmieniono. Komputer odpowiada.' } : { ok: 'Zmieniono adres, ale komputer jeszcze nie odpowiada.' };
	},
	// The owner closed the way in from the internet: check again from now on.
	fixed: async (e) => {
		const c = await confirmed(e, 'Panel widoczny z internetu: naprawione');
		if (c.bad) return c.bad;
		const { a, user, pc } = c;
		a.pcAccess.forget();
		audit(a.db, user.name, 'Panel widoczny z internetu: naprawione', pc.name(), 'ok');
		return a.pcAccess.reach().level === 'public' ? fail(409, { error: a.pcAccess.blocked() }) : { ok: 'Dobrze. Panel dalej pilnuje i ostrzeże, jeśli ktoś znowu wejdzie z internetu.' };
	}
};
