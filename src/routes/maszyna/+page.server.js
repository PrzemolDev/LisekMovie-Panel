// The server machine: state from the host agent over SSH, history, and two actions (restart, update).
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { HOST_ACTIONS, LIMITS, diagnoseUpdate, explainAgent, hostReport } from '#lib/server/host.js';

/** Average the minute samples into 5-minute buckets for the charts. @param {any[]} h */
function buckets(h, ms = 5 * 60000) {
	/** @type {Map<number, any[]>} */
	const m = new Map();
	for (const p of h) {
		const k = Math.floor(p.t / ms) * ms;
		(m.get(k) ?? m.set(k, []).get(k))?.push(p);
	}
	const avg = (/** @type {any[]} */ a, /** @type {string} */ f) => {
		const v = a.map((x) => x[f]).filter((x) => x != null);
		return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
	};
	return [...m].map(([t, a]) => ({ t: t + ms / 2, cpu: avg(a, 'cpu'), mem: avg(a, 'mem'), temp: avg(a, 'temp'), rx: avg(a, 'rx'), tx: avg(a, 'tx'), gpu: avg(a, 'gpu') }));
}

export async function load({ depends }) {
	depends('app:host');
	const { host, actionsEnabled } = app();
	const h = host.get();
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
		report: h.configured ? hostReport(h.status, h) : null,
		history: buckets(host.history()),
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
		if (!actionsEnabled) return fail(403, { actError: 'Akcje są wyłączone. Włącza je administrator (PANEL_ACTIONS=1 w pliku .env).' });
		if (!host.config.configured) return fail(400, { actError: 'Maszyna nie jest ustawiona (LISEK_HOST_SSH w pliku .env).' });
		const f = await request.formData();
		const key = /** @type {keyof typeof HOST_ACTIONS} */ (String(f.get('action') ?? ''));
		if (!(key in HOST_ACTIONS)) return fail(400, { actError: 'Nieznana akcja.' });
		const who = locals.user?.name ?? '?';
		const target = host.config.name || host.config.target;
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
		if (!actionsEnabled) return fail(403, { actError: 'Akcje są wyłączone (PANEL_ACTIONS=1 w pliku .env).' });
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
