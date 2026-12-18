import { app } from '#lib/server/app.js';

export function load({ url }) {
	const s = app().collector.get();
	return {
		initialRepo: url.searchParams.get('repo') ?? '',
		repos: s.repos.filter((/** @type {any} */ r) => !r.error).map((/** @type {any} */ r) => ({
			full_name: r.full_name, label: r.label, kind: r.kind, branch: r.info.branch, versions: r.versions, versionIssues: r.versionIssues,
			ahead: r.ahead, next: r.next, releases: r.releases, tags: r.tags, ci: r.ci, url: r.info.url
		}))
	};
}
