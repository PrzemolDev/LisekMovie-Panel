import { invalidateAll } from '$app/navigation';
import { toast } from './toast.svelte.js';

/** Ask GitHub for fresh data now, reload the page data and say how it went. */
export async function refreshNow() {
	const r = await fetch('/api/refresh', { method: 'POST' });
	await invalidateAll();
	toast(r.ok ? 'ok' : 'bad', r.ok ? 'Dane odświeżone' : 'Nie udało się odświeżyć', r.ok ? undefined : 'Spróbuj za chwilę. Panel pokazuje ostatnie znane dane.');
}
