// Network and security of the machine: addresses, route, DNS, VPN, open ports, firewall, Wake-on-LAN,
// logins and SSH settings, plus a "to improve" list in plain words.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { machineAct, machineRead } from '#lib/server/machine.js';
import { portInfo, securityTodo } from '#lib/server/netinfo.js';

export function load({ depends }) {
	depends('app:host');
	const { host, actionsEnabled } = app();
	if (!host.config.configured) return { configured: false };
	const h = host.get();
	const port = h.status?.system?.port ?? 8096;
	const net = machineRead('net-info', { ttlMs: 60000 });
	const root = machineRead('net-root', { ttlMs: 60000 }).then((r) => (r.error ? r : { ...r, ports: (r.ports ?? []).map((/** @type {string} */ l) => portInfo(l, port)) }));
	const sec = Promise.all([machineRead('security-info', { ttlMs: 60000 }), root]).then(([s, r]) => (s.error ? s : { ...s, todo: securityTodo(s, r, h.status) }));
	return { configured: true, actionsEnabled, root: h.status ? !!h.status.rootHelper : null, net, netRoot: root, sec, serverPort: port };
}

export const actions = {
	test: async ({ locals }) => {
		const r = await machineAct(locals, { cmd: 'net-test', label: 'Test internetu na maszynie', ok: 'Test zakończony.', timeoutMs: 60000 });
		if ('status' in r) return r;
		const t = /** @type {any} */ (r).result ?? {};
		const mbps = t.download > 0 ? (t.download * 8) / 1e6 : null;
		return { actOk: t.http ? 'Internet działa.' : 'Maszyna nie widzi internetu.', netTest: { dns: !!t.dns, http: t.http || 0, latencyMs: t.latency != null ? t.latency * 1000 : null, mbps } };
	},
	sshPassword: async ({ request, locals }) => {
		const f = await request.formData();
		const on = f.get('on') === 'on' ? 'on' : 'off';
		if (on !== 'on' && on !== 'off') return fail(400, { actError: 'Zła wartość.' });
		return machineAct(locals, {
			cmd: `ssh-password ${on}`,
			label: on === 'on' ? 'Włącz logowanie hasłem przez SSH' : 'Wyłącz logowanie hasłem przez SSH',
			totp: f.get('totp'),
			ok: on === 'on' ? 'Logowanie hasłem przez SSH włączone.' : 'Logowanie hasłem przez SSH wyłączone. Panel dalej łączy się swoim kluczem.'
		});
	}
};
