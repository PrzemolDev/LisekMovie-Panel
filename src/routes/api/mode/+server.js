import { json } from '@sveltejs/kit';

/** View preferences, kept in cookies: mode (simple/advanced), theme (auto/dark/light), density (comfortable/compact), language (auto/pl/en), look of the pages (modern/classic). */
export async function POST({ request, cookies, url }) {
	const body = await request.json();
	const opts = { path: '/', httpOnly: true, sameSite: /** @type {const} */ ('strict'), secure: url.protocol === 'https:', maxAge: 365 * 864e2 };
	/** @type {Record<string, string>} */
	const out = {};
	if (body.mode) cookies.set('lmp_mode', (out.mode = body.mode === 'advanced' ? 'advanced' : 'simple'), opts);
	if (body.theme) cookies.set('lmp_theme', (out.theme = ['light', 'dark'].includes(body.theme) ? body.theme : 'auto'), opts);
	if (body.density) cookies.set('lmp_density', (out.density = body.density === 'compact' ? 'compact' : 'comfortable'), opts);
	if (body.lang) cookies.set('lmp_lang', (out.lang = ['pl', 'en'].includes(body.lang) ? body.lang : 'auto'), opts);
	if (body.look) cookies.set('lmp_look', (out.look = body.look === 'classic' ? 'classic' : 'modern'), opts);
	return json(out);
}
