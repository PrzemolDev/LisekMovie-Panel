// SQLite storage: users, sessions, GitHub response cache, settings, repo list, audit log.
// Uses Node's built-in node:sqlite, so there is no native module to compile on Windows.
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { METRICS_SCHEMA } from './metrics.js';
import { UPTIME_SCHEMA } from './uptime.js';
import { INCIDENT_SCHEMA } from './incidents.js';
import { TRANSFER_SCHEMA } from './transfers.js';
import { DELIVERY_SCHEMA } from './deliveries.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  pw_hash TEXT NOT NULL,
  totp_secret TEXT NOT NULL,
  totp_last INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS recovery_codes (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hash TEXT NOT NULL,
  used_at INTEGER
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, -- SHA-256 of the cookie value, never the value itself
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cache (
  url TEXT PRIMARY KEY,
  etag TEXT,
  body TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS repos (
  full_name TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'other',
  pinned INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  version_file TEXT
);
CREATE TABLE IF NOT EXISTS invites (
  id INTEGER PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE, -- SHA-256 of the one-time code, never the code itself
  role TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  used_by TEXT
);
CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY, -- credential ID (base64url)
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL, -- base64url COSE key
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE TABLE IF NOT EXISTS trusted_devices (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hash TEXT NOT NULL UNIQUE, -- SHA-256 of the cookie value
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE TABLE IF NOT EXISTS alert_reads (
  user_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  user TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  result TEXT
);
`;

/** @param {string} file */
export function openDb(file) {
	if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true });
	const db = new DatabaseSync(file);
	// Accounts and 2FA secrets: other people with an account on this computer must not read them (no effect on Windows).
	if (file !== ':memory:') try { chmodSync(file, 0o600); } catch {}
	// Another program may be writing (npm run rescue, an update): wait for it instead of failing at once.
	db.exec('PRAGMA busy_timeout = 5000;');
	db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
	db.exec(SCHEMA);
	db.exec(METRICS_SCHEMA);
	db.exec(UPTIME_SCHEMA);
	db.exec(INCIDENT_SCHEMA);
	db.exec(TRANSFER_SCHEMA);
	db.exec(DELIVERY_SCHEMA);
	// Columns added after the first release: add them to older databases.
	const cols = /** @type {any[]} */ (db.prepare('PRAGMA table_info(users)').all()).map((c) => c.name);
	if (!cols.includes('github_id')) db.exec('ALTER TABLE users ADD COLUMN github_id INTEGER; ALTER TABLE users ADD COLUMN github_login TEXT;');
	// Roles came later: accounts made before them were the owner's, so they stay administrators.
	if (!cols.includes('role')) db.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'admin';");
	// An account can be switched off without deleting it.
	if (!cols.includes('disabled_at')) db.exec('ALTER TABLE users ADD COLUMN disabled_at INTEGER;');
	// Where and when somebody signed in. Sign-ins made before this have no device and count as used just now.
	const ses = /** @type {any[]} */ (db.prepare('PRAGMA table_info(sessions)').all()).map((c) => c.name);
	if (!ses.includes('seen_at')) db.exec('ALTER TABLE sessions ADD COLUMN label TEXT; ALTER TABLE sessions ADD COLUMN ip TEXT; ALTER TABLE sessions ADD COLUMN created_at INTEGER; ALTER TABLE sessions ADD COLUMN seen_at INTEGER;');
	return db;
}

/** @param {DatabaseSync} db @param {string} key @param {any} fallback */
export function getSetting(db, key, fallback) {
	const row = /** @type {any} */ (db.prepare('SELECT value FROM settings WHERE key = ?').get(key));
	if (!row) return fallback;
	try {
		return JSON.parse(row.value);
	} catch {
		return fallback;
	}
}

/** @param {DatabaseSync} db @param {string} key @param {any} value */
export function setSetting(db, key, value) {
	db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
		key,
		JSON.stringify(value)
	);
}

/** @param {DatabaseSync} db @param {string} user @param {string} action @param {string} target @param {string} result */
export function audit(db, user, action, target, result) {
	db.prepare('INSERT INTO audit (at, user, action, target, result) VALUES (?, ?, ?, ?, ?)').run(Date.now(), user, action, target, result);
}

export const AUDIT_DAYS = 365;
export const CACHE_DAYS = 30;

/**
 * Deletes audit entries older than a year and GitHub answers nobody asked for in a month.
 * Password changes stay: the account page and the security checklist read their date from the log.
 * @param {DatabaseSync} db @param {number} [now]
 */
export function prune(db, now = Date.now()) {
	db.prepare("DELETE FROM audit WHERE at < ? AND action <> 'zmiana hasła'").run(now - AUDIT_DAYS * 864e5);
	db.prepare('DELETE FROM cache WHERE fetched_at < ?').run(now - CACHE_DAYS * 864e5);
}
