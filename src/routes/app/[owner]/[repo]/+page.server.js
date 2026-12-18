import { error } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';

export function load({ params }) {
	const s = app().collector.get();
	const name = `${params.owner}/${params.repo}`.toLowerCase();
	const r = s.repos.find((/** @type {any} */ x) => x.full_name.toLowerCase() === name);
	if (!r) error(404, 'Nie ma takiej aplikacji na liście. Dodaj ją w Ustawieniach.');
	return { r, attention: s.attention.filter((/** @type {any} */ a) => a.repo === r.full_name || a.labels?.includes(r.label)) };
}
