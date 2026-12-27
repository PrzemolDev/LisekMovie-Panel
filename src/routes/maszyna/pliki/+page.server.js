// File manager in the allowed folders: libraries (from the server's database), uploads and database backups.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { forgetReads, machineAct, machineRead } from '#lib/server/machine.js';
import { pathArg } from '#lib/server/host.js';
import { backupBlock, cleanName, cleanPath, fsRoots, rootOf } from '#lib/server/files.js';
import { canDo } from '#lib/roles.js';
import { checkReauth } from '#lib/server/reauth.js';
import { guessType } from '#lib/media-names.js';

export async function load({ depends, url }) {
	depends('app:host');
	const { host, actionsEnabled } = app();
	if (!host.config.configured) return { configured: false };
	const h = host.get();
	if (!h.status?.rootHelper) return { configured: true, root: false };
	const [fr, types] = await Promise.all([fsRoots(), machineRead('lib-types', { ttlMs: 60000 })]);
	const typeOf = (/** @type {any} */ r) => (types.libraries ?? []).find((/** @type {any} */ l) => l.paths?.some((/** @type {string} */ p) => p.replace(/\/+$/, '') === r.path))?.type ?? guessType(r.label);
	const roots = fr.roots.map((r) => ({ ...r, type: r.kind === 'media' ? typeOf(r) : null }));
	const want = cleanPath(url.searchParams.get('p'));
	const root = want ? rootOf(fr.roots, want) : null;
	const dir = root && want ? want : fr.roots.find((r) => r.exists)?.path ?? null;
	const list = dir ? machineRead(`fs-ls ${pathArg(dir)}`, { ttlMs: 5000 }) : Promise.resolve(null);
	const trash = machineRead('fs-trash-list', { ttlMs: 10000 });
	// The server's library scans (queued, running, last finished): only shown for library folders.
	const scans = root?.kind === 'media' || (!want && fr.roots.some((r) => r.kind === 'media')) ? machineRead('lib-scans', { ttlMs: 4000 }) : Promise.resolve(null);
	return { configured: true, root: true, actionsEnabled, ...fr, roots, canView: (h.status?.agent ?? 0) >= 12, agent: h.status?.agent ?? 0, dir, list, trash, scans };
}

/** @param {FormData} f @param {string} k */
const P = (f, k) => cleanPath(f.get(k));

/** Media and backups are the owner's data: removing from them needs an administrator and 2FA. */
async function kindOf(/** @type {string} */ path) {
	const { roots } = await fsRoots();
	return rootOf(roots, path)?.kind ?? null;
}

/** Every "path" field, checked; a wrong one spoils the whole request. @param {FormData} f */
function many(f) {
	const p = f.getAll('path').map(cleanPath);
	return p.includes(null) || p.length > 500 ? [] : /** @type {string[]} */ ([...new Set(p)]);
}

/** Run an action for each path and sum it up in one answer. @param {string[]} paths @param {(p: string, i: number) => Promise<any>} run @param {string} done */
async function each(paths, run, done) {
	let ok = 0;
	/** @type {any} */
	let bad = null, last = null;
	for (const [i, p] of paths.entries()) {
		last = await run(p, i);
		if (last?.actOk) ok++;
		else bad ??= { name: p.split('/').pop(), r: last };
	}
	if (paths.length === 1) return last;
	if (bad) return fail(409, { actError: `${done}: ${ok} z ${paths.length}. Nie udało się: „${bad.name}”. ${bad.r?.data?.actError ?? ''}`.trim() });
	return { actOk: `${done}: ${ok}.` };
}

