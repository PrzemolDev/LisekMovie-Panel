// Cross-site request forgery check. It replaces SvelteKit's own check, which knows only one address (ORIGIN):
// a panel opened to the home network is reached by several (localhost, its LAN address, its WireGuard address).

const CHANGES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * True for a request another website could have made the browser send. Same rule as SvelteKit: anything a page
 * can send without asking first (forms, no content type) must come from the panel's own address.
 * @param {Request} request
 * @param {URL} url the panel's address as SvelteKit sees it (ORIGIN)
 * @param {boolean} [lan] the panel listens on the home network without a fixed address: the address the
 *   browser used (the Host header, which a website cannot change) counts as the panel's own too
 */
export function crossSite(request, url, lan = process.env.PANEL_LAN === '1') {
	if (!CHANGES.has(request.method)) return false;
	// The browser asks the panel for permission before another site may send these, and the panel never gives it.
	if (/^application\/(json|octet-stream)\s*(;|$)/i.test(request.headers.get('content-type') ?? '')) return false;
	const origin = request.headers.get('origin');
	if (origin === url.origin) return false;
	const host = request.headers.get('host');
	return !(lan && host && origin === `http://${host}`);
}
