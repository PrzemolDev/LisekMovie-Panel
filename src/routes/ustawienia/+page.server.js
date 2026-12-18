import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { DEFAULT_SETTINGS, KINDS } from '#lib/server/defaults.js';
import { audit, getSetting, setSetting } from '#lib/server/db.js';
import { oauthConfig } from '#lib/server/oauth.js';
import { EVENT_KINDS, isDiscordUrl, isHttpsUrl, mask, notifySettings } from '#lib/server/notify.js';
import { hashPassword, hashRecovery, newRecoveryCodes, passwordProblem, verifyPassword } from '#lib/server/auth.js';

const REPO_RE = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;

export function load({ locals, url }) {
	const { db, gh, actionsEnabled } = app();
	return {
		repos: db.prepare('SELECT * FROM repos ORDER BY pinned DESC, sort, label').all(),
		kinds: Object.entries(KINDS).map(([k, v]) => ({ k, name: v.name })),
		settings: { ...DEFAULT_SETTINGS, ...getSetting(db, 'settings', {}) },
		token: { present: gh.hasToken, rate: { ...gh.rate } },
		actionsEnabled,
		writeToken: !!app().writeToken,
		github: { enabled: !!oauthConfig(), login: /** @type {any} */ (db.prepare('SELECT github_login FROM users WHERE id = ?').get(locals.user?.id ?? -1))?.github_login ?? null },
		ghMessage: url.searchParams.get('gh')?.slice(0, 300) ?? null,
		update: app().updater.get(),
		notify: (() => {
			const n = notifySettings(db);
			return { discord: mask(n.discord), webhook: mask(n.webhook), hasSecret: !!n.webhookSecret, email: n.email, events: n.events, quiet: n.quiet, tz: n.tz, kinds: Object.entries(EVENT_KINDS).map(([k, v]) => ({ k, label: v.label })), errors: app().notifier.lastError(), hasMailer: app().hasMailer };
		})(),
		recoveryLeft: /** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL').get(locals.user?.id ?? -1)).n,
		audit: db.prepare('SELECT at, user, action, target, result FROM audit ORDER BY id DESC LIMIT 50').all()
	};
}

/** @param {FormData} f @param {string} k */
const str = (f, k) => String(f.get(k) ?? '').trim();

export const actions = {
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
		/** @type {Record<string, number>} */
		const next = {};
		for (const [k, [lo, hi]] of Object.entries(limits)) {
			const n = Math.round(Number(f.get(k)));
			if (!Number.isFinite(n) || n < lo || n > hi) return fail(400, { setError: `Wartość „${k}” musi być między ${lo} a ${hi}.` });
			next[k] = n;
		}
		setSetting(db, 'settings', next);
		audit(db, locals.user?.name ?? '?', 'zmiana ustawień', '', 'ok');
		collector.refresh();
		return { setOk: 'Zapisano ustawienia.' };
	},
	password: async ({ request, locals }) => {
		const { db } = app();
		const f = await request.formData();
		const user = /** @type {any} */ (db.prepare('SELECT * FROM users WHERE id = ?').get(locals.user?.id ?? -1));
		if (!user || !(await verifyPassword(str(f, 'current'), user.pw_hash))) return fail(400, { pwError: 'Obecne hasło się nie zgadza.' });
		const pw = String(f.get('password') ?? '');
		const problem = passwordProblem(pw, user.name);
		if (problem) return fail(400, { pwError: problem });
		if (pw !== String(f.get('password2') ?? '')) return fail(400, { pwError: 'Nowe hasła się różnią.' });
		db.prepare('UPDATE users SET pw_hash = ? WHERE id = ?').run(await hashPassword(pw), user.id);
		db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
		audit(db, user.name, 'zmiana hasła', '', 'ok');
		return { pwOk: 'Hasło zmienione. Wszystkie inne sesje zostały wylogowane; przy następnej wizycie zaloguj się nowym hasłem.' };
	},
	recovery: async ({ request, locals }) => {
		const { db } = app();
		const f = await request.formData();
		const user = /** @type {any} */ (db.prepare('SELECT * FROM users WHERE id = ?').get(locals.user?.id ?? -1));
		if (!user || !(await verifyPassword(str(f, 'current'), user.pw_hash))) return fail(400, { rcError: 'Hasło się nie zgadza.' });
		const codes = newRecoveryCodes();
		db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').run(user.id);
		const ins = db.prepare('INSERT INTO recovery_codes (user_id, hash) VALUES (?, ?)');
		for (const c of codes) ins.run(user.id, hashRecovery(c));
		audit(db, user.name, 'nowe kody odzyskiwania', '', 'ok');
		return { codes };
	},
	checkUpdate: async () => {
		await app().updater.check();
		return { updateChecked: true };
	},
	applyUpdate: async ({ locals }) => {
		const { db, updater } = app();
		const u = updater.get();
		if (u.mode !== 'git' || !u.canRestart) return fail(400, { updateError: 'Ten panel nie może zaktualizować się sam. Zobacz instrukcję obok.' });
		audit(db, locals.user?.name ?? '?', 'aktualizacja panelu', `${u.commit ?? '?'} +${u.behind}`, 'restart');
		updater.restart();
		return { updating: true };
	},
	notifySave: async ({ request, locals }) => {
		const { db } = app();
		const f = await request.formData();
		const n = notifySettings(db);
		/** @param {'discord'|'webhook'|'webhookSecret'} k */
		const secret = (k) => (f.get(k + '_clear') ? '' : str(f, k) || n[k]);
		const discord = secret('discord');
		const webhook = secret('webhook');
		const email = str(f, 'email');
		if (discord && !isDiscordUrl(discord)) return fail(400, { notifyError: 'To nie wygląda na adres webhooka Discorda (https://discord.com/api/webhooks/…).' });
		if (webhook && !isHttpsUrl(webhook)) return fail(400, { notifyError: 'Adres webhooka musi zaczynać się od https://.' });
		if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, { notifyError: 'Nieprawidłowy adres e-mail.' });
		const hour = (/** @type {string} */ k, /** @type {number} */ d) => Math.min(23, Math.max(0, Number(f.get(k) ?? d) || 0));
		setSetting(db, 'notify', {
			discord,
			webhook,
			webhookSecret: secret('webhookSecret'),
			email,
			events: Object.fromEntries(Object.keys(EVENT_KINDS).map((k) => [k, f.get('ev_' + k) === 'on'])),
			quiet: { on: f.get('quiet_on') === 'on', from: hour('quiet_from', 22), to: hour('quiet_to', 8) },
			tz: n.tz
		});
		audit(db, locals.user?.name ?? '?', 'ustawienia powiadomień', [discord && 'Discord', webhook && 'webhook', email && 'e-mail'].filter(Boolean).join(', ') || 'wyłączone', 'ok');
		return { notifyOk: 'Zapisano.' };
	},
	notifyTest: async ({ locals }) => {
		const errors = await app().notifier.test(locals.user?.name ?? '?');
		const bad = Object.entries(errors);
		return bad.length ? fail(502, { notifyError: 'Nie udało się wysłać: ' + bad.map(([k, v]) => `${k}: ${v}`).join('; ') }) : { notifyOk: 'Wysłano wiadomość testową. Sprawdź Discorda / skrzynkę.' };
	},
	ghUnlink: async ({ locals }) => {
		const { db } = app();
		const row = /** @type {any} */ (db.prepare('SELECT github_login FROM users WHERE id = ?').get(locals.user?.id ?? -1));
		db.prepare('UPDATE users SET github_id = NULL, github_login = NULL WHERE id = ?').run(locals.user?.id ?? -1);
		audit(db, locals.user?.name ?? '?', 'odłączono konto GitHub', row?.github_login ?? '', 'ok');
		return {};
	},
};
