import { json } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';

/** "Odśwież teraz": checks GitHub immediately instead of waiting for the next round. */
export async function POST() {
	await app().collector.refresh(true);
	return json({ ok: true, updatedAt: app().collector.get().updatedAt });
}
