// System services that failed: what they are, why they stopped (from their log), and buttons to fix them.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { explainAgent, unitInfo } from '#lib/server/host.js';
import { checkReauth } from '#lib/server/reauth.js';

const RESULT = /** @type {Record<string, string>} */ ({
	'exit-code': 'program zakończył się błędem',
	timeout: 'nie zdążył się uruchomić w wyznaczonym czasie',
	signal: 'został przerwany przez system',
	'core-dump': 'program uległ awarii',
	'start-limit-hit': 'padał za często, więc system przestał go uruchamiać',
	resources: 'zabrakło zasobów (pamięci, miejsca albo uprawnień)',
	watchdog: 'przestał odpowiadać',
	'exec-condition': 'nie spełnił warunków startu'
});

/** The most telling lines of a unit's log. @param {string} log */
const reasonLines = (log) => log.split('\n').filter((l) => /error|fail|denied|no space|not found|cannot|unable|refus|timed out|killed|invalid/i.test(l)).slice(-5);

export function load({ depends }) {
	depends('app:host');
	const { host, actionsEnabled } = app();
	if (!host.config.configured) return { configured: false };
	// Not awaited: the page shows at once and the list arrives when the machine answers.
	const units = host
		.call('units', 60000)
		.then((r) => ({
			root: !!r.root,
			failed: (r.failed ?? []).map((/** @type {any} */ u) => ({
				...u,
				info: unitInfo(u.unit),
				why: RESULT[u.result] ?? (u.result ? `wynik: ${u.result}` : ''),
				reason: reasonLines(u.log ?? ''),
				isServer: u.unit === host.get().status?.service?.name
			}))
		}))
		.catch((e) => ({ error: /** @type {Error} */ (e).message, root: false, failed: [] }));
	return { configured: true, actionsEnabled, units };
}

const ACT = /** @type {Record<string, {label: string, reauth: boolean}>} */ ({
	'unit-restart': { label: 'Uruchom usługę ponownie', reauth: false },
	'unit-reset': { label: 'Oznacz błąd usługi jako sprawdzony', reauth: false },
	'unit-disable': { label: 'Wyłącz usługę', reauth: true }
});

export const actions = {
	act: async ({ request, locals }) => {
		const { host, db, actionsEnabled } = app();
		if (!actionsEnabled) return fail(403, { err: 'Akcje są wyłączone (PANEL_ACTIONS=1 w pliku .env).' });
		const f = await request.formData();
		const a = String(f.get('a') ?? '');
		const unit = String(f.get('unit') ?? '');
		if (!(a in ACT) || !/^[A-Za-z0-9@._:-]{1,100}\.(service|timer|socket|mount)$/.test(unit)) return fail(400, { err: 'Nieznana akcja.' });
		const who = locals.user?.name ?? '?';
		if (ACT[a].reauth) {
			const bad = checkReauth(db, locals.user, f.get('totp'));
			if (bad) {
				audit(db, who, ACT[a].label, unit, 'odrzucone: zły kod 2FA');
				return fail(403, { err: bad, unit });
			}
		}
		try {
			const r = await host.call(`${a} ${unit}`, 90000);
			audit(db, who, ACT[a].label, unit, r?.ok ? 'ok' : 'odmowa: ' + r?.message);
			if (!r?.ok) return fail(409, { err: explainAgent(r?.message), unit });
			host.check().catch(() => {});
			return { ok: `${ACT[a].label}: zrobione.`, unit };
		} catch (e) {
			audit(db, who, ACT[a].label, unit, 'błąd: ' + /** @type {Error} */ (e).message);
			return fail(502, { err: /** @type {Error} */ (e).message, unit });
		}
	},
	logs: async ({ request }) => {
		const unit = String((await request.formData()).get('unit') ?? '');
		if (!/^[A-Za-z0-9@._:-]{1,100}\.(service|timer|socket|mount)$/.test(unit)) return fail(400, { err: 'Zła nazwa usługi.' });
		try {
			const r = await app().host.call(`unit-logs ${unit}`);
			if (!r?.ok) return fail(409, { err: explainAgent(r?.message), unit });
			return { log: String(r.text ?? ''), unit };
		} catch (e) {
			return fail(502, { err: /** @type {Error} */ (e).message, unit });
		}
	}
};
