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
 * @param {{ token?: string, apiUrl?: string, db: import('node:sqlite').DatabaseSync, fetchImpl?: typeof fetch, maxParallel?: number, timeoutMs?: number }} opts
 */
export function createGitHub({ token: first, apiUrl = 'https://api.github.com', db, fetchImpl = fetch, maxParallel = 6, timeoutMs = 20_000 }) {
	let token = first;
	const base = apiUrl.replace(/\/$/, '') + '/';
	const rate = { remaining: /** @type {number|null} */ (null), limit: /** @type {number|null} */ (null), reset: /** @type {number|null} */ (null), used: 0, saved: 0 };
	const getCache = db.prepare('SELECT etag, body FROM cache WHERE url = ?');
	// Still in use: without this an answer that never changes would look old and be deleted (prune in db.js).
	const touchCache = db.prepare('UPDATE cache SET fetched_at = ? WHERE url = ? AND fetched_at < ?');
	const putCache = db.prepare(
		'INSERT INTO cache (url, etag, body, fetched_at) VALUES (?, ?, ?, ?) ON CONFLICT(url) DO UPDATE SET etag = excluded.etag, body = excluded.body, fetched_at = excluded.fetched_at'
	);

	/** When the token for reading stops working (ms), as GitHub says with every answer; null = never, or not known yet. */
	const life = { expires: /** @type {number|null} */ (null) };

	/** How many answers were missing because GitHub did not answer or the limit ran out, and why the last one. */
	const misses = { count: 0, why: /** @type {'down'|'limit'} */ ('down') };
	const miss = (/** @type {'down'|'limit'} */ why) => { misses.count++; misses.why = why; };
	/** After a request that hung, the others do not wait too: they use saved data at once for a short while. */
	let pauseUntil = 0;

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
	 * @param {{ raw?: boolean, fresh?: boolean, keep?: boolean }} [o] keep: false = a large answer asked for rarely, not worth storing
	 */
	async function get(path, o = {}) {
		const url = base + path.replace(/^\//, '');
		const key = (o.raw ? 'raw:' : '') + url;
		const cached = o.keep === false ? undefined : /** @type {{etag: string|null, body: string}|undefined} */ (getCache.get(key));
		/** @type {Record<string, string>} */
		const headers = {
			Accept: o.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
			'X-GitHub-Api-Version': '2022-11-28',
			'User-Agent': 'lisekmovie-panel'
		};
		if (token) headers.Authorization = `Bearer ${token}`;
		if (cached?.etag && !o.fresh) headers['If-None-Match'] = cached.etag;

		await slot();
		/** @type {Response} */
		let res;
		let text = '';
		try {
			if (Date.now() < pauseUntil) throw new Error('paused');
			res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
			text = await res.text(); // GitHub can also go silent in the middle of an answer
		} catch (e) {
			if (/** @type {any} */ (e)?.name === 'TimeoutError') pauseUntil = Date.now() + 30_000;
			miss('down');
			if (cached) return decode(cached.body, o.raw);
			throw new GitHubError('Brak połączenia z GitHubem', 0);
		} finally {
			release();
		}
		readRate(res);
		if (token && res.status < 400) life.expires = tokenExpiry(res.headers);
		if (res.status === 304 && cached) {
			rate.saved++;
			touchCache.run(Date.now(), key, Date.now() - 864e5); // written at most once a day
			return decode(cached.body, o.raw);
		}
		rate.used++;
		if (!res.ok) {
			if (res.status >= 500) miss('down');
			else if (res.status === 429 || (res.status === 403 && rate.remaining === 0)) miss('limit');
			// When limited or when GitHub has a failure, old data is better than nothing.
			if (cached && (res.status === 403 || res.status === 429 || res.status >= 500)) return decode(cached.body, o.raw);
			let msg = '';
			try { msg = String(JSON.parse(text).message || ''); } catch {}
			throw new GitHubError(describe(res.status), res.status, msg);
		}
		if (o.keep !== false) putCache.run(key, res.headers.get('etag'), text, Date.now());
		return decode(text, o.raw);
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
			body: payload ? JSON.stringify(payload) : undefined,
			signal: AbortSignal.timeout(timeoutMs)
		}).catch(() => {
			throw new GitHubError('GitHub nie odpowiedział. Zanim spróbujesz jeszcze raz, sprawdź na GitHubie, czy to się nie wykonało', 0);
		});
		readRate(res);
		const text = await res.text();
		if (!res.ok) {
			let gm = '';
			try { gm = String(JSON.parse(text).message || ''); } catch {}
			const e = new GitHubError(describe(res.status), res.status);
			/** @type {any} */ (e).ghMessage = gm;
			throw e;
		}
		return text ? JSON.parse(text) : null;
	}

	/** Ask when another token stops working. This question does not count against the limit. @param {string} t @returns {Promise<number|null>} */
	async function expiryOf(t) {
		const res = await fetchImpl(base + 'rate_limit', { headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'lisekmovie-panel', Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(timeoutMs) });
		if (!res.ok) throw new GitHubError(describe(res.status), res.status);
		return tokenExpiry(res.headers);
	}

	/**
	 * Try a token without using it for anything else: does it work, until when, and which repositories it cannot see.
	 * @param {string} t @param {string[]} repos full names
	 */
	async function probe(t, repos) {
		const ask = (/** @type {string} */ path) =>
			fetchImpl(base + path, { headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'lisekmovie-panel', Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(timeoutMs) }).catch(() => {
				throw new GitHubError('Brak połączenia z GitHubem', 0);
			});
		const res = await ask('rate_limit');
		if (!res.ok) throw new GitHubError(describe(res.status), res.status);
		const seen = await Promise.all(repos.map(async (r) => {
			await slot();
			try {
				const x = await ask(`repos/${r}`);
				await x.body?.cancel();
				// Only a clear "no": a limit or a failure of GitHub says nothing about the token.
				if (!x.ok && x.status !== 404 && (x.status !== 403 || x.headers.get('x-ratelimit-remaining') === '0')) throw new GitHubError(describe(x.status), x.status);
				return x.ok;
			} finally {
				release();
			}
		}));
		return { expires: tokenExpiry(res.headers), hidden: repos.filter((_, i) => !seen[i]) };
	}

	/** Use another token from now on. @param {string|undefined} t */
	function setToken(t) {
		token = t || undefined;
		life.expires = null;
		pauseUntil = 0;
	}

	/** @param {Response} res */
	function readRate(res) {
		const rem = res.headers.get('x-ratelimit-remaining');
		if (rem == null) return;
		rate.remaining = Number(rem);
		rate.limit = Number(res.headers.get('x-ratelimit-limit'));
		rate.reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
	}

	return {
		get, post, rate, misses, life, expiryOf, probe, setToken,
		get hasToken() { return !!token; },
		/** Only for the server's own checks; never sent to the browser. */
		get token() { return token; }
	};
}

