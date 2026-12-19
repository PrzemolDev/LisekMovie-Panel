// "Sprawdź wszystko": server, database, disk, services, network, GPU/transcoding, certificate, in one list.
import { app } from '#lib/server/app.js';
import { forgetReads } from '#lib/server/machine.js';
import { runChecks } from '#lib/server/diagnose.js';

export function load({ depends, locals }) {
	depends('app:host');
	const { host } = app();
	if (!host.config.configured) return { configured: false };
	return { configured: true, result: runChecks(), role: locals.user?.role ?? 'viewer' };
}

export const actions = {
	check: async () => {
		forgetReads();
		return { result: await runChecks() };
	}
};
