// The most dangerous actions wait 30 seconds before they run, and anybody who may do them can still call them off.
// Kept in memory on purpose: if the panel stops in that time, the action never happens.
export const WAIT_SECONDS = 30;

/**
 * @param {{ audit?: (who: string, action: string, target: string, result: string) => void, wait?: number }} [o]
 */
export function createDelayed({ audit = () => {}, wait = WAIT_SECONDS * 1000 } = {}) {
	/** @type {{ id: number, label: string, target: string, who: string, at: number, timer: NodeJS.Timeout, running: boolean }|null} */
	let one = null;
	let n = 0;
	/** What the last one ended with, for the page that waited for it. @type {{ id: number, ok: boolean, text: string }|null} */
	let last = null;
	return {
		get: () => (one ? { id: one.id, label: one.label, who: one.who, left: Math.max(0, one.at - Date.now()) } : null),
		last: () => last,
		/**
		 * Null when something else already waits.
		 * @param {{ label: string, target: string, who: string }} o @param {() => Promise<{ ok: boolean, text: string }>} run
		 */
		plan({ label, target, who }, run) {
			if (one) return null;
			const id = ++n;
			const timer = setTimeout(async () => {
				if (one) one.running = true;
				last = { id, ...(await run().catch((e) => ({ ok: false, text: /** @type {Error} */ (e).message }))) };
				one = null;
			}, wait);
			timer.unref?.();
			one = { id, label, target, who, at: Date.now() + wait, timer, running: false };
			audit(who, label, target, `zaplanowane za ${Math.round(wait / 1000)} s`);
			return id;
		},
		/** @param {number} id @param {string} who */
		cancel(id, who) {
			if (!one || one.id !== id || one.running) return false;
			clearTimeout(one.timer);
			audit(who, one.label, one.target, 'anulowane przed wykonaniem');
			one = null;
			return true;
		},
		/** @param {string} why */
		cancelAll(why) {
			if (!one || one.running) return;
			clearTimeout(one.timer);
			audit(one.who, one.label, one.target, 'anulowane: ' + why);
			one = null;
		}
	};
}
