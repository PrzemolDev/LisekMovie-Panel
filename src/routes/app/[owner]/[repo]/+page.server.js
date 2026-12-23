import { error, fail } from '@sveltejs/kit';
import { actionsOff, app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { repoProblem } from '#lib/server/analyze.js';
import { explainWriteError } from '#lib/server/github.js';
import { manualWorkflows, readInputs } from '#lib/server/dispatch.js';

/** @param {{owner: string, repo: string}} params */
function findRepo(params) {
	const s = app().collector.get();
	const name = `${params.owner}/${params.repo}`.toLowerCase();
	return { s, r: s.repos.find((/** @type {any} */ x) => x.full_name.toLowerCase() === name) };
}

export async function load({ params }) {
	const { s, r } = findRepo(params);
	if (!r) error(404, 'Nie ma takiej aplikacji na liście. Dodaj ją w Ustawieniach.');
	const { gh, actionsEnabled } = app();
	/** @type {any[]} */
	let manual = [];
	if (actionsEnabled && !r.error) manual = await manualWorkflows(gh, r.full_name, r.info?.branch || 'main').catch(() => []);
	return { r, problem: r.error ? repoProblem(r.error) : null, attention: s.attention.filter((/** @type {any} */ a) => a.repo === r.full_name || a.labels?.includes(r.label)), manual, actionsEnabled };
}

export const actions = {
	dispatch: async ({ params, request, locals }) => {
		const { gh, db, collector, actionsEnabled, writeToken } = app();
		if (!actionsEnabled) return fail(403, { dispatchError: actionsOff() });
		const { r } = findRepo(params);
		if (!r || r.error) return fail(404, { dispatchError: 'Nie ma takiej aplikacji.' });
		const f = await request.formData();
		const branch = r.info?.branch || 'main';
		const wf = (await manualWorkflows(gh, r.full_name, branch)).find((w) => String(w.id) === String(f.get('workflow')));
		if (!wf) return fail(400, { dispatchError: 'Tego workflow nie da się uruchomić ręcznie.' });
		const { values, problem } = readInputs(wf.inputs, f);
		if (problem) return fail(400, { dispatchError: problem, workflow: wf.id });
		const who = locals.user?.name ?? '?';
		const target = `${r.full_name} ${wf.name} (${branch})${Object.keys(values).length ? ' ' + JSON.stringify(values) : ''}`;
		try {
			await gh.post(`repos/${r.full_name}/actions/workflows/${wf.id}/dispatches`, { ref: branch, inputs: values }, writeToken);
			audit(db, who, 'uruchomienie ręczne', target, 'ok');
			setTimeout(() => collector.refresh(), 4000);
			return { dispatchOk: `Uruchomiono „${wf.name}”. Pojawi się w Testach (CI) za kilka sekund.`, workflow: wf.id };
		} catch (e) {
			const x = /** @type {any} */ (e);
			const msg = x.status ? explainWriteError(x.status, x.ghMessage) : x.message;
			audit(db, who, 'uruchomienie ręczne', target, `błąd: ${x.status ?? ''} ${x.ghMessage || x.message}`.trim());
			return fail(502, { dispatchError: msg + (x.ghMessage ? ` (GitHub: „${x.ghMessage}”)` : ''), workflow: wf.id });
		}
	}
};
