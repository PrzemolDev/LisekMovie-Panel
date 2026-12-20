// Browser side of passkeys: ask the server for options, let the browser (Windows Hello, phone, fingerprint)
// make or use the passkey, send the answer back. Every function returns { ok, error?, ... }.
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';

/**
 * Whether passkeys can work on this page. Browsers allow them only on http://localhost or HTTPS.
 * @returns {'ok' | 'insecure' | 'unsupported'}
 */
export function passkeySupport() {
	if (typeof window === 'undefined') return 'unsupported';
	if (!window.isSecureContext) return 'insecure';
	return browserSupportsWebAuthn() ? 'ok' : 'unsupported';
}

/** @param {string} url @param {any} body */
async function post(url, body) {
	const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	const data = await r.json().catch(() => ({}));
	return r.ok ? data : { error: data.error ?? data.message ?? `Błąd ${r.status}` };
}

/** Words for the browser's own errors (cancelled, timed out, already registered). @param {any} e */
function why(e) {
	const n = e?.name ?? '';
	if (n === 'NotAllowedError' || n === 'AbortError') return 'Anulowano albo minął czas. Spróbuj jeszcze raz.';
	if (n === 'InvalidStateError') return 'Ten klucz jest już dodany do tego konta.';
	if (n === 'SecurityError') return 'Przeglądarka nie pozwala na klucz pod tym adresem. Otwórz panel przez http://localhost albo HTTPS.';
	return e?.message || 'Nie udało się.';
}

/** Run one ceremony: options from `url` with `first`, browser step, then `second` with the answer. */
async function ceremony(/** @type {string} */ url, /** @type {any} */ first, /** @type {string} */ secondOp, /** @type {'create'|'get'} */ kind, /** @type {any} */ extra = {}) {
	const o = await post(url, first);
	if (o.error) return { ok: false, error: o.error };
	let response;
	try {
		response = kind === 'create' ? await startRegistration({ optionsJSON: o.options }) : await startAuthentication({ optionsJSON: o.options });
	} catch (e) {
		return { ok: false, error: why(e) };
	}
	const r = await post(url, { op: secondOp, response, ...extra });
	return r.error ? { ok: false, error: r.error } : { ok: true, ...r };
}

/** Sign in with any passkey of this panel. @param {string} next */
export const passkeyLogin = (next) => ceremony('/login/passkey', { op: 'options' }, 'verify', 'get', { next });

/** Create an account with a passkey (invite or first-run code). @param {string} code @param {string} name */
export const passkeySignup = (code, name) => ceremony('/setup/passkey', { op: 'options', code, name }, 'verify', 'create');

/** Add a passkey to the signed-in account; `totp` is a 2FA code or a "pk:…" token. @param {string} totp */
export const passkeyAdd = (totp) => ceremony('/api/passkey', { op: 'add-options', totp }, 'add-verify', 'create');

/** Confirm a dangerous action with a passkey; answers { ok, token: "pk:…" } for the 2FA field. */
export const passkeyConfirm = () => ceremony('/api/passkey', { op: 'reauth-options' }, 'reauth-verify', 'get');
