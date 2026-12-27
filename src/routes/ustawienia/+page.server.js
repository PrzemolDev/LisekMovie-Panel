import { fail } from '@sveltejs/kit';
import { RUN, app } from '#lib/server/app.js';
import { explainBlock } from '#lib/server/update.js';
import { DEFAULT_SETTINGS, KINDS } from '#lib/server/defaults.js';
import { BackupError, KIND_TEXT } from '#lib/server/backups.js';
import { audit, getSetting, setSetting } from '#lib/server/db.js';
import { allowLink, oauthConfig } from '#lib/server/oauth.js';
import { EVENT_KINDS, isDiscordUrl, isHttpsUrl, mask, notifySettings, parseMentions } from '#lib/server/notify.js';
import { checkTotp, hashInvite, hashPassword, hashRecovery, newRecoveryCodes, newTotpSecret, passwordProblem, totpFor, verifyPassword } from '#lib/server/auth.js';
import { IDLE, accountEvents, endSessions, idleMinutes, securityEvent, sessionsOf, setIdle } from '#lib/server/sessions.js';
import { settingsHome } from '#lib/server/settings-home.js';
import { auditFilter } from '#lib/server/auditlog.js';
import { checkReauth } from '#lib/server/reauth.js';
import { ROLES, canDo, roleOf } from '#lib/roles.js';
import { saveToken, testToken, tokenFields } from '#lib/server/token-check.js';
import { forgetTmdb, testTmdb, tmdbKey } from '#lib/server/tmdb.js';
import { randomInt } from 'node:crypto';
import QRCode from 'qrcode';
import { passkeysOf } from '#lib/server/passkeys.js';
import { forgetTrusted, trustedOf } from '#lib/server/trusted.js';

