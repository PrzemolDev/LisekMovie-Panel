// File manager in the allowed folders: libraries (from the server's database), uploads and database backups.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { forgetReads, machineAct, machineRead } from '#lib/server/machine.js';
import { pathArg } from '#lib/server/host.js';
import { cleanName, cleanPath, fsRoots, rootOf } from '#lib/server/files.js';
import { canDo } from '#lib/roles.js';

export async function load({ depends, url }) {
	depends('app:host');
	const { host, actionsEnabled } = app();
	if (!host.config.configured) return { configured: false };
	const h = host.get();
	if (!h.status?.rootHelper) return { configured: true, root: false };
	const fr = await fsRoots();
	const want = cleanPath(url.searchParams.get('p'));
	const root = want ? rootOf(fr.roots, want) : null;
	const dir = root && want ? want : fr.roots.find((r) => r.exists)?.path ?? null;
	const list = dir ? machineRead(`fs-ls ${pathArg(dir)}`, { ttlMs: 5000 }) : Promise.resolve(null);
	const trash = machineRead('fs-trash-list', { ttlMs: 10000 });
	// The server's library scans (queued, running, last finished): only shown for library folders.
	const scans = root?.kind === 'media' || (!want && fr.roots.some((r) => r.kind === 'media')) ? machineRead('lib-scans', { ttlMs: 4000 }) : Promise.resolve(null);
	return { configured: true, root: true, actionsEnabled, ...fr, dir, list, trash, scans };
}

/** @param {FormData} f @param {string} k */
const P = (f, k) => cleanPath(f.get(k));

/** Media and backups are the owner's data: removing from them needs an administrator and 2FA. */
async function kindOf(/** @type {string} */ path) {
	const { roots } = await fsRoots();
	return rootOf(roots, path)?.kind ?? null;
}

export const actions = {
	mkdir: async ({ request, locals }) => {
		const f = await request.formData();
		const dir = P(f, 'dir'), name = cleanName(f.get('name'));
		if (!dir || !name) return fail(400, { actError: 'Podaj nazwę folderu (bez „/”).' });
		return machineAct(locals, { cmd: `fs-mkdir ${pathArg(`${dir}/${name}`)}`, label: 'Nowy folder', target: `${dir}/${name}`, ok: `Folder „${name}” utworzony.` });
	},
	rename: async ({ request, locals }) => {
		const f = await request.formData();
		const path = P(f, 'path'), name = cleanName(f.get('name'));
		if (!path || !name) return fail(400, { actError: 'Podaj nową nazwę (bez „/”).' });
		return machineAct(locals, { cmd: `fs-rename ${pathArg(path)} ${pathArg('/' + name)}`, label: 'Zmień nazwę', target: `${path} → ${name}`, ok: `Nowa nazwa: „${name}”.` });
	},
	move: async ({ request, locals }) => {
		const f = await request.formData();
		const path = P(f, 'path'), to = P(f, 'to');
		if (!path || !to) return fail(400, { actError: 'Wybierz folder docelowy.' });
		return machineAct(locals, { cmd: `fs-move ${pathArg(path)} ${pathArg(to)}`, label: 'Przenieś', target: `${path} → ${to}`, ok: 'Przeniesione.' });
	},
	trash: async ({ request, locals }) => {
		const f = await request.formData();
		const path = P(f, 'path');
		if (!path) return fail(400, { actError: 'Zła ścieżka.' });
		const kind = await kindOf(path);
		const guarded = kind !== 'upload';
		if (guarded && !canDo(locals.user?.role, 'admin')) return fail(403, { actError: 'Pliki biblioteki i kopie usuwa tylko administrator.' });
		if (guarded && f.get('confirm') !== 'tak') return fail(400, { actError: 'Zaznacz, że na pewno chcesz przenieść to do kosza.' });
		const who = String(locals.user?.name ?? 'panel').replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 60) || 'panel';
		return machineAct(locals, { cmd: `fs-trash ${pathArg(path)} ${who}`, label: kind === 'media' ? 'Przenieś do kosza (biblioteka)' : 'Przenieś do kosza', target: path, totp: guarded ? f.get('totp') : false, ok: 'Przeniesione do kosza. Możesz to przywrócić niżej.' });
	},
	untrash: async ({ request, locals }) => {
		const f = await request.formData();
		const root = P(f, 'root'), id = String(f.get('id') ?? '');
		if (!root || !/^[0-9]{8}-[0-9]{6}-[0-9]{1,5}$/.test(id)) return fail(400, { actError: 'Zły element kosza.' });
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
