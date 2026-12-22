import { app } from '#lib/server/app.js';

export function load() {
	const s = app().collector.get();
	return { repos: s.repos.filter((/** @type {any} */ r) => !r.error).map((/** @type {any} */ r) => ({ full_name: r.full_name, label: r.label, kind: r.kind, icon: r.icon, health: r.health, license: r.info?.license ?? null })) };
}
