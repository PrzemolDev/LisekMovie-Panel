// The status page as JSON, for a widget or a bot: {"up": true, "since": ..., "uptime": {...}, "note": ""}.
import { error, json } from '@sveltejs/kit';
import { publicStatus } from '#lib/server/status.js';

export function GET({ locals }) {
	if (process.env.PANEL_PUBLIC_STATUS !== '1' && !locals.user) error(404, 'Nie ma takiej strony');
	const s = publicStatus();
	return json(
		{ title: s.title, up: s.up, since: s.since, checkedAt: s.checkedAt, note: s.note, uptime: { day: s.uptime.day, week: s.uptime.week, month: s.uptime.month, quarter: s.uptime.quarter } },
		{ headers: { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } }
	);
}