/** A one-time invite code, easy to read aloud: 12 letters/digits without look-alikes, in groups of 4. */
function inviteCode() {
	const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
	const c = Array.from({ length: 12 }, () => A[randomInt(A.length)]).join('');
	return c.replace(/(.{4})(?=.)/g, '$1-');
}
const INVITE_HOURS = 48;
/** Administrators who can sign in: the panel never lets the last one go. @param {any} db */
const adminCount = (db) => /** @type {any} */ (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled_at IS NULL").get()).n;
/** @param {any} db @param {any} u */
const lastAdmin = (db, u) => u.role === 'admin' && !u.disabled_at && adminCount(db) <= 1;

/** A new secret for the app with codes, until a code from it proves that the new phone has it. @type {Map<number, { secret: string, until: number }>} */
const moving = new Map();
const MOVE_MS = 10 * 60e3;

/** Tell the owner about a change that lets somebody in or keeps them out. @param {string} title @param {string} text */
const warnOwner = (title, text) => app().notifier.push([securityEvent(title, text)]);

const REPO_RE = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;

export function load({ locals, url }) {
	const { db, gh, actionsEnabled, host } = app();
	const uid = locals.user?.id ?? -1;
	const sid = locals.sid;
	const h = host.get();
	return {
		run: RUN,
		home: locals.user ? settingsHome(app(), locals.user, { mode: locals.mode, theme: locals.theme, lang: locals.lang }) : null,
		machine: { configured: h.configured, ok: h.ok, error: h.error, name: host.config.name || host.config.target || '', terminal: app().terminals.ready().enabled, off: process.env.PANEL_ACTIONS !== '1' },
		repos: db.prepare('SELECT * FROM repos ORDER BY pinned DESC, sort, label').all(),
		kinds: Object.entries(KINDS).map(([k, v]) => ({ k, name: v.name })),
		settings: { ...DEFAULT_SETTINGS, ...getSetting(db, 'settings', {}) },
		token: { present: gh.hasToken, rate: { ...gh.rate }, ends: app().tokens.list().filter((t) => t.expires), blocked: canDo(locals.user?.role, 'admin') ? { read: app().tokenStore.blocked('read'), write: app().tokenStore.blocked('write') } : null },
		tmdb: { present: !!tmdbKey(), blocked: canDo(locals.user?.role, 'admin') ? app().tokenStore.blocked('tmdb') : null, admin: canDo(locals.user?.role, 'admin') },
		backups: locals.user?.role === 'admin' ? { list: app().backups.list().map((c) => ({ ...c, text: KIND_TEXT[c.kind] })), error: app().backups.error() } : null,
		actionsEnabled,
		writeToken: !!app().writeToken,
		github: { enabled: !!oauthConfig(), login: /** @type {any} */ (db.prepare('SELECT github_login FROM users WHERE id = ?').get(locals.user?.id ?? -1))?.github_login ?? null },
		ghMessage: url.searchParams.get('gh')?.slice(0, 300) ?? null,
		update: { ...app().updater.get(), why: app().updater.get().block ? explainBlock(/** @type {any} */ (app().updater.get().block)) : null },
		notify: (() => {
			const n = notifySettings(db);
			return { discord: mask(n.discord), webhook: mask(n.webhook), hasSecret: !!n.webhookSecret, email: n.email, events: n.events, quiet: n.quiet, mention: n.mention.join(' '), urgentAlways: n.urgentAlways, silent: n.silent, weekly: n.weekly, heartbeat: mask(n.heartbeat), heartbeatLast: app().heartbeat.last(), tz: n.tz, kinds: Object.entries(EVENT_KINDS).map(([k, v]) => ({ k, label: v.label })), errors: app().notifier.lastError(), history: url.searchParams.get('zakladka') === 'powiadomienia' ? app().notifier.history({ security: canDo(locals.user?.role, 'admin') }) : [], hasMailer: app().hasMailer };
		})(),
		account: (() => {
			const u = /** @type {any} */ (db.prepare('SELECT name, pw_hash, totp_secret, created_at FROM users WHERE id = ?').get(locals.user?.id ?? -1));
			return {
				hasPassword: !!u?.pw_hash,
				hasTotp: !!u?.totp_secret,
				passkeys: passkeysOf(db, locals.user?.id ?? -1).map((p) => ({ id: p.id, name: p.name, created_at: p.created_at, last_used_at: p.last_used_at })),
				devices: trustedOf(db, uid),
				pwChanged: /** @type {any} */ (db.prepare("SELECT MAX(at) AS at FROM audit WHERE user = ? AND action = 'zmiana hasła' AND result = 'ok'").get(u?.name ?? ''))?.at ?? null,
				sessions: sessionsOf(db, uid, sid),
				idle: idleMinutes(db, uid),
				idles: IDLE,
				events: accountEvents(db, u?.name ?? '')
			};
		})(),
		recoveryLeft: /** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL').get(locals.user?.id ?? -1)).n,
		audit: db.prepare(`SELECT at, user, action, target, result FROM audit ${auditFilter(new URLSearchParams(), locals.user?.role === 'admin').sql} ORDER BY id DESC LIMIT 50`).all(),
		people: locals.user?.role === 'admin'
			? {
					users: db.prepare('SELECT id, name, role, created_at, github_login, disabled_at, pw_hash IS NOT NULL AS pw, totp_secret IS NOT NULL AS totp, (SELECT COUNT(*) FROM passkeys WHERE user_id = users.id) AS keys, (SELECT MAX(seen_at) FROM sessions WHERE user_id = users.id AND expires_at > ?) AS seen FROM users ORDER BY created_at').all(Date.now()),
					invites: db.prepare('SELECT id, role, created_by, created_at, expires_at FROM invites WHERE used_at IS NULL AND expires_at > ? ORDER BY created_at DESC').all(Date.now())
				}
			: null,
	};
}

/** @param {FormData} f @param {string} k */
const str = (f, k) => String(f.get(k) ?? '').trim();

/** @param {any} db @param {any} user @param {string} what @param {unknown} e */
function backupFail(db, user, what, e) {
	const m = e instanceof BackupError ? e.message : 'Coś poszło nie tak, a dane panelu się nie zmieniły. Szczegóły są w oknie, w którym działa panel.';
	if (!(e instanceof BackupError)) console.error(e);
	audit(db, user?.name ?? '?', what, '', 'błąd: ' + m);
	return fail(400, { backupError: m });
}

export const actions = {
	tokenTest: async ({ request }) => {
		const { which, token } = tokenFields(await request.formData());
		const r = await testToken(app(), which, token);
		return r.ok ? { token: r } : fail(400, { token: r });
	},
	/** A first token for reading needs no second check: there is nothing to take over yet. */
	token: async ({ request, locals }) => {
		const a = app();
		const f = await request.formData();
		const { which, token } = tokenFields(f);
		if (which === 'write' || a.gh.hasToken) {
			const bad = checkReauth(a.db, locals.user, f.get('totp'));
			if (bad) return fail(403, { token: { ok: false, level: 'bad', text: bad, hidden: [] } });
		}
		const r = await saveToken(a, locals.user?.name ?? '?', which, token);
		return r.ok ? { token: r } : fail(400, { token: r });
	},
	/** The key opens only public data of films, so it needs no second check. Only a key that works is saved. */
	tmdb: async ({ request, locals }) => {
		const { db, tokenStore } = app(), f = await request.formData(), what = str(f, 'do'), key = str(f, 'key') || (what === 'test' ? tmdbKey() : '');
		const bad = (/** @type {string} */ text) => fail(400, { tmdb: { ok: false, text } });
		if (!canDo(locals.user?.role, 'admin')) return fail(403, { tmdb: { ok: false, text: 'Klucz zmienia tylko administrator.' } });
		if (what !== 'remove') {
			if (!key) return bad('Wklej klucz.');
			const r = await testTmdb(key);
			if (!r.ok) return bad(r.text);
			if (what === 'test') return { tmdb: r };
		}
		try {
			tokenStore.save('tmdb', what === 'remove' ? '' : key);
		} catch (e) {
			audit(db, locals.user?.name ?? '?', 'Klucz TMDB', '', 'błąd: nie zapisano');
			return bad(`Nie udało się zapisać klucza. ${/** @type {Error} */ (e).message}`);
		}
		forgetTmdb();
		audit(db, locals.user?.name ?? '?', 'Klucz TMDB', '', what === 'remove' ? 'ok, usunięty' : 'ok, zapisany nowy');
		return { tmdb: { ok: true, saved: true, text: what === 'remove' ? 'Klucz usunięty. Panel będzie szukał filmów w Wikidata, bez plakatów i opisów.' : 'Zapisano. Klucz działa.' } };
	},
	invite: async ({ request, locals, url }) => {
		const { db } = app();
		const f = await request.formData();
		const role = roleOf(str(f, 'role'));
		const bad = checkReauth(db, locals.user, f.get('totp'));
		if (bad) return fail(403, { inviteError: bad });
		const code = inviteCode();
		db.prepare('INSERT INTO invites (code_hash, role, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(hashInvite(code), role, locals.user?.name ?? '?', Date.now(), Date.now() + INVITE_HOURS * 3600e3);
		audit(db, locals.user?.name ?? '?', 'Zaproszenie do panelu', ROLES[role].label, 'ok');
		// A link with the code inside, and the same link as a QR code to scan with a phone.
		// The address the admin has the panel open on (ORIGIN may say localhost while it was opened by its LAN address).
		const host = request.headers.get('host');
		const at = host && /^[\w.:[\]-]+$/.test(host) ? `${url.protocol}//${host}` : url.origin;
		const inviteLink = `${at}/setup?zaproszenie=${encodeURIComponent(code)}`;
		const inviteQr = await QRCode.toString(inviteLink, { type: 'svg', margin: 1 });
		return { inviteCode: code, inviteLink, inviteQr, inviteRole: ROLES[role].label, inviteOk: 'Zaproszenie gotowe. Przekaż link albo kod tej osobie.' };
	},
	revokeInvite: async ({ request, locals }) => {
		const { db } = app();
		const id = Number(str(await request.formData(), 'id'));
		db.prepare('UPDATE invites SET expires_at = 0 WHERE id = ? AND used_at IS NULL').run(id);
		audit(db, locals.user?.name ?? '?', 'Zaproszenie anulowane', String(id), 'ok');
		return { peopleOk: 'Zaproszenie anulowane.' };
	},
	setRole: async ({ request, locals }) => {
		const { db } = app();
		const f = await request.formData();
		const id = Number(str(f, 'id')), role = roleOf(str(f, 'role'));
		const u = /** @type {any} */ (db.prepare('SELECT id, name, role, disabled_at FROM users WHERE id = ?').get(id));
		if (!u) return fail(404, { peopleError: 'Nie ma takiej osoby.' });
		if (role !== 'admin' && lastAdmin(db, u)) return fail(409, { peopleError: 'To jedyny administrator. Najpierw nadaj tę rolę komuś innemu.' });
		const bad = checkReauth(db, locals.user, f.get('totp'));
		if (bad) return fail(403, { peopleError: bad });
		db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
		audit(db, locals.user?.name ?? '?', 'Zmiana roli', `${u.name}: ${ROLES[roleOf(u.role)].label} → ${ROLES[role].label}`, 'ok');
		return { peopleOk: `${u.name}: teraz ${ROLES[role].label}.` };
	},
	removeUser: async ({ request, locals }) => {
		const { db } = app();
		const f = await request.formData();
		const id = Number(str(f, 'id'));
		const u = /** @type {any} */ (db.prepare('SELECT id, name, role, disabled_at FROM users WHERE id = ?').get(id));
		if (!u) return fail(404, { peopleError: 'Nie ma takiej osoby.' });
		if (u.id === locals.user?.id) return fail(409, { peopleError: 'Nie możesz usunąć samego siebie.' });
		if (lastAdmin(db, u)) return fail(409, { peopleError: 'To jedyny administrator.' });
		const bad = checkReauth(db, locals.user, f.get('totp'));
		if (bad) return fail(403, { peopleError: bad });
		db.prepare('DELETE FROM users WHERE id = ?').run(id);
		audit(db, locals.user?.name ?? '?', 'Usunięcie osoby z panelu', u.name, 'ok');
		return { peopleOk: `${u.name} nie ma już dostępu do panelu.` };
	},
	/** Sign a person out everywhere. They can sign in again. */
	signOutUser: async ({ request, locals }) => {
		const { db } = app();
		const u = /** @type {any} */ (db.prepare('SELECT id, name FROM users WHERE id = ?').get(Number(str(await request.formData(), 'id'))));
		if (!u) return fail(404, { peopleError: 'Nie ma takiej osoby.' });
		const n = endSessions(db, u.id, 'others', u.id === locals.user?.id ? locals.sid : null);
		audit(db, locals.user?.name ?? '?', 'Wylogowanie osoby', u.name, `ok (${n})`);
		return { peopleOk: `${u.name}: wylogowano na wszystkich urządzeniach.` };
	},
	/** Switch an account off or on again. */
	setDisabled: async ({ request, locals }) => {
		const { db } = app();
		const f = await request.formData();
		const off = str(f, 'on') !== '1';
		const u = /** @type {any} */ (db.prepare('SELECT id, name, role, disabled_at FROM users WHERE id = ?').get(Number(str(f, 'id'))));
		if (!u) return fail(404, { peopleError: 'Nie ma takiej osoby.' });
		if (off && u.id === locals.user?.id) return fail(409, { peopleError: 'Nie możesz wyłączyć własnego konta.' });
		if (off && lastAdmin(db, u)) return fail(409, { peopleError: 'To jedyny administrator.' });
		const bad = checkReauth(db, locals.user, f.get('totp'));
		if (bad) return fail(403, { peopleError: bad });
		db.prepare('UPDATE users SET disabled_at = ? WHERE id = ?').run(off ? Date.now() : null, u.id);
		if (off) {
			endSessions(db, u.id, 'others', null);
			forgetTrusted(db, u.id);
		}
		audit(db, locals.user?.name ?? '?', off ? 'Wyłączenie konta' : 'Włączenie konta', u.name, 'ok');
		return { peopleOk: off ? `${u.name}: konto wyłączone. Ta osoba jest już wylogowana.` : `${u.name}: konto włączone.` };
	},
	/** Everything read-only at once; turning it back on needs a second check. */
	lock: async ({ request, locals }) => {
		const a = app();
		const f = await request.formData();
		const on = str(f, 'on') === '1';
		if (!on) {
			const bad = checkReauth(a.db, locals.user, f.get('totp'));
			if (bad) return fail(403, { lockError: bad });
		}
		a.lockActions(on);
		audit(a.db, locals.user?.name ?? '?', on ? 'Zablokowanie wszystkich akcji' : 'Odblokowanie akcji', '', 'ok');
		return { lockOk: on ? 'Akcje zablokowane. Panel niczego teraz nie zmieni.' : 'Akcje odblokowane.' };
	},
	endSession: async ({ request, locals }) => {
		const { db } = app();
		const user = locals.user;
		if (!user) return fail(401, { sesError: 'Zaloguj się ponownie.' });
		const raw = str(await request.formData(), 'id');
		const n = endSessions(db, user.id, raw === 'others' ? 'others' : Number(raw), locals.sid);
		audit(db, user.name, 'wylogowanie urządzenia', raw === 'others' ? 'wszystkie inne' : '', `ok (${n})`);
		return { sesOk: raw === 'others' ? 'Wylogowano wszystkie inne urządzenia.' : 'Wylogowano to urządzenie.' };
	},
	idle: async ({ request, locals }) => {
		const { db } = app();
		const user = locals.user;
		if (!user) return fail(401, { sesError: 'Zaloguj się ponownie.' });
		const m = Number(str(await request.formData(), 'minutes'));
		const pick = IDLE.find(([x]) => x === m);
		if (!pick) return fail(400, { sesError: 'Wybierz czas z listy.' });
		setIdle(db, user.id, m);
		audit(db, user.name, 'Konto: wylogowanie po bezczynności', pick[1], 'ok');
		return { sesOk: 'Zapisano.' };
	},
	/** Another phone for the 2FA codes: a new secret to scan. The old one works until the new one is proved. */
	totpStart: async ({ request, locals }) => {
		const { db } = app();
		const user = locals.user;
		if (!user) return fail(401, { totpError: 'Zaloguj się ponownie.' });
		const bad = checkReauth(db, user, (await request.formData()).get('totp'));
		if (bad) return fail(403, { totpError: bad });
		const secret = newTotpSecret();
		moving.set(user.id, { secret, until: Date.now() + MOVE_MS });
		return { totpNew: { secret: secret.replace(/(.{4})/g, '$1 ').trim(), qr: await QRCode.toString(totpFor(secret, user.name).toString(), { type: 'svg', margin: 1 }) } };
	},
	totpFinish: async ({ request, locals }) => {
		const { db } = app();
		const user = locals.user;
		if (!user) return fail(401, { totpError: 'Zaloguj się ponownie.' });
		const m = moving.get(user.id);
		if (!m || m.until < Date.now()) {
			moving.delete(user.id);
			return fail(400, { totpError: 'Minęło 10 minut. Zacznij jeszcze raz.', totpGone: true });
		}
		const step = checkTotp(m.secret, user.name, str(await request.formData(), 'code'), 0);
		if (step == null) return fail(400, { totpError: 'Ten kod się nie zgadza. Wpisz kod, który nowy telefon pokazuje teraz.' });
		const had = /** @type {any} */ (db.prepare('SELECT totp_secret FROM users WHERE id = ?').get(user.id))?.totp_secret;
		db.prepare('UPDATE users SET totp_secret = ?, totp_last = ? WHERE id = ?').run(m.secret, step, user.id);
		moving.delete(user.id);
		forgetTrusted(db, user.id);
		audit(db, user.name, had ? 'kody 2FA na innym telefonie' : 'włączone kody 2FA', '', 'ok');
		warnOwner(`🔐 Konto ${user.name}: kody 2FA na ${had ? 'innym' : 'nowym'} telefonie`, 'Jeśli to nie ty, od razu uruchom odzyskaj-dostep.bat na komputerze z panelem.');
		return { totpOk: had ? 'Gotowe. Kody działają teraz tylko na nowym telefonie, stary wpis możesz usunąć.' : 'Gotowe. Kody 2FA są włączone.' };
	},
	addRepo: async ({ request, locals }) => {
		const { db, collector } = app();
		const f = await request.formData();
		const full = str(f, 'full_name').replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '');
		const label = str(f, 'label') || full.split('/')[1];
		const kind = str(f, 'kind') in KINDS ? str(f, 'kind') : 'other';
		if (!REPO_RE.test(full)) return fail(400, { repoError: 'Wpisz repozytorium w formie właściciel/nazwa, np. LisekMovieApp/LisekMovie-plugin-tmdb.' });
		if (db.prepare('SELECT 1 FROM repos WHERE lower(full_name) = lower(?)').get(full)) return fail(400, { repoError: 'To repozytorium już jest na liście.' });
		const max = /** @type {any} */ (db.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM repos').get()).m;
		db.prepare('INSERT INTO repos (full_name, label, kind, pinned, sort, version_file) VALUES (?, ?, ?, 0, ?, NULL)').run(full, label.slice(0, 60), kind, max + 1);
		audit(db, locals.user?.name ?? '?', 'dodanie repo', full, 'ok');
		collector.refresh(true);
		return { repoOk: `Dodano ${full}. Dane pojawią się za kilka sekund.` };
	},
	updateRepo: async ({ request, locals }) => {
		const { db, collector } = app();
		const f = await request.formData();
		const full = str(f, 'full_name');
		const kind = str(f, 'kind') in KINDS ? str(f, 'kind') : 'other';
		const vf = str(f, 'version_file');
		if (vf && !/^[\w./-]{1,200}$/.test(vf)) return fail(400, { repoError: 'Ścieżka pliku z wersją może zawierać tylko litery, cyfry, kropki, ukośniki i myślniki.' });
		db.prepare('UPDATE repos SET label = ?, kind = ?, pinned = ?, version_file = ? WHERE full_name = ?').run(
			(str(f, 'label') || full.split('/')[1]).slice(0, 60), kind, f.get('pinned') ? 1 : 0, vf || null, full
		);
		audit(db, locals.user?.name ?? '?', 'zmiana repo', full, 'ok');
		collector.refresh(true);
		return { repoOk: `Zapisano ${full}.` };
	},
	deleteRepo: async ({ request, locals }) => {
		const { db, collector } = app();
		const full = str(await request.formData(), 'full_name');
		db.prepare('DELETE FROM repos WHERE full_name = ?').run(full);
		audit(db, locals.user?.name ?? '?', 'usunięcie repo z listy', full, 'ok');
		collector.refresh(true);
		return { repoOk: `Usunięto ${full} z listy panelu (na GitHubie nic się nie zmieniło).` };
	},
	settings: async ({ request, locals }) => {
		const { db, collector } = app();
		const f = await request.formData();
		/** @type {Record<string, [number, number]>} */
		const limits = { pollSeconds: [30, 3600], pollBusySeconds: [10, 600], dormantDays: [1, 3650], releaseHintCommits: [1, 1000], releaseHintDays: [1, 365], queueStuckMinutes: [1, 240] };
		/** The names of the fields, as on the page (LABELS in +page.svelte). @type {Record<string, string>} */
		const names = { pollSeconds: 'Co ile sekund sprawdzać GitHuba', pollBusySeconds: 'Co ile sekund, gdy testy trwają', dormantDays: 'Po ilu dniach repo jest „uśpione”', releaseHintCommits: 'Podpowiedź „pora na wydanie” po tylu zmianach', releaseHintDays: '…albo po tylu dniach od wydania', queueStuckMinutes: 'Po ilu minutach job „utknął w kolejce”' };
		/** @type {Record<string, number>} */
		const next = {};
		for (const [k, [lo, hi]] of Object.entries(limits)) {
			const n = Math.round(Number(f.get(k)));
			if (!Number.isFinite(n) || n < lo || n > hi) return fail(400, { setError: `Pole „${names[k]}” musi mieć wartość od ${lo} do ${hi}.` });
			next[k] = n;
		}
		setSetting(db, 'settings', next);
		audit(db, locals.user?.name ?? '?', 'zmiana ustawień', '', 'ok');
		collector.refresh();
		return { setOk: 'Zapisano ustawienia.' };
	},
	passkeyRemove: async ({ request, locals }) => {
		const { db } = app();
		const user = locals.user;
		if (!user) return fail(401, { pkError: 'Zaloguj się ponownie.' });
		const f = await request.formData();
		const id = str(f, 'id');
		const u = /** @type {any} */ (db.prepare('SELECT pw_hash FROM users WHERE id = ?').get(user.id));
		const keys = passkeysOf(db, user.id);
		const key = keys.find((k) => k.id === id);
		if (!key) return fail(400, { pkError: 'Nie ma takiego klucza.' });
		if (!u?.pw_hash && keys.length === 1) return fail(400, { pkError: 'To twój jedyny sposób logowania. Najpierw dodaj drugi klucz (np. na telefonie).' });
		const bad = checkReauth(db, user, f.get('totp'));
		if (bad) return fail(403, { pkError: bad });
		db.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?').run(id, user.id);
		audit(db, user.name, 'usunięty klucz dostępu', key.name, 'ok');
		warnOwner(`🔑 Konto ${user.name}: usunięto klucz dostępu`, `Klucz: ${key.name}. Jeśli to nie ty, zmień hasło i wyloguj wszystkie inne urządzenia w Ustawieniach → Konto.`);
		return { pkOk: `Usunięto klucz „${key.name}”.` };
	},
	forgetDevice: async ({ request, locals }) => {
		const { db } = app();
		const user = locals.user;
		if (!user) return fail(401, { devError: 'Zaloguj się ponownie.' });
		const raw = str(await request.formData(), 'id');
		const n = forgetTrusted(db, user.id, raw === 'all' ? null : Number(raw));
		audit(db, user.name, 'zapomniane komputery', raw === 'all' ? 'wszystkie' : raw, `ok (${n})`);
		return { devOk: raw === 'all' ? 'Panel zapomniał wszystkie komputery. Przy następnym logowaniu poprosi o kod 2FA.' : 'Panel zapomniał ten komputer.' };
	},
	password: async ({ request, locals }) => {
		const { db } = app();
		const f = await request.formData();
		const user = /** @type {any} */ (db.prepare('SELECT * FROM users WHERE id = ?').get(locals.user?.id ?? -1));
		if (!user || !(await verifyPassword(String(f.get('current') ?? ''), user.pw_hash))) return fail(400, { pwError: 'Obecne hasło się nie zgadza.' });
		const pw = String(f.get('password') ?? '');
		const problem = passwordProblem(pw, user.name);
		if (problem) return fail(400, { pwError: problem });
		if (pw !== String(f.get('password2') ?? '')) return fail(400, { pwError: 'Nowe hasła się różnią.' });
		db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(await hashPassword(pw), user.id);
		endSessions(db, user.id, 'others', locals.sid);
		forgetTrusted(db, user.id);
		audit(db, user.name, 'zmiana hasła', '', 'ok');
		warnOwner(`🔐 Konto ${user.name}: zmieniono hasło`, 'Wszystkie inne urządzenia zostały wylogowane. Jeśli to nie ty, uruchom odzyskaj-dostep.bat na komputerze z panelem.');
		return { pwOk: 'Hasło zmienione. Wszystkie inne urządzenia zostały wylogowane.' };
	},
	recovery: async ({ request, locals }) => {
		const { db } = app();
		const f = await request.formData();
		const user = /** @type {any} */ (db.prepare('SELECT * FROM users WHERE id = ?').get(locals.user?.id ?? -1));
		if (!user || !(await verifyPassword(String(f.get('current') ?? ''), user.pw_hash))) return fail(400, { rcError: 'Hasło się nie zgadza.' });
		const codes = newRecoveryCodes();
		db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').run(user.id);
		const ins = db.prepare('INSERT INTO recovery_codes (user_id, hash) VALUES (?, ?)');
		for (const c of codes) ins.run(user.id, hashRecovery(c));
		audit(db, user.name, 'nowe kody odzyskiwania', '', 'ok');
		return { codes };
	},
	backupNow: async ({ locals }) => {
		const { db, backups } = app();
		try {
			const c = backups.make('manual');
			audit(db, locals.user?.name ?? '?', 'kopia panelu', c?.name ?? '', 'ok');
			return { backupOk: 'Kopia panelu zrobiona.' };
		} catch (e) {
			return backupFail(db, locals.user, 'kopia panelu', e);
		}
	},
	backupRestore: async ({ request, locals }) => {
		const { db, backups } = app();
		const f = await request.formData();
		const bad = checkReauth(db, locals.user, f.get('totp'));
		if (bad) return fail(403, { backupError: bad });
		const name = str(f, 'name');
		try {
			const how = backups.restore(name, locals.user?.name ?? '?');
			audit(db, locals.user?.name ?? '?', 'przywrócenie kopii panelu', name, how === 'manual' ? 'czeka na ponowne uruchomienie' : 'restart');
			return { restoring: how, backupOk: how === 'manual' ? 'Kopia jest gotowa. Zamknij panel i uruchom go jeszcze raz.' : 'Panel wraca do wybranej kopii i uruchamia się ponownie.' };
		} catch (e) {
			return backupFail(db, locals.user, 'przywrócenie kopii panelu', e);
		}
	},
	importFile: async ({ request, locals }) => {
		const { db, backups } = app();
		const f = await request.formData();
		const bad = checkReauth(db, locals.user, f.get('totp'));
		if (bad) return fail(403, { backupError: bad });
		const file = f.get('file');
		if (!(file instanceof File) || !file.size) return fail(400, { backupError: 'Wybierz plik zapisany na starym komputerze.' });
		try {
			const r = backups.importFile(Buffer.from(await file.arrayBuffer()), String(f.get('filePassword') ?? ''), locals.user?.name ?? '?');
			audit(db, locals.user?.name ?? '?', 'wczytanie panelu z innego komputera', '', r.how === 'manual' ? 'czeka na ponowne uruchomienie' : 'restart');
			return { restoring: r.how, byHand: r.byHand, backupOk: r.how === 'manual' ? 'Dane są gotowe. Zamknij panel i uruchom go jeszcze raz.' : 'Panel wczytuje dane i uruchamia się ponownie.' };
		} catch (e) {
			return backupFail(db, locals.user, 'wczytanie panelu z innego komputera', e);
		}
	},
	checkUpdate: async () => {
		await app().updater.check();
		return { updateChecked: true };
	},
	applyUpdate: async ({ locals }) => {
		const { db, updater } = app();
		const u = updater.get();
		if (u.mode !== 'git' || !u.canRestart) return fail(400, { updateError: 'Ten panel nie może zaktualizować się sam. Zobacz instrukcję obok.' });
		// Something changed since the last check would make the restart come back with the old version: say it now.
		await updater.check();
		if (u.behind > 0 && u.block) return fail(400, { updateError: explainBlock(u.block).title + '. Zobacz niżej, jak to naprawić.' });
		audit(db, locals.user?.name ?? '?', 'aktualizacja panelu', `${u.commit ?? '?'} +${u.behind}`, 'restart');
		updater.restart();
		return { updating: true };
	},
	/** Back up the changes that block the update, take them away and update. */
	fixUpdate: async ({ locals }) => {
		const { db, updater } = app();
		const u = updater.get();
		if (u.mode !== 'git' || !u.canRestart) return fail(400, { updateError: 'Ten panel nie może zaktualizować się sam. Zobacz instrukcję obok.' });
		const who = locals.user?.name ?? '?';
		try {
			const r = await updater.clearBlock();
			audit(db, who, 'naprawa aktualizacji panelu', `kopia: ${r.dir}${r.branch ? `, gałąź ${r.branch}` : ''}`, 'ok');
		} catch (e) {
			const m = /** @type {Error} */ (e).message;
			audit(db, who, 'naprawa aktualizacji panelu', u.commit ?? '?', 'błąd: ' + m);
			return fail(409, { updateError: m });
		}
		updater.restart();
		return { updating: true, updateOk: 'Kopia zrobiona. Panel pobiera nową wersję.' };
	},
	notifySave: async ({ request, locals }) => {
		const { db } = app();
		const f = await request.formData();
		const n = notifySettings(db);
		/** @param {'discord'|'webhook'|'webhookSecret'|'heartbeat'} k */
		const secret = (k) => (f.get(k + '_clear') ? '' : str(f, k) || n[k]);
		const discord = secret('discord');
		const webhook = secret('webhook');
		const email = str(f, 'email');
		const heartbeat = secret('heartbeat');
		const mention = parseMentions(str(f, 'mention'));
		if (discord && !isDiscordUrl(discord)) return fail(400, { notifyError: 'To nie wygląda na adres webhooka Discorda (https://discord.com/api/webhooks/…).' });
		if (webhook && !isHttpsUrl(webhook)) return fail(400, { notifyError: 'Adres webhooka musi zaczynać się od https://.' });
		if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, { notifyError: 'Nieprawidłowy adres e-mail.' });
		if (heartbeat && !isHttpsUrl(heartbeat)) return fail(400, { notifyError: 'Adres sygnału „żyję” musi zaczynać się od https://.' });
		if (!mention) return fail(400, { notifyError: 'Do oznaczania potrzebny jest numer ID z Discorda (same cyfry, 17 do 20), a nie nazwa. Kilka numerów oddziel spacją.' });
		const hour = (/** @type {string} */ k, /** @type {number} */ d) => Math.min(23, Math.max(0, Number(f.get(k) ?? d) || 0));
		setSetting(db, 'notify', {
			discord,
			webhook,
			webhookSecret: secret('webhookSecret'),
			email,
			events: Object.fromEntries(Object.keys(EVENT_KINDS).map((k) => [k, f.get('ev_' + k) === 'on'])),
			quiet: { on: f.get('quiet_on') === 'on', from: hour('quiet_from', 22), to: hour('quiet_to', 8) },
			mention,
			urgentAlways: f.get('urgent_always') === 'on',
			silent: f.get('silent') === 'on',
			weekly: { day: Math.min(6, Math.max(0, Math.trunc(Number(f.get('weekly_day') ?? 0)) || 0)), hour: hour('weekly_hour', 18) },
			heartbeat,
			tz: n.tz
		});
		audit(db, locals.user?.name ?? '?', 'ustawienia powiadomień', [discord && 'Discord', webhook && 'webhook', email && 'e-mail', heartbeat && 'sygnał „żyję”'].filter(Boolean).join(', ') || 'wyłączone', 'ok');
		// Said at once whether the address works, not in five minutes.
		const bad = await app().heartbeat.ping();
		return bad ? fail(502, { notifyError: `Ustawienia są zapisane, ale sygnał „żyję” nie doszedł: ${bad}.` }) : { notifyOk: 'Zapisano.' };
	},
	/** The weekly report now, to see what it looks like. */
	weeklyNow: async ({ locals }) => {
		const { db, notifier, weekly } = app();
		const errors = await notifier.sendNow(await weekly.build());
		if (errors.none) return fail(400, { notifyError: errors.none });
		const bad = Object.entries(errors);
		audit(db, locals.user?.name ?? '?', 'raport tygodnia na żądanie', '', bad.length ? 'błąd' : 'ok');
		return bad.length ? fail(502, { notifyError: 'Nie udało się wysłać: ' + bad.map(([k, v]) => `${k}: ${v}`).join('; ') }) : { notifyOk: 'Raport wysłany.' };
	},
	notifyTest: async ({ locals }) => {
		const errors = await app().notifier.test(locals.user?.name ?? '?');
		if (errors.none) return fail(400, { notifyError: errors.none });
		const bad = Object.entries(errors);
		return bad.length ? fail(502, { notifyError: 'Nie udało się wysłać: ' + bad.map(([k, v]) => `${k}: ${v}`).join('; ') }) : { notifyOk: 'Wysłano wiadomość testową. Sprawdź Discorda / skrzynkę.' };
	},
	/** A message that did not go out, or all of them, once more now. */
	notifyRetry: async ({ request, locals }) => {
		const { db, notifier } = app();
		const raw = str(await request.formData(), 'id');
		const id = raw === 'all' ? raw : Number(raw);
		if (id !== 'all' && !Number.isSafeInteger(id)) return fail(400, { retryError: 'Nie ma takiej wiadomości.' });
		const r = await notifier.retry(id, { security: canDo(locals.user?.role, 'admin') });
		audit(db, locals.user?.name ?? '?', 'ponowna wysyłka powiadomień', raw === 'all' ? 'wszystkie nieudane' : `nr ${id}`, r.left || !r.sent ? 'błąd: ' + r.error : 'ok');
		if (r.left || !r.sent) return fail(502, { retryError: r.sent ? `Wysłano: ${r.sent}, nie udało się: ${r.left}. Powód: ${r.error}.` : r.left ? `Nie udało się wysłać: ${r.error}.` : r.error });
		return { retryOk: r.sent === 1 ? 'Wysłano.' : `Wysłano wiadomości: ${r.sent}.` };
	},
	/** The second check before going to GitHub; the page then opens /login/github?link=1. */
	ghLink: async ({ request, locals }) => {
		const user = locals.user;
		if (!user || !oauthConfig()) return fail(400, { ghError: 'Logowanie przez GitHub nie jest włączone.' });
		const bad = checkReauth(app().db, user, (await request.formData()).get('totp'));
		if (bad) return fail(403, { ghError: bad });
		allowLink(user.id);
		return { ghOk: 'Potwierdzone. Otwieram GitHuba.' };
	},
	ghUnlink: async ({ locals }) => {
		const { db } = app();
		const row = /** @type {any} */ (db.prepare('SELECT github_login FROM users WHERE id = ?').get(locals.user?.id ?? -1));
		db.prepare('UPDATE users SET github_id = NULL, github_login = NULL WHERE id = ?').run(locals.user?.id ?? -1);
		audit(db, locals.user?.name ?? '?', 'odłączono konto GitHub', row?.github_login ?? '', 'ok');
		return {};
	},
};
