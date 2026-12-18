import { error, fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { mapRun } from '#lib/server/collector.js';
import { cancelCause, jobDetail, runVerdict, state } from '#lib/server/analyze.js';
import { ACTIONS, actionsFor, runAction } from '#lib/server/actions.js';
import { audit } from '#lib/server/db.js';
import { explainWriteError } from '#lib/server/github.js';

// Loaded on demand (not by the background loop): one run with its jobs, steps,
// error annotations and artifacts. Only repos from the panel's own list are allowed.
export async function load({ params }) {
	const { gh, collector, actionsEnabled } = app();
	const s = collector.get();
	const name = `${params.owner}/${params.repo}`.toLowerCase();
	const r = s.repos.find((/** @type {any} */ x) => x.full_name.toLowerCase() === name);
	if (!r) error(404, 'Nie ma takiej aplikacji na liście. Dodaj ją w Ustawieniach.');
	if (!/^\d{1,20}$/.test(params.id)) error(404, 'Nie ma takiego uruchomienia.');
	const n = r.full_name;
	try {
		const [rawRun, rawJobs, rawArtifacts] = await Promise.all([
			gh.get(`repos/${n}/actions/runs/${params.id}`),
			gh.get(`repos/${n}/actions/runs/${params.id}/jobs?per_page=100`),
			gh.get(`repos/${n}/actions/runs/${params.id}/artifacts?per_page=100`).catch(() => ({ artifacts: [] }))
		]);
		const run = mapRun(rawRun);
		const jobs = (rawJobs.jobs || []).map(jobDetail);
		// Error lines GitHub attached to failed jobs (compiler errors, test names). Max 5 jobs.
		const failed = jobs.filter((/** @type {any} */ j) => j.state === 'bad').slice(0, 5);
		const notes = await Promise.all(
			failed.map((/** @type {any} */ j) =>
				gh.get(`repos/${n}/check-runs/${j.id}/annotations?per_page=30`).then(
					(/** @type {any[]} */ a) => (a || []).filter((x) => x.annotation_level !== 'notice' && !/^Process completed with exit code \d+\.?$/.test(String(x.message || '').trim())).slice(0, 15).map((x) => ({ level: x.annotation_level, title: x.title || '', message: String(x.message || '').slice(0, 2000), path: x.path, line: x.start_line })),
					() => []
				)
			)
		);
		failed.forEach((/** @type {any} */ j, /** @type {number} */ i) => (j.annotations = notes[i]));
		const st = state(run);
		const same = (r.runs || []).filter((/** @type {any} */ y) => y.name === run.name);
		const forCause = jobs.map((/** @type {any} */ j) => ({ ...j, stepsDone: !j.neverStarted, runner: j.runner, queuedMinutes: j.queuedMinutes ?? 0, status: 'completed', conclusion: j.state === 'cancelled' ? 'cancelled' : 'success' }));
		const cause = st === 'cancelled' ? cancelCause(run, same, forCause) : null;
		const artifacts = (rawArtifacts.artifacts || []).map((/** @type {any} */ a) => ({ id: a.id, name: a.name, size: a.size_in_bytes, expired: a.expired, expires: a.expires_at, created: a.created_at }));
		return { repo: { full_name: n, label: r.label }, run: { ...run, state: st }, jobs, artifacts, cause, verdict: runVerdict(st, jobs, cause), actions: actionsEnabled ? actionsFor(st).map((k) => ({ key: k, ...ACTIONS[k] })) : [], actionsEnabled };
	} catch (e) {
		error(/** @type {any} */ (e).status === 404 ? 404 : 502, /** @type {Error} */ (e).message);
	}
}

export const actions = {
	act: async ({ params, request, locals }) => {
		const { gh, db, collector, actionsEnabled, writeToken } = app();
		if (!actionsEnabled) return fail(403, { actError: 'Akcje są wyłączone. Włącza je administrator (PANEL_ACTIONS=1 w pliku .env).' });
		const r = collector.get().repos.find((/** @type {any} */ x) => x.full_name.toLowerCase() === `${params.owner}/${params.repo}`.toLowerCase());
		if (!r || !/^\d{1,20}$/.test(params.id)) return fail(404, { actError: 'Nie ma takiego uruchomienia.' });
		const key = /** @type {keyof typeof ACTIONS} */ (String((await request.formData()).get('action') ?? ''));
		if (!(key in ACTIONS)) return fail(400, { actError: 'Nieznana akcja.' });
		const who = locals.user?.name ?? '?';
		const target = `${r.full_name} #${params.id}`;
		try {
			// Check the state again right before acting: the page may be a few minutes old.
			const st = state(await gh.get(`repos/${r.full_name}/actions/runs/${params.id}`, { fresh: true }));
			if (!actionsFor(st).includes(key)) {
				audit(db, who, ACTIONS[key].label, target, 'odrzucone: zmienił się stan');
				return fail(409, { actError: 'Stan tego uruchomienia się zmienił. Odśwież stronę i spróbuj jeszcze raz.' });
			}
			await runAction(gh, r.full_name, key, params.id, writeToken);
			audit(db, who, ACTIONS[key].label, target, 'ok');
			setTimeout(() => collector.refresh(), 3000);
			return { actOk: `Wysłane do GitHuba: ${ACTIONS[key].label.toLowerCase()}. Wynik pojawi się za chwilę.` };
		} catch (e) {
			const x = /** @type {any} */ (e);
			const msg = x.status ? explainWriteError(x.status, x.ghMessage) : x.message;
			audit(db, who, ACTIONS[key].label, target, `błąd: ${x.status ?? ''} ${x.ghMessage || x.message}`.trim());
			return fail(502, { actError: msg + (x.ghMessage ? ` (GitHub: „${x.ghMessage}”)` : '') });
		}
	}
};
