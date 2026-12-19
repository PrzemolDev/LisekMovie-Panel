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
	$effect(() => {
		const p = get();
		let live = true;
		Promise.resolve(p).then((v) => {
			if (live) s = { value: v, ready: true };
		});
		return () => {
			live = false;
		};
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
