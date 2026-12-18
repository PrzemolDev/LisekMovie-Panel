import { error, json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';

/** Changes between two versions of one app, e.g. ?repo=LisekMovieApp/LisekMovie-Desktop&base=v0.4.3&head=v0.4.4 */
export async function GET({ url }) {
	const { gh, collector } = app();
	const repo = url.searchParams.get('repo') ?? '';
	const base = url.searchParams.get('base') ?? '', head = url.searchParams.get('head') ?? '';
	const known = collector.get().repos.find((/** @type {any} */ r) => r.full_name === repo);
	if (!known) error(404, 'Nieznana aplikacja');
	const ok = (/** @type {string} */ t) => known.tags.includes(t) || known.releases.some((/** @type {any} */ r) => r.tag === t) || t === known.info?.branch;
	if (!ok(base) || !ok(head)) error(400, 'Nieznana wersja');
	try {
		const c = await gh.get(`repos/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`);
		return json({
			ahead: c.ahead_by, behind: c.behind_by, url: c.html_url, files: (c.files || []).length,
			commits: (c.commits || []).reverse().slice(0, 200).map((/** @type {any} */ x) => {
				const msg = String(x.commit?.message ?? '');
				const who = x.author?.login || x.commit?.author?.name || '';
				return { sha: x.sha.slice(0, 7), message: msg.split('\n')[0], author: who, byClaude: /claude/i.test(who) || /Co-Authored-By: Claude/i.test(msg), date: x.commit?.author?.date, url: x.html_url };
			})
		});
	} catch (e) {
		error(502, /** @type {any} */ (e).message);
	}
}
