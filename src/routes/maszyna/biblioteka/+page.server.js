// The library as a whole: problems, the same film twice, space on the disks, what each device can play.
// It only reads the server's database; the two things it saves (hidden problems, disk limits) are the panel's own.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit, setSetting } from '#lib/server/db.js';
import { cleanPath, fsRoots } from '#lib/server/files.js';
import { LIMITS, diskLimitsOk, pathArg, setupCommand, useDiskLimits } from '#lib/server/host.js';
import { devices, forgetLibrary, health, hide, space, twice } from '#lib/server/library.js';
import { machineAct, machineRead } from '#lib/server/machine.js';
import { guessType } from '#lib/media-names.js';

const VIEWS = /** @type {Record<string, () => Promise<any>>} */ ({ stan: health, powtorki: twice, miejsce: space, urzadzenia: devices });

export async function load({ depends, url }) {
	depends('app:library');
	const { host, actionsEnabled } = app(), view = url.searchParams.get('widok') ?? '', v = view in VIEWS ? view : 'stan';
	if (!host.config.configured) return { configured: false, view: v };
	const st = host.get().status, agent = st?.agent ?? 0;
	if (st && (!st.rootHelper || agent < 13)) return { configured: true, view: v, old: true, own: setupCommand().startsWith('npm'), setup: [setupCommand(), setupCommand('--root')] };
	const [fr, types] = v === 'stan' ? await Promise.all([fsRoots(), machineRead('lib-types', { ttlMs: 60000 })]) : [{ roots: [] }, {}];
	const roots = fr.roots.filter((/** @type {any} */ r) => r.kind === 'media' && r.exists !== false).map((/** @type {any} */ r) => ({ label: r.label, path: r.path, type: /** @type {any} */ (types).libraries?.find((/** @type {any} */ l) => l.paths?.some((/** @type {string} */ p) => p.replace(/\/+$/, '') === r.path))?.type ?? guessType(r.label) })).filter((/** @type {any} */ r) => ['movies', 'tv_shows'].includes(r.type));
	return { configured: true, view: v, actionsEnabled, roots, limits: { warn: LIMITS.disk, bad: LIMITS.diskBad }, result: VIEWS[v]().catch((e) => ({ error: /** @type {Error} */ (e).message })) };
}

export const actions = {
	refresh: async () => { forgetLibrary(); return { fresh: true }; },
	hide: async ({ request, locals }) => {
		const f = await request.formData(), key = String(f.get('key') ?? '').slice(0, 1000), title = String(f.get('title') ?? '').slice(0, 300);
		if (!key.includes('|')) return fail(400, { actError: 'Nie wiadomo, co ukryć. Odśwież stronę.' });
		hide({ key, title }, locals.user?.name ?? '?');
		audit(app().db, locals.user?.name ?? '?', 'Ukryj problem biblioteki', title, 'ok');
		return { actOk: 'Ukryte. Znajdziesz to na dole strony i możesz pokazać z powrotem.' };
	},
	show: async ({ request, locals }) => {
		const f = await request.formData(), title = String(f.get('title') ?? '').slice(0, 300);
		hide({ key: String(f.get('key') ?? ''), title }, null);
		audit(app().db, locals.user?.name ?? '?', 'Pokaż ukryty problem biblioteki', title, 'ok');
		return { actOk: 'Problem znowu jest na liście.' };
	},
	scan: async ({ request, locals }) => {
		const dir = cleanPath((await request.formData()).get('dir'));
		if (!dir) return fail(400, { actError: 'Zła ścieżka.' });
		forgetLibrary();
		return machineAct(locals, { cmd: `lib-scan ${pathArg(dir)}`, label: 'Odśwież bibliotekę', target: dir, ok: 'Serwer przejrzy bibliotekę w ciągu minuty. Potem kliknij „Sprawdź jeszcze raz”.' });
	},
	limits: async ({ request, locals }) => {
		const f = await request.formData(), v = { disk: Number(f.get('warn')), diskBad: Number(f.get('bad')) };
		if (!diskLimitsOk(v)) return fail(400, { actError: 'Ostrzeżenie musi być od 50%, a alarm wyższy od ostrzeżenia i najwyżej 99%.' });
		setSetting(app().db, 'diskLimits', v);
		useDiskLimits(v);
		audit(app().db, locals.user?.name ?? '?', 'Progi zajętości dysków', `${v.disk}% i ${v.diskBad}%`, 'ok');
		return { actOk: `Zapisane. Panel ostrzeże od ${v.disk}%, a alarm podniesie od ${v.diskBad}%.` };
	}
};
