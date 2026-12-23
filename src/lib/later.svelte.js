// A value that load() streams as a promise: the page shows at once, the value fills in when it arrives.
// After a reload of the data the old value stays on screen until the new one is there (no flicker).

/**
 * @template T
 * @param {() => Promise<T>|T} get
 * @returns {{ readonly value: T|null, readonly ready: boolean }}
 */
export function later(get) {
	/** @type {{ value: T|null, ready: boolean }} */
	let s = $state({ value: null, ready: false });
	let asked = 0, shown = 0;
	$effect(() => {
		const p = get(), nr = ++asked;
		// The page may ask again before this answer arrives (the live refresh). An answer counts unless a
		// newer one is already shown: dropping every overtaken answer would leave the page waiting forever.
		Promise.resolve(p).then((v) => {
			if (nr < shown) return;
			shown = nr;
			s = { value: v, ready: true };
		});
	});
	return {
		get value() {
			return s.value;
		},
		get ready() {
			return s.ready;
		}
	};
}
