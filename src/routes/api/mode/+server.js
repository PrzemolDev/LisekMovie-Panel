import { json } from '@sveltejs/kit';

export async function POST({ request, cookies, url }) {
	const { mode } = await request.json();
	const m = mode === 'advanced' ? 'advanced' : 'simple';
	cookies.set('lmp_mode', m, { path: '/', httpOnly: true, sameSite: 'strict', secure: url.protocol === 'https:', maxAge: 365 * 864e2 });
	return json({ mode: m });
}
