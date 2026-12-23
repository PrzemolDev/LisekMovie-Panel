// Login: password (argon2id) + 2FA code (TOTP) + one-time recovery codes.
// Sessions are random tokens in an httpOnly, SameSite=Strict cookie; the database keeps only their SHA-256.
import { argon2id, argon2Verify } from 'hash-wasm';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { roleOf } from '../roles.js';

export const SESSION_COOKIE = 'lmp_session';
const SESSION_DAYS = 7;
const ISSUER = 'LisekMovie Panel';

// OWASP-recommended argon2id settings (19 MiB memory, 2 passes).
const ARGON = { parallelism: 1, iterations: 2, memorySize: 19456, hashLength: 32 };

/** @param {string} password */
export async function hashPassword(password) {
	return argon2id({ ...ARGON, password, salt: randomBytes(16), outputType: 'encoded' });
}

/** @param {string} password @param {string} hash */
export async function verifyPassword(password, hash) {
	if (!hash) return false; // an account that signs in only with passkeys
	try {
		return await argon2Verify({ password, hash });
	} catch {
		return false;
	}
}

/** Rules for a new password, in plain words. Returns an error message or null. @param {string} pw @param {string} name */
export function passwordProblem(pw, name) {
	if (pw.length < 12) return 'Hasło musi mieć co najmniej 12 znaków. Najłatwiej: 3–4 przypadkowe słowa, np. „rower-kakao-lampa-91”.';
	if (pw.length > 256) return 'Hasło jest za długie (maks. 256 znaków).';
	if (name && pw.toLowerCase().includes(name.toLowerCase())) return 'Hasło nie może zawierać nazwy użytkownika.';
	if (/^(.)\1+$/.test(pw) || /^(?:0123456789|1234567890|password|haslo|qwerty)/i.test(pw)) return 'To hasło jest zbyt łatwe do zgadnięcia.';
	return null;
}

// ---------- TOTP (2FA) ----------

export function newTotpSecret() {
	return new OTPAuth.Secret({ size: 20 }).base32;
}

/** @param {string} secret @param {string} name */
export function totpFor(secret, name) {
	return new OTPAuth.TOTP({ issuer: ISSUER, label: name, algorithm: 'SHA1', digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) });
}

/**
 * Check a 6-digit code. Returns the time step it matched (so it can't be used twice), or null.
 * @param {string} secret @param {string} name @param {string} code @param {number} lastStep
 */
export function checkTotp(secret, name, code, lastStep = 0) {
	if (!secret) return null; // an account that signs in only with passkeys
	const clean = String(code).replace(/\s/g, '');
	if (!/^\d{6}$/.test(clean)) return null;
	const delta = totpFor(secret, name).validate({ token: clean, window: 1 });
	if (delta == null) return null;
	const step = Math.floor(Date.now() / 30000) + delta;
	return step > lastStep ? step : null;
}

// ---------- recovery codes ----------

export const sha256 = (/** @type {string} */ s) => createHash('sha256').update(s).digest('hex');
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Ten codes like "k3mf-9qtx-a7pe", 60 bits each. */
export function newRecoveryCodes() {
	return Array.from({ length: 10 }, () => {
		const b = randomBytes(12);
		const s = Array.from(b, (x) => ALPHABET[x % ALPHABET.length]).join('');
		return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
	});
}
/** One-time invite codes are stored like recovery codes: only their hash. */
export const hashInvite = (/** @type {string} */ code) => sha256('invite:' + code.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''));
export const hashRecovery = (/** @type {string} */ code) => sha256(code.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));

// ---------- sessions ----------

/** @param {import('node:sqlite').DatabaseSync} db @param {number} userId @param {{ label?: string, ip?: string }} [from] */
export function createSession(db, userId, { label = '', ip = '' } = {}) {
	const token = randomBytes(32).toString('base64url');
	const expires = Date.now() + SESSION_DAYS * 864e5;
	db.prepare('INSERT INTO sessions (id, user_id, expires_at, label, ip, created_at, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(sha256(token), userId, expires, label || null, ip || null, Date.now(), Date.now());
	db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
	return { token, expires: new Date(expires) };
}

/**
 * @param {import('node:sqlite').DatabaseSync} db @param {string|undefined} token
 * @param {{ active?: boolean, ip?: string }} [now] active: the person did something, it is not a page refreshing itself
 */
export function userForSession(db, token, { active = false, ip = '' } = {}) {
	if (!token || token.length > 100) return null;
	const row = /** @type {any} */ (
		db.prepare("SELECT u.id, u.name, u.role, u.disabled_at, s.expires_at, s.seen_at, (SELECT value FROM settings WHERE key = 'idle:' || u.id) AS idle FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?").get(sha256(token))
	);
	const t = Date.now();
	if (!row || row.expires_at < t || row.disabled_at) return null;
	const idle = Number(row.idle) || 0;
	if (idle && row.seen_at && t - row.seen_at > idle * 60000) {
		db.prepare('DELETE FROM sessions WHERE id = ?').run(sha256(token));
		return null;
	}
	// Written at most once a minute.
	if (!row.seen_at || (active && t - row.seen_at > 60000)) db.prepare('UPDATE sessions SET seen_at = ?, ip = COALESCE(?, ip) WHERE id = ?').run(t, ip || null, sha256(token));
	return { id: row.id, name: row.name, role: roleOf(row.role) };
}

/** @param {import('node:sqlite').DatabaseSync} db @param {string|undefined} token */
export function deleteSession(db, token) {
	if (token) db.prepare('DELETE FROM sessions WHERE id = ?').run(sha256(token));
}

/** @param {boolean} secure */
export function cookieOptions(secure, expires = new Date(Date.now() + SESSION_DAYS * 864e5)) {
	return { path: '/', httpOnly: true, sameSite: /** @type {const} */ ('strict'), secure, expires };
}

// ---------- login attempt limit ----------

/** In-memory limiter: 5 failures per 15 minutes per IP and per user name. */
export function createLimiter(max = 5, windowMs = 15 * 60 * 1000) {
	/** @type {Map<string, number[]>} */
	const fails = new Map();
	const recent = (/** @type {string} */ k) => (fails.get(k) ?? []).filter((t) => Date.now() - t < windowMs);
	return {
		/** Minutes to wait, or 0 if allowed. @param {string[]} keys */
		blocked(keys) {
			let wait = 0;
			for (const k of keys) {
				const r = recent(k);
				if (r.length >= max) wait = Math.max(wait, Math.ceil((r[0] + windowMs - Date.now()) / 60000));
			}
			return wait;
		},
		/** @param {string[]} keys */
		fail(keys) {
			for (const k of keys) fails.set(k, [...recent(k), Date.now()]);
		},
		/** @param {string[]} keys */
		reset(keys) {
			for (const k of keys) fails.delete(k);
		}
	};
}

/** Constant-time compare for the first-run setup code. @param {string} a @param {string} b */
export function sameCode(a, b) {
	const x = Buffer.from(String(a).trim().toUpperCase()), y = Buffer.from(String(b).trim().toUpperCase());
	return x.length === y.length && timingSafeEqual(x, y);
}
