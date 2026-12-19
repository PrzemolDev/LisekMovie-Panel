// What the public status page shows. Only plain facts: up or down, since when, uptime, a note.
// Never addresses, versions, names of machines or anything else from the panel.
import { app } from './app.js';
import { getSetting } from './db.js';
import { serverUp, since, uptimeSummary } from './uptime.js';

export function publicStatus() {
	const { db, lisek, host } = app();
	const up = serverUp(lisek.get(), host.get());
	return {
		title: process.env.PANEL_STATUS_TITLE?.trim() || 'LisekMovie',
		up,
		since: up == null ? null : since(db, up),
		checkedAt: lisek.get().configured ? lisek.get().checkedAt : host.get().checkedAt,
		note: String(getSetting(db, 'status_note', '') || ''),
		uptime: uptimeSummary(db)
	};
}
