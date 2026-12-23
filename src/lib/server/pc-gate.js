// Who may use the terminal, the files and the power of a computer: the same check for every page and address.
import { error } from '@sveltejs/kit';
import { app } from './app.js';
import { canDo } from '../roles.js';

/** What the page shows instead of the tool, or that it may show the tool. @param {App.Locals} locals */
export function gateState(locals) {
	const { pcAccess } = app();
	const admin = canDo(locals.user?.role, 'admin');
	return { admin, blocked: pcAccess.blocked(), reach: pcAccess.reach(), on: pcAccess.on(), open: admin && pcAccess.opened(locals.sid, false) };
}

/** The terminal and the files are only for the computer the panel runs on. @param {string|undefined} id */
export function onlyHere(id) {
	const pc = app().pcs.find(String(id));
	if (!pc || pc.far) error(404, 'Nie ma takiego komputera.');
}

/**
 * The computer, for a signed-in administrator who confirmed it is them a short time ago. Anything else is refused.
 * @param {App.Locals} locals @param {string|undefined} id @param {boolean} [touch] counts as "still using it" @param {boolean} [far] also another computer: only for its power and errors
 */
export function openPc(locals, id, touch = true, far = false) {
	const a = app();
	const user = locals.user;
	if (!user || !canDo(user.role, 'admin')) error(403, 'Tylko administrator.');
	const pc = a.pcs.find(String(id));
	if (!pc || (pc.far && !far)) error(404, 'Nie ma takiego komputera.');
	const why = a.pcAccess.blocked();
	if (why) error(403, why);
	if (!a.pcAccess.opened(locals.sid, touch)) error(423, 'Potwierdź jeszcze raz, że to ty.');
	return { a, user, pc };
}

/** A script of another website may not write here, also when the browser sends the cookie. @param {Request} request @param {URL} url */
export function sameSite(request, url) {
	const o = request.headers.get('origin');
	if (!o || o === url.origin) return;
	let host = '';
	try {
		host = new URL(o).host;
	} catch {}
	if (!host || host !== request.headers.get('host')) error(403, 'Zła strona');
}
