import { app } from '#lib/server/app.js';

export function load() {
	const s = app().collector.get();
	return {
		ready: s.ready,
		summary: s.summary,
		attention: s.attention,
		repos: s.repos.map((/** @type {any} */ r) => ({
			full_name: r.full_name, label: r.label, kind: r.kind, kindName: r.kindName, icon: r.icon, what: r.what, pinned: r.pinned,
			error: r.error ?? null, ci: r.ci, url: r.info?.url, pushed: r.info?.pushed, branch: r.info?.branch,
			release: r.release ? { tag: r.release.tag, date: r.release.date, url: r.release.url, pre: r.release.pre, files: r.release.assets.length } : null,
			versions: r.versions, ahead: r.ahead ?? 0,
			workflows: (r.workflows ?? []).filter((/** @type {any} */ w) => w.counted).map((/** @type {any} */ w) => ({ name: w.name, history: w.history.map((/** @type {any} */ x) => ({ id: x.id, status: x.status, conclusion: x.conclusion, url: x.url, title: x.title, created: x.created, sha: x.sha })) }))
		})),
		events: s.events.slice(0, 200)
	};
}
