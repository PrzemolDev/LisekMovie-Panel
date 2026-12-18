// The LisekMovie server the apps connect to (may be run by someone else): version and feature flags, from its public endpoints
// (/api/health and /api/client/hello). No login, nothing is sent except these two GETs.

const EVERY_MS = 5 * 60 * 1000;

/** @param {{ url?: string, fetchImpl?: typeof fetch, log?: (m: string) => void }} o */
export function createServerProbe({ url = process.env.LISEK_SERVER_URL?.trim(), fetchImpl = fetch, log = console.log } = {}) {
	/** @type {{configured: boolean, ok: boolean, checkedAt: string|null, version: string|null, apiVersion: number|null, features: string[], name: string|null, error: string|null}} */
	const st = { configured: !!url, ok: false, checkedAt: null, version: null, apiVersion: null, features: [], name: null, error: null };
	const base = url ? url.replace(/\/?$/, '/') : '';

	/** @param {string} path */
	async function getJson(path) {
		const res = await fetchImpl(base + path, { headers: { Accept: 'application/json', 'User-Agent': 'lisekmovie-panel' }, signal: AbortSignal.timeout(8000), redirect: 'manual' });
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
		return st;
	}

	return {
		get: () => st,
		check,
		start() {
			if (!url) return;
			check();
			setInterval(check, EVERY_MS).unref?.();
		}
	};
}
