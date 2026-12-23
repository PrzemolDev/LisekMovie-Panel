// PowerShell or cmd of this computer in the browser, with the rights of the person who runs the panel.
import { error, fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { gateState, openPc } from '#lib/server/pc-gate.js';
import { SHELLS, consoles } from '#lib/server/pc-shell.js';

export function load({ locals, depends }) {
	depends('app:pc');
	const { pcTerminals } = app();
	const gate = gateState(locals);
	const s = gate.open && locals.user ? pcTerminals.forUser(locals.user.id) : null;
	let server = { host: '', port: '' };
	try {
		const u = new URL(process.env.LISEK_SERVER_URL?.trim() ?? '');
		server = { host: u.hostname, port: u.port || (u.protocol === 'https:' ? '443' : '80') };
	} catch {}
	return { gate, session: s ? { id: s.id } : null, shells: SHELLS, windows: SHELLS[0].id !== 'bash', ready: !!consoles(), recordings: gate.open ? pcTerminals.recordings() : [], server };
}

export const actions = {
	open: async ({ request, locals, params }) => {
		const { a, user, pc } = openPc(locals, params.pc);
		if (!consoles()) return fail(409, { error: 'Na tym komputerze brakuje części panelu, która otwiera terminal.' });
		if (pc.id !== 'local') error(404, 'Nie ma takiego komputera.');
		const f = await request.formData();
		const shell = SHELLS.find((s) => s.id === f.get('shell')) ?? SHELLS[0];
		try {
			const s = a.pcTerminals.open(user, Number(f.get('cols')) || 100, Number(f.get('rows')) || 28, { name: `${pc.name()} (${shell.label})`, shell: shell.id });
			return { opened: s.id };
		} catch (e) {
			return fail(500, { error: `Nie udało się otworzyć terminala: ${/** @type {Error} */ (e).message}` });
		}
	},
	close: async ({ locals }) => {
		const { pcTerminals } = app();
		const s = locals.user ? pcTerminals.forUser(locals.user.id) : null;
		if (s) pcTerminals.close(s, 'zamknięte w panelu');
		return { closed: true };
	}
};
