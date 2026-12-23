import { fail } from '@sveltejs/kit';
import { actionsOff, app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { checkReauth } from '#lib/server/reauth.js';
import { explainWriteError } from '#lib/server/github.js';
import { releaseReadiness } from '#lib/server/analyze.js';

export function load({ url }) {
	const { collector, actionsEnabled } = app();
	const s = collector.get();
	return {
		initialRepo: url.searchParams.get('repo') ?? '',
		actionsEnabled,
		repos: s.repos.filter((/** @type {any} */ r) => !r.error).map((/** @type {any} */ r) => ({
			full_name: r.full_name, label: r.label, kind: r.kind, icon: r.icon, branch: r.info.branch, versions: r.versions, versionIssues: r.versionIssues,
			ahead: r.ahead, next: r.next, releases: r.releases, tags: r.tags, ci: r.ci, url: r.info.url, readiness: r.readiness
		}))
	};
}

export const actions = {
	// Create the version tag on the newest commit of main. The repo's release workflow
	// then builds and publishes the files, the same as a tag pushed from a computer.
	release: async ({ request, locals }) => {
		const { gh, db, collector, actionsEnabled, writeToken } = app();
		if (!actionsEnabled) return fail(403, { relError: actionsOff() });
		const f = await request.formData();
		const repo = String(f.get('repo') ?? '');
		const who = locals.user?.name ?? '?';
		const bad = checkReauth(db, locals.user, f.get('totp'));
		if (bad) {
			audit(db, who, 'wydanie wersji', repo, 'odrzucone: złe potwierdzenie');
			return fail(403, { relError: bad });
		}
		const r = collector.get().repos.find((/** @type {any} */ x) => x.full_name === repo && !x.error);
		if (!r) return fail(404, { relError: 'Nie ma takiej aplikacji na liście.' });
		const rd = releaseReadiness(r);
		const target = `${r.full_name} ${rd.tag ?? '?'}`;
		if (!rd.ready || !rd.tag || !rd.sha || rd.tag !== String(f.get('tag') ?? '') || rd.sha !== String(f.get('sha') ?? '')) {
			audit(db, who, 'wydanie wersji', target, 'odrzucone: nie gotowe albo zmienił się stan');
			return fail(409, { relError: 'Stan się zmienił albo wersja nie jest gotowa. Odśwież stronę i sprawdź listę jeszcze raz.' });
		}
		try {
			// Somebody may have pushed in the meantime: tag only the commit the checklist was about.
			const now = await gh.get(`repos/${r.full_name}/commits/${encodeURIComponent(r.info.branch)}`, { fresh: true });
			if (now.sha !== rd.sha) {
				audit(db, who, 'wydanie wersji', target, 'odrzucone: nowa zmiana w kodzie');
				return fail(409, { relError: 'W międzyczasie pojawiła się nowa zmiana w kodzie. Poczekaj, aż jej testy przejdą, i spróbuj jeszcze raz.' });
			}
			await gh.post(`repos/${r.full_name}/git/refs`, { ref: `refs/tags/${rd.tag}`, sha: rd.sha }, writeToken);
			audit(db, who, 'wydanie wersji', target, `ok (commit ${rd.shaShort})`);
			setTimeout(() => collector.refresh(true), 4000);
			return { relOk: `Utworzono tag ${rd.tag}. GitHub buduje teraz pliki wydania. Postęp zobaczysz w Testach (CI), a gotowe wydanie pojawi się tutaj za kilkanaście minut.` };
		} catch (e) {
			const x = /** @type {any} */ (e);
			const msg = x.status ? explainWriteError(x.status, x.ghMessage) : x.message;
			audit(db, who, 'wydanie wersji', target, `błąd: ${x.status ?? ''} ${x.ghMessage || x.message}`.trim());
			const hint = x.status === 403 || x.status === 404 ? ' Do wydawania token potrzebuje zapisu do kodu (token klasyczny: „repo”; fine-grained: „Contents: Read and write”).' : '';
			return fail(502, { relError: msg + hint + (x.ghMessage ? ` (GitHub: „${x.ghMessage}”)` : '') });
		}
	}
};
