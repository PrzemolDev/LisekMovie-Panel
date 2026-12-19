// The machine's own system: package updates (security / all) and power (restart, shut down, at a time).
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { machineAct, machineRead } from '#lib/server/machine.js';

export function load({ depends }) {
	depends('app:host');
	const { host, actionsEnabled } = app();
	if (!host.config.configured) return { configured: false };
	const h = host.get();
	// Not awaited: the page shows at once and these arrive when the machine answers (SvelteKit streams them).
	const apt = machineRead('apt-list', { timeoutMs: 90000, ttlMs: 10 * 60000 });
	const power = machineRead('power-status', { ttlMs: 30000 });
	const job = machineRead('job-log').then((j) => (j.error ? null : { ...j.job, text: String(j.text ?? '') }));
	return {
		configured: true,
		actionsEnabled,
		root: !!h.status?.rootHelper,
		hostName: host.config.name || h.status?.hostname || host.config.target,
		update: h.status?.update ?? null,
		apt,
		power,
		job
	};
}

export const actions = {
	refresh: async ({ locals }) => machineAct(locals, { cmd: 'apt-refresh', label: 'Sprawdź aktualizacje systemu', ok: 'Sprawdzanie ruszyło. Lista odświeży się sama.' }),
	upgrade: async ({ request, locals }) => {
		const f = await request.formData();
		const which = f.get('which') === 'all' ? 'all' : 'security';
		return machineAct(locals, {
			cmd: `apt-upgrade ${which}`,
			label: which === 'all' ? 'Zainstaluj wszystkie aktualizacje systemu' : 'Zainstaluj aktualizacje bezpieczeństwa',
			totp: which === 'all' ? f.get('totp') : false,
			ok: 'Instalacja ruszyła. Postęp widać niżej.'
		});
	},
	power: async ({ request, locals }) => {
		const f = await request.formData();
		const what = f.get('what') === 'poweroff' ? 'poweroff' : 'reboot';
		const at = String(f.get('at') ?? '').trim();
		if (at && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(at)) return fail(400, { actError: 'Podaj godzinę jako GG:MM, np. 04:30.' });
		const label = (what === 'reboot' ? 'Uruchom maszynę ponownie' : 'Wyłącz maszynę') + (at ? ` o ${at}` : '');
		const ok = at ? `Zaplanowane na ${at}.` : what === 'reboot' ? 'Maszyna uruchamia się ponownie. Wróci za 1–3 minuty.' : 'Maszyna się wyłącza.';
		return machineAct(locals, { cmd: at ? `power ${what} ${at}` : `power ${what}`, label, totp: f.get('totp'), ok });
	},
	cancel: async ({ locals }) => machineAct(locals, { cmd: 'power-cancel', label: 'Anuluj zaplanowany restart/wyłączenie maszyny', ok: 'Anulowane.' })
};
