// Things looked up only when somebody asks: ?co=ekran|aktualizacje|bledy|sprzatanie.
import { error, json } from '@sveltejs/kit';
import { audit } from '#lib/server/db.js';
import { openPc } from '#lib/server/pc-gate.js';

const JOBS = /** @type {Record<string, [verb: string, log: string, ms: number]>} */ ({
	ekran: ['shot', 'Komputer: zrzut ekranu', 30000],
	aktualizacje: ['updates', 'Komputer: sprawdź aktualizacje', 240000],
	bledy: ['errors', 'Komputer: ostatnie błędy', 60000],
	sprzatanie: ['clean-scan', 'Komputer: co można posprzątać', 180000]
});

export async function GET({ url, locals, params }) {
	const what = url.searchParams.get('co') ?? '';
	if (!Object.hasOwn(JOBS, what)) error(400, 'Nieznane zadanie.');
	const [verb, log, ms] = JOBS[what];
	const { a, user, pc } = openPc(locals, params.pc, true, what === 'bledy');
	try {
		const r = await pc.job(verb, undefined, ms);
		audit(a.db, user.name, log, pc.name(), 'ok');
		return json(r);
	} catch (e) {
		const m = /** @type {Error} */ (e).message;
		audit(a.db, user.name, log, pc.name(), 'błąd: ' + m);
		error(409, m);
	}
}
