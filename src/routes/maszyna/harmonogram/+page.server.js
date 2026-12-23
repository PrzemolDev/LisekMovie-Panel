// Recurring machine tasks (systemd timers made by the root helper) and the server watchdog.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { machineAct, machineRead } from '#lib/server/machine.js';
import { TASKS, makeSpec, specOk, specText } from '#lib/schedule.js';

export function load({ depends }) {
	depends('app:host');
	const { host, actionsEnabled } = app();
	if (!host.config.configured) return { configured: false };
	const h = host.get();
	return { configured: true, actionsEnabled, root: h.status ? !!h.status.rootHelper : null, service: h.status?.service ?? null, sched: h.status?.rootHelper ? machineRead('sched-list', { ttlMs: 30000 }) : null };
}

const task = (/** @type {string} */ n) => TASKS.find((t) => t.name === n);

export const actions = {
	set: async ({ request, locals }) => {
		const f = await request.formData();
		const t = task(String(f.get('name') ?? ''));
		const time = String(f.get('time') ?? '');
		if (!t || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time)) return fail(400, { actError: 'Podaj godzinę jako GG:MM.' });
		const spec = makeSpec(f.getAll('day').map(String), time);
		if (!specOk(spec)) return fail(400, { actError: 'Zły termin.' });
		return machineAct(locals, { cmd: `sched-set ${t.name} ${spec}`, label: `Harmonogram: ${t.label} (${specText(spec)})`, ok: `Zapisane: ${t.label}, ${specText(spec)}.` });
	},
	remove: async ({ request, locals }) => {
		const t = task(String((await request.formData()).get('name') ?? ''));
		if (!t) return fail(400, { actError: 'Nieznane zadanie.' });
		return machineAct(locals, { cmd: `sched-del ${t.name}`, label: `Harmonogram: usuń „${t.label}”`, ok: `Usunięte z harmonogramu: ${t.label}.` });
	},
	watchdog: async ({ request, locals }) => {
		const f = await request.formData();
		const on = f.get('on') === 'on';
		const tries = Number(f.get('tries') ?? 5);
		if (on && !(Number.isInteger(tries) && tries >= 1 && tries <= 10)) return fail(400, { actError: 'Liczba prób: od 1 do 10.' });
		return machineAct(locals, {
			cmd: on ? `watchdog on ${tries}` : 'watchdog off',
			label: on ? `Strażnik serwera: włącz (${tries} prób)` : 'Strażnik serwera: wyłącz',
			ok: on ? 'Strażnik włączony.' : 'Strażnik wyłączony.'
		});
	}
};
