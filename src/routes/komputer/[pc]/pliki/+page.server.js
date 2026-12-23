// Files of this computer: the list and the changes. Reading and sending the files themselves is in the folders next to it.
import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { gateState, onlyHere, openPc } from '#lib/server/pc-gate.js';
import { explainFs } from '#lib/server/pc-files.js';
import { checkReauth } from '#lib/server/reauth.js';
import { plural } from '#lib/format.js';

export async function load({ locals, url, depends, params }) {
	onlyHere(params.pc);
	depends('app:pc');
	const gate = gateState(locals);
	if (!gate.open) return { gate, places: [], list: null, dir: '', error: null };
	const { user, pc, a } = openPc(locals, params.pc);
	const places = await a.pcFiles.places();
	const dir = url.searchParams.get('p') || places[0]?.path || '';
	try {
		const list = await a.pcFiles.list(dir);
		// Looking around is written down too, once per folder rather than at every refresh of the page.
		if (seen.get(user.id) !== list.path) {
			seen.set(user.id, list.path);
			audit(a.db, user.name, 'Pliki: otwarto folder', `${pc.name()}: ${list.path}`, 'ok');
		}
		return { gate, places, list, dir: list.path, error: null };
	} catch (e) {
		return { gate, places, list: null, dir, error: explainFs(e, 'Otwarcie folderu') };
	}
}
/** @type {Map<number, string>} */
const seen = new Map();

const many = (/** @type {number} */ n) => `${n} ${plural(n, 'rzecz', 'rzeczy', 'rzeczy')}`;
/** One change: checked, done, written to the log. @param {any} event @param {string} what @param {(f: FormData, files: import('#lib/server/pc-files.js').createPcFiles extends (...a: any) => infer R ? R : never) => Promise<string>} run @param {boolean} [code] ask for the key again */
async function change({ request, locals, params }, what, run, code = false) {
	const { a, user, pc } = openPc(locals, params.pc);
	const f = await request.formData();
	const target = [f.get('dir'), ...f.getAll('name')].filter(Boolean).map(String).join(' · ').slice(0, 1500) || '?';
	const on = `${pc.name()}: ${target}${f.get('to') ? ` → ${String(f.get('to')).slice(0, 500)}` : ''}`;
	const why = code ? checkReauth(a.db, user, f.get('totp')) : null;
	if (why) {
		audit(a.db, user.name, what, on, 'odrzucone: złe potwierdzenie');
		return fail(400, { actError: why });
	}
	try {
		const ok = await run(f, a.pcFiles);
		audit(a.db, user.name, what, on, 'ok');
		return { actOk: ok };
	} catch (e) {
		const m = explainFs(e);
		audit(a.db, user.name, what, on, 'błąd: ' + m);
		return fail(409, { actError: m, forever: /na zawsze/.test(m) });
	}
}
/** @param {FormData} f */
const picked = (f) => f.getAll('path').map(String).slice(0, 5000);

export const actions = {
	mkdir: (e) => change(e, 'Pliki: nowy folder', async (f, p) => {
		await p.mkdir(f.get('dir'), f.get('name'));
		return `Utworzono folder „${f.get('name')}”.`;
	}),
	rename: (e) => change(e, 'Pliki: zmień nazwę', async (f, p) => {
		await p.rename(f.get('path'), f.get('to'));
		return `Nowa nazwa: „${f.get('to')}”.`;
	}),
	move: (e) => change(e, 'Pliki: przenieś', async (f, p) => {
		const l = picked(f);
		await p.move(l, f.get('to'));
		return `Przeniesiono: ${many(l.length)}.`;
	}),
	trash: (e) => change(e, 'Pliki: do Kosza', async (f, p) => {
		const l = await p.trash(picked(f));
		return `W Koszu: ${many(l.length)}. Przywrócisz to z Kosza na pulpicie.`;
	}),
	destroy: (e) => change(e, 'Pliki: usuń na zawsze', async (f, p) => {
		const l = await p.destroy(picked(f));
		return `Usunięto na zawsze: ${many(l.length)}.`;
	}, true)
};
