import { deviceHistory } from '#lib/server/devices.js';
// The server machine: state from the host agent over SSH, history, and two actions (restart, update).
import { fail } from '@sveltejs/kit';
import { actionsOff, app } from '#lib/server/app.js';
import { checkReauth } from '#lib/server/reauth.js';
import { RANGES, oldest, series } from '#lib/server/metrics.js';
import { audit } from '#lib/server/db.js';
import { HOST_ACTIONS, LIMITS, diagnoseUpdate, explainAgent, hostReport } from '#lib/server/host.js';

export async function load({ depends, url }) {
	depends('app:host');
	const { host, actionsEnabled, db } = app();
	const h = host.get();
	const { lisek } = app();
	const api = lisek.get();
	const stats = lisek.stats();
	const oldestT = oldest(db);
	const range = url.searchParams.get('zakres') ?? '24h';
	const hist = series(db, Object.hasOwn(RANGES,range) ? range : '24h', host.history());
	// Last update failed: read the end of its log and say why.
	let diagnosis = null;
	const u = h.status?.update;
	if (h.ok && u?.state === 'done' && u.exit !== 0) {
		const log = await host.call('update-log').then((r) => String(r?.text ?? ''), () => '');
		diagnosis = { ...diagnoseUpdate(log), tail: log.split('\n').slice(-40).join('\n') };
	}
	return {
		diagnosis,
		host: h,
		probe: { ok: api.ok, checkedAt: api.checkedAt, version: api.version },
		today: !stats.error && api.ok ? stats.daily?.totals ?? null : null,
		report: h.configured ? hostReport(h.status, h) : null,
		history: hist.points.filter(p => p.t >= host.historyStart()),
		devices: deviceHistory(db,h.status,Object.hasOwn(RANGES,range) ? range : '24h'),
		historyGap: hist.gap,
		range: Object.hasOwn(RANGES,range) ? range : '24h',
		ranges: Object.entries(RANGES).map(([key, r]) => ({ key, label: r.label, has: key === '24h' || (oldestT != null && oldestT <= Date.now() - r.ms / 3) })),
		limits: LIMITS,
		actionsEnabled,
		actions: Object.entries(HOST_ACTIONS).map(([key, a]) => ({ key, ...a }))
	};
}

export const actions = {
	check: async () => {
		await app().host.check();
		return { checked: true };
	},
	act: async ({ request, locals }) => {
		const { host, db, actionsEnabled } = app();
		if (!actionsEnabled) return fail(403, { actError: actionsOff() });
		if (!host.config.configured) return fail(400, { actError: 'Maszyna nie jest ustawiona (LISEK_HOST_SSH w pliku .env).' });
		const f = await request.formData();
		const key = /** @type {keyof typeof HOST_ACTIONS} */ (String(f.get('action') ?? ''));
		if (!(key in HOST_ACTIONS)) return fail(400, { actError: 'Nieznana akcja.' });
		const who = locals.user?.name ?? '?';
		const target = host.config.name || host.config.target;
		if (key === 'server-stop') {
			const bad = checkReauth(db, locals.user, f.get('totp'));
			if (bad) {
				audit(db, who, HOST_ACTIONS[key].label, target, 'odrzucone: zły kod 2FA');
				return fail(403, { actError: bad });
			}
		}
		try {
			const r = await host.act(key);
			if (r?.ok === false) {
				audit(db, who, HOST_ACTIONS[key].label, target, 'odmowa: ' + r.message);
				return fail(409, { actError: explainAgent(r.message) });
			}
			audit(db, who, HOST_ACTIONS[key].label, target, 'ok');
			const OK = /** @type {Record<string, string>} */ ({ update: 'Aktualizacja ruszyła. Postęp widać niżej, w dzienniku aktualizacji na żywo.', 'update-lowmem': 'Oszczędna aktualizacja ruszyła. Postęp widać niżej.', restart: 'Serwer uruchomiony ponownie.', 'server-stop': 'Serwer zatrzymany.', 'server-start': 'Serwer uruchomiony.' });
			return { actOk: OK[key] ?? 'Zrobione.' };
		} catch (e) {
			const m = /** @type {Error} */ (e).message;
			audit(db, who, HOST_ACTIONS[key].label, target, 'błąd: ' + m);
			return fail(502, { actError: m });
		}
	},
	/** Put the server checkout's local edits aside (git stash), so the update can pull. */
	stash: async ({ locals }) => {
		const { host, db, actionsEnabled } = app();
		if (!actionsEnabled) return fail(403, { actError: actionsOff() });
		const who = locals.user?.name ?? '?';
		try {
			const r = await host.call('git-stash');
			audit(db, who, 'Odłóż lokalne zmiany w kodzie serwera (git stash)', host.config.target, r?.ok ? 'ok' : 'odmowa: ' + r?.message);
			if (!r?.ok) return fail(409, { actError: explainAgent(r?.message) });
			return { actOk: 'Lokalne zmiany odłożone (git stash). Teraz uruchom aktualizację jeszcze raz.' };
		} catch (e) {
			return fail(502, { actError: /** @type {Error} */ (e).message });
		}
	}
};
