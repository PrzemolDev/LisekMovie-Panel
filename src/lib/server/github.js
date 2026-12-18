// Small GitHub REST client with an ETag cache in SQLite.
// A conditional request answered with 304 does not count against GitHub's rate limit,
// so polling unchanged data costs nothing.

export class GitHubError extends Error {
	/** @param {string} message @param {number} status @param {string} [ghMessage] GitHub's own (English) message */
	constructor(message, status, ghMessage = '') {
		super(message);
		this.status = status;
		this.ghMessage = ghMessage;
	}
}

/**
 * @param {{ token?: string, apiUrl?: string, db: import('node:sqlite').DatabaseSync, fetchImpl?: typeof fetch, maxParallel?: number }} opts
 */
export function createGitHub({ token, apiUrl = 'https://api.github.com', db, fetchImpl = fetch, maxParallel = 6 }) {
	const base = apiUrl.replace(/\/$/, '') + '/';
	const rate = { remaining: /** @type {number|null} */ (null), limit: /** @type {number|null} */ (null), reset: /** @type {number|null} */ (null), used: 0, saved: 0 };
	const getCache = db.prepare('SELECT etag, body FROM cache WHERE url = ?');
	const putCache = db.prepare(
		'INSERT INTO cache (url, etag, body, fetched_at) VALUES (?, ?, ?, ?) ON CONFLICT(url) DO UPDATE SET etag = excluded.etag, body = excluded.body, fetched_at = excluded.fetched_at'
	);

	// Simple semaphore so 14 repos don't open 140 connections at once.
	let active = 0;
	/** @type {(() => void)[]} */
	const waiting = [];
	async function slot() {
		if (active >= maxParallel) await new Promise((r) => waiting.push(/** @type {() => void} */ (r)));
		active++;
	}
	function release() {
		active--;
		waiting.shift()?.();
	}

	/**
	 * GET a path. Returns parsed JSON (or text with raw: true), from cache when GitHub says 304.
	 * @param {string} path
	 * @param {{ raw?: boolean, fresh?: boolean }} [o]
	 */
	async function get(path, o = {}) {
		const url = base + path.replace(/^\//, '');
		const key = (o.raw ? 'raw:' : '') + url;
		const cached = /** @type {{etag: string|null, body: string}|undefined} */ (getCache.get(key));
		/** @type {Record<string, string>} */
		const headers = {
			Accept: o.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
			'X-GitHub-Api-Version': '2022-11-28',
			'User-Agent': 'lisekmovie-panel'
		};
		if (token) headers.Authorization = `Bearer ${token}`;
		if (cached?.etag && !o.fresh) headers['If-None-Match'] = cached.etag;

		await slot();
		let res;
		try {
			res = await fetchImpl(url, { headers });
		} catch (e) {
			if (cached) return decode(cached.body, o.raw);
			throw new GitHubError('Brak połączenia z GitHubem', 0);
		} finally {
			release();
		}
		readRate(res);
		if (res.status === 304 && cached) {
			rate.saved++;
			return decode(cached.body, o.raw);
		}
		rate.used++;
		if (!res.ok) {
			// When limited, old data is better than nothing.
			if (cached && (res.status === 403 || res.status === 429)) return decode(cached.body, o.raw);
			const msg = await res.text().then((t) => { try { return String(JSON.parse(t).message || ''); } catch { return ''; } }, () => '');
			throw new GitHubError(describe(res.status), res.status, msg);
		}
		const body = await res.text();
		putCache.run(key, res.headers.get('etag'), body, Date.now());
		return decode(body, o.raw);
	}

	/**
	 * POST to GitHub (write actions). Only used when actions are switched on.
	 * @param {string} path @param {any} [payload] @param {string} [writeToken]
	 */
	async function post(path, payload, writeToken) {
		const t = writeToken || token;
		if (!t) throw new GitHubError('Brak tokena do zapisu', 401);
		const res = await fetchImpl(base + path.replace(/^\//, ''), {
			method: 'POST',
			headers: {
				Accept: 'application/vnd.github+json',
				'X-GitHub-Api-Version': '2022-11-28',
				'User-Agent': 'lisekmovie-panel',
				Authorization: `Bearer ${t}`,
				'Content-Type': 'application/json'
			},
			body: payload ? JSON.stringify(payload) : undefined
		});
		readRate(res);
		if (!res.ok) throw new GitHubError(describe(res.status), res.status);
		const text = await res.text();
		return text ? JSON.parse(text) : null;
	}

	/** @param {Response} res */
	function readRate(res) {
		const rem = res.headers.get('x-ratelimit-remaining');
		if (rem == null) return;
		rate.remaining = Number(rem);
		rate.limit = Number(res.headers.get('x-ratelimit-limit'));
		rate.reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
	}

	return { get, post, rate, hasToken: !!token };
}

/** @param {string} body @param {boolean|undefined} raw */
function decode(body, raw) {
	return raw ? body : JSON.parse(body);
}

/** @param {number} status */
function describe(status) {
	if (status === 401) return 'Token GitHuba jest nieprawidłowy albo wygasł';
	if (status === 403 || status === 429) return 'GitHub odmówił (limit zapytań albo brak uprawnień tokena)';
	if (status === 404) return 'Nie znaleziono (repo nie istnieje, jest prywatne albo token nie ma do niego dostępu)';
	if (status === 409) return 'Konflikt: ten przebieg jest już zakończony albo właśnie się zmienia';
	if (status === 422) return 'GitHub nie przyjął zapytania (błędne dane)';
	return `GitHub odpowiedział błędem ${status}`;
}
