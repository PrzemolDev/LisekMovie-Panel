// The LisekMovie server on the machine: is a newer version waiting, database backups (make, restore)
// and the server's non-secret settings from its .env (change with a preview, undo).
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { envArg } from '#lib/server/host.js';
import { ENV_FIELDS, backupInfo, machineAct, machineRead } from '#lib/server/machine.js';

export function load({ depends }) {
	depends('app:host');
	const { host, actionsEnabled } = app();
	if (!host.config.configured) return { configured: false };
	const h = host.get();
	// Not awaited: the page shows at once and these arrive when the machine answers (SvelteKit streams them).
	const backups = machineRead('db-backups', { ttlMs: 30000 }).then((b) => (b.error ? { error: b.error } : { ...b, files: (b.files ?? []).map((/** @type {any} */ f) => ({ ...f, ...backupInfo(f.name) })) }));
	const env = machineRead('env-get', { ttlMs: 30000 });
	const install = h.status?.rootHelper ? machineRead('install-info', { ttlMs: 5 * 60000 }) : null;
	const job = machineRead('job-log').then((j) => (j.error ? null : { ...j.job, text: String(j.text ?? '') }));
	return {
		configured: true,
		actionsEnabled,
		agent: h.status?.agent ?? 0,
		root: h.status ? !!h.status.rootHelper : null,
		// Known only while the machine answers: the last known state would say "running" for a machine that is off.
		service: h.ok ? (h.status?.service ?? null) : null,
		offline: !h.ok,
		update: h.status?.update ?? null,
		backups,
		env,
		install,
		fields: ENV_FIELDS.map(({ re, ...f }) => f),
		job
	};
}

/** Changed settings from the form, checked against each field's rule. @param {FormData} f @param {Record<string, string|null>} now */
function changes(f, now) {
	/** @type {{key: string, label: string, from: string|null, to: string}[]} */
	const out = [];
	/** @type {string[]} */
	const bad = [];
	for (const fl of ENV_FIELDS) {
		if (!f.has(fl.key)) continue;
		const to = fl.bool ? (f.get(fl.key) === '1' ? '1' : '0') : String(f.get(fl.key) ?? '').trim();
		const from = now[fl.key] ?? null;
		if (to === (from ?? fl.def)) continue;
		if (!fl.re.test(to) || to.includes('..')) bad.push(fl.label);
		else out.push({ key: fl.key, label: fl.label, from, to });
	}
	return { out, bad };
}

export const actions = {
	check: async ({ locals }) =>
		machineAct(locals, { cmd: 'server-check', label: 'Sprawdź, czy jest nowsza wersja serwera', ok: 'Sprawdzone.', timeoutMs: 300000 }).then((r) => {
			const res = /** @type {any} */ (r).result ?? /** @type {any} */ (r).data?.result;
			if (!res) return r;
			return { checkOk: res.available ? 'Jest nowsza wersja serwera.' : 'Serwer jest aktualny.', available: !!res.available, checkText: String(res.text ?? '') };
		}),
	backup: async ({ locals }) => machineAct(locals, { cmd: 'db-backup', label: 'Zrób kopię bazy danych', ok: 'Kopia bazy ruszyła. Postęp widać niżej.' }),
	/** Restore a copy into a temporary database, count what is in it and remove it. The real one is not touched. */
	test: async ({ request, locals }) => {
		const name = String((await request.formData()).get('name') ?? '');
		if (!/^lisekmovie-db-[A-Za-z0-9._+-]{1,120}\.sql\.gz$/.test(name)) return fail(400, { actError: 'Zła nazwa kopii.' });
		return machineAct(locals, { cmd: `db-test ${name}`, label: 'Wypróbuj kopię bazy', target: name, ok: 'Próba ruszyła. Wynik pojawi się niżej.' });
	},
	restore: async ({ request, locals }) => {
		const f = await request.formData();
		const name = String(f.get('name') ?? '');
		if (!/^lisekmovie-db-[A-Za-z0-9._+-]{1,120}\.sql\.gz$/.test(name)) return fail(400, { actError: 'Zła nazwa kopii.' });
		return machineAct(locals, { cmd: `db-restore ${name}`, label: 'Przywróć bazę danych z kopii', target: name, totp: f.get('totp'), wait: 'Masz 30 sekund, żeby to anulować.', ok: 'Przywracanie ruszyło. Postęp widać niżej. Najpierw powstaje kopia obecnej bazy.' });
	},
	preview: async ({ request }) => {
		const env = await machineRead('env-get');
		if (env.error) return fail(502, { actError: env.error });
		const { out, bad } = changes(await request.formData(), env.values ?? {});
		if (bad.length) return fail(400, { actError: `Niepoprawna wartość: ${bad.join(', ')}.` });
		return { preview: out };
	},
	save: async ({ request, locals }) => {
		const f = await request.formData();
		const env = await machineRead('env-get');
		if (env.error) return fail(502, { actError: env.error });
		const { out, bad } = changes(f, env.values ?? {});
		if (bad.length) return fail(400, { actError: `Niepoprawna wartość: ${bad.join(', ')}.` });
		if (!out.length) return { actOk: 'Nic się nie zmieniło.' };
		for (const c of out) {
			const r = await machineAct(locals, { cmd: `env-set ${c.key} ${envArg(c.to)}`, label: 'Zmień ustawienie serwera', target: `${c.key}: ${c.from ?? '(brak)'} → ${c.to || '(puste)'}`, ok: '' });
			if ('status' in r) return r;
		}
		if (f.get('restart') === '1') {
			const r = await machineAct(locals, { cmd: 'restart', label: 'Uruchom serwer ponownie (po zmianie ustawień)', ok: '' });
			if ('status' in r) return fail(409, { actError: `Ustawienia zapisane, ale serwer nie uruchomił się ponownie: ${/** @type {any} */ (r).data?.actError}` });
			return { actOk: 'Zapisane. Serwer uruchomiony ponownie z nowymi ustawieniami.' };
		}
		return { actOk: 'Zapisane. Zadziałają po ponownym uruchomieniu serwera.' };
	},
	undo: async ({ locals }) => {
		const r = await machineAct(locals, { cmd: 'env-undo', label: 'Cofnij ostatnią zmianę ustawień serwera', ok: '' });
		if ('status' in r) return r;
		const rs = await machineAct(locals, { cmd: 'restart', label: 'Uruchom serwer ponownie (po cofnięciu ustawień)', ok: '' });
		if ('status' in rs) return fail(409, { actError: 'Zmiana cofnięta, ale serwer nie uruchomił się ponownie.' });
		return { actOk: 'Cofnięte. Serwer działa z poprzednimi ustawieniami.' };
	}
};
