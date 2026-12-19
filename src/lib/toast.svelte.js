// Short messages after an action ("Serwer uruchomiony ponownie"), shown bottom-right and read by screen readers.
/** @type {{id: number, level: 'ok'|'bad'|'info', text: string, hint?: string}[]} */
export const toasts = $state([]);
let n = 0;

/** @param {'ok'|'bad'|'info'} level @param {string} text @param {string} [hint] */
export function toast(level, text, hint) {
	const id = ++n;
	toasts.push({ id, level, text, hint });
	setTimeout(() => dismiss(id), level === 'bad' ? 9000 : 5000);
}

/** @param {number} id */
export function dismiss(id) {
	const i = toasts.findIndex((t) => t.id === id);
	if (i >= 0) toasts.splice(i, 1);
}
