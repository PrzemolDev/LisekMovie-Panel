// The LisekMovie server the apps connect to (may be run by someone else): version and feature flags, from its public endpoints
// (/api/health and /api/client/hello). No login, nothing is sent except these two GETs.

const EVERY_MS = 5 * 60 * 1000;

/** @param {{ url?: string, statsKey?: string, fetchImpl?: typeof fetch, log?: (m: string) => void }} o */
export function createServerProbe({ url = process.env.LISEK_SERVER_URL?.trim(), statsKey = process.env.LISEK_STATS_KEY?.trim(), fetchImpl = fetch, log = console.log } = {}) {
	/** @type {{configured: boolean, ok: boolean, checkedAt: string|null, version: string|null, apiVersion: number|null, features: string[], name: string|null, error: string|null}} */
	const st = { configured: !!url, ok: false, checkedAt: null, version: null, apiVersion: null, features: [], name: null, error: null };
	/** Watch statistics (needs an API key with the "stats" scope, made in the server's admin panel). */
	/** @type {{configured: boolean, daily: any, weekly: any, error: string|null, checkedAt: string|null}} */
	const stats = { configured: !!(url && statsKey), daily: null, weekly: null, error: null, checkedAt: null };
	const base = url ? url.replace(/\/?$/, '/') : '';

	/** @param {string} path @param {Record<string, string>} [extra] */
	async function getJson(path, extra = {}) {
		const res = await fetchImpl(base + path, { headers: { Accept: 'application/json', 'User-Agent': 'lisekmovie-panel', ...extra }, signal: AbortSignal.timeout(10000), redirect: 'manual' });
		if (!res.ok) return { status: res.status, body: null };
		try {
			return { status: res.status, body: await res.json() };
		} catch {
			return { status: res.status, body: null };
		}
	}

	async function check() {
		if (!url) return st;
		try {
			const h = await getJson('api/health');
			if (!h.body || h.body.service !== 'lisek-server') throw new Error(h.body ? 'pod tym adresem jest inny program, nie serwer LisekMovie' : `serwer odpowiedział ${h.status}`);
			st.version = String(h.body.version ?? '') || null;
			const hello = await getJson('api/client/hello').catch(() => ({ status: 0, body: null }));
			const b = hello.body?.product === 'lisek-server' ? hello.body : null;
			st.apiVersion = b ? Number(b.api_version ?? 1) : 0;
			st.features = b && Array.isArray(b.features) ? b.features.map(String) : [];
			st.name = b?.server_name ?? null;
			if (b?.version) st.version = String(b.version);
			st.ok = true;
			st.error = null;
		} catch (e) {
			const m = /** @type {Error} */ (e).message;
			st.ok = false;
			st.error = /fetch failed|ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|timeout|aborted/i.test(m) ? 'brak połączenia (serwer wyłączony, zły adres albo brak VPN/WireGuard)' : m;
			log('lisek server: ' + st.error);
		}
		st.checkedAt = new Date().toISOString();
		if (stats.configured && st.ok) await loadStats();
		return st;
	}

	async function loadStats() {
		const key = { 'X-Lisek-Api-Key': /** @type {string} */ (statsKey) };
		try {
			const [d, w] = await Promise.all(['daily', 'weekly'].map((p) => getJson(`api/stats/summary?period=${p}&tz=Europe%2FWarsaw&limit=5`, key)));
			if (d.status === 401 || d.status === 403) throw new Error('serwer nie przyjął klucza API (zły klucz albo bez uprawnienia „stats”)');
			if (!d.body || !w.body) throw new Error(`serwer odpowiedział ${d.status}`);
			stats.daily = d.body;
			stats.weekly = w.body;
			stats.error = null;
		} catch (e) {
			stats.error = /** @type {Error} */ (e).message;
			log('lisek stats: ' + stats.error);
		}
		stats.checkedAt = new Date().toISOString();
	}

	/** The server said no to the key: do not ask again for a while. */
	let refusedUntil = 0;
	/** What plays now, or null when this server does not let an API key see it. @returns {Promise<any[]|null>} */
	async function sessions() {
		if (!stats.configured || Date.now() < refusedUntil) return null;
		try {
			const r = await getJson('api/admin/dashboard/sessions', { 'X-Lisek-Api-Key': /** @type {string} */ (statsKey) });
			if ([401, 403, 404].includes(r.status)) refusedUntil = Date.now() + 10 * 60 * 1000;
			return Array.isArray(r.body?.sessions) ? r.body.sessions : null;
		} catch {
			return null;
		}
	}

	return {
		get: () => st,
		sessions,
		stats: () => stats,
		check,
		start() {
			if (!url) return;
			check();
			setInterval(check, EVERY_MS).unref?.();
		}
	};
}