export const actions = {
	mkdir: async ({ request, locals }) => {
		const f = await request.formData();
		const dir = P(f, 'dir'), name = cleanName(f.get('name'));
		if (!dir || !name) return fail(400, { actError: 'Podaj nazwę folderu (bez „/”).' });
		const no = await backupBlock(locals.user, [dir]);
		if (no) return fail(403, { actError: no });
		return machineAct(locals, { cmd: `fs-mkdir ${pathArg(`${dir}/${name}`)}`, label: 'Nowy folder', target: `${dir}/${name}`, ok: `Folder „${name}” utworzony.` });
	},
	rename: async ({ request, locals }) => {
		const f = await request.formData();
		const path = P(f, 'path'), name = cleanName(f.get('name'));
		if (!path || !name) return fail(400, { actError: 'Podaj nową nazwę (bez „/”).' });
		const no = await backupBlock(locals.user, [path]);
		if (no) return fail(403, { actError: no });
		return machineAct(locals, { cmd: `fs-rename ${pathArg(path)} ${pathArg('/' + name)}`, label: 'Zmień nazwę', target: `${path} → ${name}`, ok: `Nowa nazwa: „${name}”.` });
	},
	// One or many "path" fields: the page moves and removes several things at once.
	move: async ({ request, locals }) => {
		const f = await request.formData();
		const paths = many(f), to = P(f, 'to');
		if (!paths.length || !to) return fail(400, { actError: 'Wybierz folder docelowy.' });
		const no = await backupBlock(locals.user, [...paths, to]);
		if (no) return fail(403, { actError: no });
		return each(paths, (path) => machineAct(locals, { cmd: `fs-move ${pathArg(path)} ${pathArg(to)}`, label: 'Przenieś', target: `${path} → ${to}`, timeoutMs: 3600000, ok: 'Przeniesione.' }), 'Przeniesione');
	},
	trash: async ({ request, locals }) => {
		const f = await request.formData();
		const paths = many(f);
		if (!paths.length) return fail(400, { actError: 'Zła ścieżka.' });
		const kinds = await Promise.all(paths.map(kindOf));
		const guarded = kinds.some((k) => k !== 'upload');
		if (guarded && !canDo(locals.user?.role, 'admin')) return fail(403, { actError: 'Pliki biblioteki i kopie usuwa tylko administrator.' });
		if (guarded && f.get('confirm') !== 'tak') return fail(400, { actError: 'Zaznacz, że na pewno chcesz przenieść to do kosza.' });
		if (guarded && app().actionsEnabled) {
			const bad = checkReauth(app().db, locals.user, f.get('totp'));
			if (bad) {
				audit(app().db, locals.user?.name ?? '?', 'Przenieś do kosza', paths.join(', ').slice(0, 1000), 'odrzucone: zły kod 2FA');
				return fail(403, { actError: bad });
			}
		}
		const who = String(locals.user?.name ?? 'panel').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 60) || 'panel';
		return each(paths, (path, i) => machineAct(locals, { cmd: `fs-trash ${pathArg(path)} ${who}`, label: kinds[i] === 'media' ? 'Przenieś do kosza (biblioteka)' : 'Przenieś do kosza', target: path, totp: false, ok: 'Przeniesione do kosza. Możesz to przywrócić.' }), 'Przeniesione do kosza');
	},
	untrash: async ({ request, locals }) => {
		const f = await request.formData();
		const root = P(f, 'root'), id = String(f.get('id') ?? '');
		if (!root || !/^[0-9]{8}-[0-9]{6}-[0-9]{1,5}$/.test(id)) return fail(400, { actError: 'Zły element kosza.' });
		const no = await backupBlock(locals.user, [root]);
		if (no) return fail(403, { actError: no });
		return machineAct(locals, { cmd: `fs-untrash ${pathArg(root)} ${id}`, label: 'Przywróć z kosza', target: `${root} ${id}`, ok: 'Przywrócone na stare miejsce.' });
	},
	purge: async ({ request, locals }) => {
		const f = await request.formData();
		const root = P(f, 'root'), id = String(f.get('id') ?? '');
		if (!root || !/^[0-9]{8}-[0-9]{6}-[0-9]{1,5}$/.test(id)) return fail(400, { actError: 'Zły element kosza.' });
		if (f.get('confirm') !== 'tak') return fail(400, { actError: 'Zaznacz, że rozumiesz, że tego nie da się cofnąć.' });
		return machineAct(locals, { cmd: `fs-purge ${pathArg(root)} ${id}`, label: 'Usuń na zawsze z kosza', target: `${root} ${id}`, totp: f.get('totp'), ok: 'Usunięte na zawsze.' });
	},
	permCheck: async ({ request }) => {
		const dir = P(await request.formData(), 'dir');
		if (!dir) return fail(400, { actError: 'Zła ścieżka.' });
		forgetReads();
		const r = await machineRead(`fs-perm check ${pathArg(dir)}`, { timeoutMs: 120000 });
		if (r.error) return fail(409, { actError: r.error });
		return { perm: { dir, ...r } };
	},
	scan: async ({ request, locals }) => {
		const dir = P(await request.formData(), 'dir');
		if (!dir) return fail(400, { actError: 'Zła ścieżka.' });
		return machineAct(locals, { cmd: `lib-scan ${pathArg(dir)}`, label: 'Odśwież bibliotekę', target: dir, ok: 'Serwer przejrzy bibliotekę w ciągu minuty. Postęp widać niżej.' });
	},
	permFix: async ({ request, locals }) => {
		const dir = P(await request.formData(), 'dir');
		if (!dir) return fail(400, { actError: 'Zła ścieżka.' });
		return machineAct(locals, { cmd: `fs-perm fix ${pathArg(dir)}`, label: 'Napraw uprawnienia', target: dir, timeoutMs: 300000, ok: 'Uprawnienia naprawione. Serwer może teraz czytać te pliki.' });
	}
};