/** GitHub writes "2026-03-20 12:00:00 UTC" or "2026-03-20 12:00:00 +0100". @param {Headers} h @returns {number|null} */
export function tokenExpiry(h) {
	const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) (?:UTC|([+-]\d\d):?(\d\d))$/.exec(h.get('github-authentication-token-expiration')?.trim() ?? '');
	return m ? Date.parse(`${m[1]}T${m[2]}${m[3] ? `${m[3]}:${m[4]}` : 'Z'}`) : null;
}

/** @param {string} body @param {boolean|undefined} raw */
function decode(body, raw) {
	return raw ? body : JSON.parse(body);
}

/**
 * Plain words for a refused write (re-run, cancel, dispatch), from GitHub's own message.
 * @param {number} status @param {string} [gm]
 */
export function explainWriteError(status, gm = '') {
	if (status === 401) return 'Token do akcji jest nieprawidłowy albo wygasł. Zrób nowy i wklej go w Ustawienia → GitHub i repozytoria.';
	if (/not accessible by personal access token|not accessible by integration/i.test(gm))
		return 'Token nie ma dostępu do zapisu w tym repozytorium. Sprawdź w ustawieniach tokena: „Resource owner” musi być organizacja, do której należy repo (np. LisekMovieApp, a nie Twoje konto), repo musi być na liście, a „Actions” ustawione na „Read and write”.';
	if (/approv|pending/i.test(gm)) return 'Organizacja jeszcze nie zatwierdziła tego tokena. Właściciel organizacji musi go zatwierdzić w ustawieniach organizacji (Personal access tokens → Pending requests).';
	if (/lifetime|expir/i.test(gm)) return 'Organizacja nie pozwala na tokeny z tak długim terminem ważności. Zrób nowy token z krótszym terminem.';
	if (/forbids access via a fine-grained|fine-grained personal access tokens/i.test(gm)) return 'Organizacja blokuje tokeny tego typu. Właściciel organizacji musi je dopuścić w ustawieniach organizacji.';
	if (/rate limit/i.test(gm) || status === 429) return 'Skończył się limit zapytań do GitHuba. Spróbuj za kilkanaście minut.';
	if (status === 403) return 'GitHub odmówił. Token potrzebuje uprawnienia „Actions: Read and write” dla tego repozytorium (instrukcja docs/USER-GUIDE.md, część „Actions”).';
	return describe(status);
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
