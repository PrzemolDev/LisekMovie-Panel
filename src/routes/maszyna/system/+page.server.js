// The machine's own system: package updates (security / all) and power (restart, shut down, at a time).
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { machineAct, machineRead } from '#lib/server/machine.js';

/** Plain names, shared with the page. */
const LID = /** @type {Record<string, string>} */ ({ ignore: 'nic nie rób (działa dalej)', suspend: 'uśpij', poweroff: 'wyłącz', lock: 'zablokuj ekran' });
const PROFILE = /** @type {Record<string, string>} */ ({ performance: 'wydajność', balanced: 'zrównoważony', 'power-saver': 'oszczędzanie energii' });

const MB = /^lisek-machine-[0-9]{8}-[0-9]{6}\.tar\.gz$/;

export function load({ depends }) {
	depends('app:host');
	const { host, actionsEnabled } = app();
	if (!host.config.configured) return { configured: false };
	const h = host.get();
	// Not awaited: the page shows at once and these arrive when the machine answers (SvelteKit streams them).
	const apt = machineRead('apt-list', { timeoutMs: 90000, ttlMs: 10 * 60000 });
	const power = machineRead('power-status', { ttlMs: 30000 });
	const machineBackups = h.status?.rootHelper ? machineRead('mb-list', { ttlMs: 30000 }) : null;
	const powerSet = h.status?.rootHelper ? machineRead('power-settings', { ttlMs: 60000 }) : null;
	const job = machineRead('job-log').then((j) => (j.error ? null : { ...j.job, text: String(j.text ?? '') }));
	return {
		configured: true,
		actionsEnabled,
		root: h.status ? !!h.status.rootHelper : null,
		hostName: host.config.name || h.status?.hostname || host.config.target,
		update: h.status?.update ?? null,
		apt,
		power,
		powerSet,
		machineBackups,
		battery: h.status?.power?.batteries?.length ? { ...h.status.power, health: h.status.batteryHealth ?? null } : null,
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
		return machineAct(locals, { cmd: at ? `power ${what} ${at}` : `power ${what}`, label, totp: f.get('totp'), ok, wait: at ? undefined : 'Masz 30 sekund, żeby to anulować.' });
	},
	powerSet: async ({ request, locals }) => {
		const f = await request.formData();
		const what = String(f.get('what') ?? '');
		const value = String(f.get('value') ?? '');
		const ok = (what === 'lid' && LID[value]) || (what === 'profile' && PROFILE[value]);
		if (!ok) return fail(400, { actError: 'Zła wartość.' });
		const label = what === 'lid' ? `Po zamknięciu klapy: ${LID[value]}` : `Tryb pracy: ${PROFILE[value]}`;
		return machineAct(locals, { cmd: `power-set ${what} ${value}`, label, ok: 'Zapisane.' });
	},
	mbBackup: async ({ request, locals }) => {
		const dest = String((await request.formData()).get('dest') ?? '').trim();
		if (dest && !/^\/(mnt|media|srv)\/[A-Za-z0-9._\/@+-]{1,150}$/.test(dest)) return fail(400, { actError: 'Wybierz folder na dysku pod /mnt, /media albo /srv.' });
		return machineAct(locals, { cmd: dest ? `mb-backup ${dest}` : 'mb-backup', label: 'Kopia ustawień maszyny' + (dest ? ` (${dest})` : ''), ok: 'Kopia ruszyła. Postęp widać niżej.' });
	},
	mbVerify: async ({ request, locals }) => {
		const name = String((await request.formData()).get('name') ?? '');
		if (!MB.test(name)) return fail(400, { actError: 'Zła nazwa kopii.' });
		const r = await machineRead(`mb-verify ${name}`, { timeoutMs: 120000 });
		if (r.error) return fail(409, { actError: r.error });
		return { mbCheck: { name, ...r } };
	},
	mbRestore: async ({ request, locals }) => {
		const f = await request.formData();
		const name = String(f.get('name') ?? '');
		if (!MB.test(name)) return fail(400, { actError: 'Zła nazwa kopii.' });
		return machineAct(locals, { cmd: `mb-restore ${name}`, label: `Przywróć ustawienia maszyny z kopii ${name}`, totp: f.get('totp'), ok: 'Przywracanie ruszyło. Postęp widać niżej.' });
	},
	cancel: async ({ locals }) => machineAct(locals, { cmd: 'power-cancel', label: 'Anuluj zaplanowany restart/wyłączenie maszyny', ok: 'Anulowane.' })
};
