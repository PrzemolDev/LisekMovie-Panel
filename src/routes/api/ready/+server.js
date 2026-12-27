// "Does this panel work?" for the start script (scripts/panel.mjs) and Docker. Open to everyone, so it says nothing
// about the panel: only that it is one, that its database can be read, and whether the caller knows the mark of this start.
import { json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';

export function GET({ request }) {
	let ok = true;
	try {
		app().db.prepare('SELECT COUNT(*) AS n FROM users').get();
	} catch {
		ok = false;
	}
	const boot = process.env.PANEL_BOOT;
	return json({ app: 'lisekmovie-panel', ok, mine: !!boot && request.headers.get('x-panel-boot') === boot }, { status: ok ? 200 : 503, headers: { 'cache-control': 'no-store' } });
}
