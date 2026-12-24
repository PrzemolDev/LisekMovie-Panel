// "The panel is alive", said every few minutes to a service outside (e.g. healthchecks.io). The panel often runs on
// the same machine as the server: when that machine or its internet goes down, nobody there can send a message.
// The service notices the silence and tells the owner.
import { notifySettings } from './notify.js';

export const PING_MINUTES = 5;

/**
 * @param {{ db: import('node:sqlite').DatabaseSync, fetchImpl?: typeof fetch, now?: () => number }} o
 */
export function createHeartbeat({ db, fetchImpl = fetch, now = Date.now }) {
	/** @type {{ at: number|null, error: string|null }} the last attempt */
	let last = { at: null, error: null };
	/** @type {ReturnType<typeof setInterval>|undefined} */
	let timer;

	/** One sign of life. Resolves to the reason it did not get through, or null. */
	async function ping() {
		const url = notifySettings(db).heartbeat;
		if (!url) {
			last = { at: null, error: null };
			return null;
		}
		/** @type {string|null} */
		let error = null;
		try {
			const res = await fetchImpl(url, { headers: { 'User-Agent': 'lisekmovie-panel' }, signal: AbortSignal.timeout(15000) });
			if (!res.ok) error = res.status === 404 ? 'ta usługa nie zna takiego adresu. Skopiuj go jeszcze raz' : `usługa odpowiedziała błędem ${res.status}`;
		} catch {
			// The address works like a password, so the program's own message, which may hold it, is not shown.
			error = 'brak połączenia z usługą (internet albo zły adres)';
		}
		last = { at: now(), error };
		return error;
	}
	return {
		start() {
			ping();
			timer = setInterval(ping, PING_MINUTES * 60e3);
			timer.unref?.();
		},
		stop: () => clearInterval(timer),
		ping,
		last: () => ({ ...last })
	};
}
