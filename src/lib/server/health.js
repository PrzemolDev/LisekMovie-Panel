// Repo "health": security alerts, dependency updates, licence and docs. Plain-language checklist.

/**
 * Ask GitHub about one repo's health. Missing permission or a disabled feature is not an error.
 * @param {ReturnType<typeof import('./github.js').createGitHub>} gh
 * @param {string} n full name
 * @param {string} branch
 */
export async function loadHealth(gh, n, branch) {
	/** @param {Promise<any>} p */
	const opt = (p) => p.then((v) => ({ ok: true, status: 200, v }), (e) => ({ ok: false, status: Number(e.status ?? 0), msg: String(e.ghMessage ?? ''), v: null }));
	const [profile, depCfg, depCfg2, alerts, security] = await Promise.all([
		opt(gh.get(`repos/${n}/community/profile`)),
		opt(gh.get(`repos/${n}/contents/.github/dependabot.yml?ref=${encodeURIComponent(branch)}`)),
		opt(gh.get(`repos/${n}/contents/.github/dependabot.yaml?ref=${encodeURIComponent(branch)}`)),
		opt(gh.get(`repos/${n}/dependabot/alerts?state=open&per_page=100`)),
		opt(gh.get(`repos/${n}/contents/SECURITY.md?ref=${encodeURIComponent(branch)}`))
	]);
	const f = profile.v?.files ?? {};
	/** @type {Record<string, number>} */
	const sev = { critical: 0, high: 0, medium: 0, low: 0 };
	if (alerts.ok)
		for (const a of alerts.v || []) {
			const k = a.security_advisory?.severity ?? a.security_vulnerability?.severity ?? 'low';
			sev[k] = (sev[k] ?? 0) + 1;
		}
	return {
		percent: profile.v?.health_percentage ?? null,
		readme: !!f.readme,
		license: !!f.license,
		contributing: !!f.contributing,
		security: security.ok,
		dependabotConfig: depCfg.ok || depCfg2.ok,
		alerts: alerts.ok ? { ...sev, total: (alerts.v || []).length, url: `https://github.com/${n}/security/dependabot` } : { unknown: alerts.status === 403 && !/disabled/i.test(/** @type {any} */ (alerts).msg ?? '') ? 'permission' : 'off' }
	};
}

/**
 * Turn raw health data into a score and a to-do list.
 * @param {any} h from loadHealth
 * @param {any} r collector repo (info, pulls, workflows)
 */
export function healthReport(h, r) {
	/** @type {{level: 'ok'|'warn'|'bad'|'info', title: string, text: string}[]} */
	const items = [];
	if (!h) return { level: 'info', score: null, items, depPrs: 0 };
	const a = h.alerts;
	if (a.unknown === 'permission') items.push({ level: 'info', title: 'Alerty bezpieczeństwa: brak dostępu', text: 'Token panelu nie może czytać alertów Dependabota. Dodaj tokenowi uprawnienie „Dependabot alerts: Read-only”, żeby panel je pokazywał.' });
	else if (a.unknown) items.push({ level: 'info', title: 'Alerty bezpieczeństwa wyłączone', text: 'GitHub nie sprawdza tu bibliotek pod kątem znanych dziur. Można to włączyć w Settings → Code security (darmowe dla publicznych repo).' });
	else if (a.critical || a.high) items.push({ level: 'bad', title: `Ważne alerty bezpieczeństwa: ${a.critical + a.high}`, text: `Któraś z używanych bibliotek ma znaną dziurę (krytyczne: ${a.critical}, wysokie: ${a.high}). Trzeba ją zaktualizować. Pokaż to Claude’owi albo programiście.` });
	else if (a.total) items.push({ level: 'warn', title: `Drobne alerty bezpieczeństwa: ${a.total}`, text: 'Biblioteki mają mniej groźne znane problemy. Warto zaktualizować przy okazji.' });
	const depPrs = (r.pulls || []).filter((/** @type {any} */ p) => /dependabot|renovate/i.test(p.author || ''));
	if (depPrs.length) {
		const oldest = Math.max(...depPrs.map((/** @type {any} */ p) => Math.floor((Date.now() - new Date(p.created).getTime()) / 86400000)));
		items.push({ level: oldest > 30 ? 'warn' : 'info', title: `Aktualizacje bibliotek czekają: ${depPrs.length}`, text: `Dependabot przygotował gotowe zmiany (najstarsza ${oldest} dni). Jeśli testy przy nich są zielone, zwykle można je scalić.` });
	}
	if (!h.dependabotConfig) items.push({ level: 'info', title: 'Brak automatycznych aktualizacji bibliotek', text: 'Nie ma pliku .github/dependabot.yml, więc GitHub sam nie zaproponuje nowszych wersji bibliotek.' });
	if (!h.license) items.push({ level: 'warn', title: 'Brak licencji', text: 'Repo jest publiczne, ale nie mówi, na jakich zasadach można używać kodu. Dodaj plik LICENSE.' });
	if (!h.readme) items.push({ level: 'warn', title: 'Brak README', text: 'Strona repo nie ma opisu. Dodaj README.md.' });
	if (!r.info?.description) items.push({ level: 'info', title: 'Brak krótkiego opisu repo', text: 'Pole „About” na GitHubie jest puste (ustawia je właściciel organizacji).' });
	if (!h.security) items.push({ level: 'info', title: 'Brak SECURITY.md', text: 'Plik mówi, jak zgłaszać luki bezpieczeństwa. Przydatny, ale niekonieczny.' });
	if (!(r.workflows || []).length && r.kind !== 'other') items.push({ level: 'info', title: 'Brak automatycznych testów (CI)', text: 'Na głównej gałęzi nie widać żadnych uruchomień GitHub Actions.' });
	const pen = { bad: 30, warn: 12, info: 4, ok: 0 };
	const score = Math.max(0, 100 - items.reduce((s, i) => s + pen[i.level], 0));
	const level = items.some((i) => i.level === 'bad') ? 'bad' : items.some((i) => i.level === 'warn') ? 'warn' : 'ok';
	return { level, score, items, depPrs: depPrs.length, alerts: a, percent: h.percent };
}
