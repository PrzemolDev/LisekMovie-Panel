#!/usr/bin/env node
// Nobody can sign in any more (phone, passkeys and recovery codes lost): make a one-time invitation for a
// new administrator. Works only at the computer that holds the panel's data, also while the panel runs.
// Nothing is removed: the person makes a new account and then takes the old one away in the panel.
//   npm run rescue   (Windows: odzyskaj-dostep.bat)
import { randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashInvite } from '../src/lib/server/auth.js';
import { audit, openDb } from '../src/lib/server/db.js';

const HOURS = 1;
const BY = 'odzyskiwanie dostępu';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..'));
if (existsSync('.env')) process.loadEnvFile('.env');
const file = join(resolve(process.env.DATA_DIR || 'data'), 'panel.db');
const say = (/** @type {string} */ s = '') => console.log(s ? '  ' + s : '');

if (!existsSync(file)) {
	say('Ten panel nie ma jeszcze danych, więc nie ma czego odzyskiwać. Uruchom panel i załóż konto.');
	process.exit(1);
}
const db = openDb(file);
db.exec('PRAGMA busy_timeout = 5000;');
const admins = /** @type {any[]} */ (db.prepare("SELECT name FROM users WHERE role = 'admin' ORDER BY created_at").all()).map((u) => u.name);
if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
	say('W panelu nie ma jeszcze żadnego konta. Uruchom panel i załóż pierwsze, kodem z jego okna.');
	process.exit(1);
}

const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code = Array.from({ length: 12 }, () => A[randomInt(A.length)]).join('').replace(/(.{4})(?=.)/g, '$1-');
// Only the newest rescue invitation works.
db.prepare('UPDATE invites SET expires_at = 0 WHERE created_by = ? AND used_at IS NULL').run(BY);
db.prepare('INSERT INTO invites (code_hash, role, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(hashInvite(code), 'admin', BY, Date.now(), Date.now() + HOURS * 3600e3);
audit(db, BY, 'Zaproszenie do panelu', 'Administrator', 'ok, zrobione na komputerze z panelem');
db.close();

// A panel that listens on one address only (e.g. WireGuard's on a server) does not answer on localhost.
const at = process.env.PANEL_HOST || '';
const base = process.env.ORIGIN || `http://${/^\d+(\.\d+){3}$/.test(at) && !/^(127\.|0\.0\.0\.0$)/.test(at) ? at : 'localhost'}:${process.env.PORT || '3000'}`;
say();
say('Nowe konto administratora');
say();
say('1. Uruchom panel, jeśli nie działa.');
say('2. Otwórz w przeglądarce ten adres (działa raz, przez godzinę):');
say();
say(`   ${base}/setup?zaproszenie=${code}`);
say();
say(`3. Załóż konto pod inną nazwą niż dotychczasowe${admins.length ? ` (${admins.join(', ')})` : ''} i zapisz kody odzyskiwania.`);
say('4. W panelu wejdź w Ustawienia → Osoby i role i usuń stare konto.');
say();
say('Ustawienia, historia i połączenie z maszyną zostają bez zmian. Nie wysyłaj nikomu tego adresu.');
