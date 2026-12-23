import { app } from '#lib/server/app.js';
import { hostReport } from '#lib/server/host.js';
import { getSetting } from '#lib/server/db.js';
import { ownAlerts } from '#lib/server/own-alerts.js';
import { readAlertKeys, alertKey } from '#lib/server/alert-reads.js';

/** Which tab each kind of problem belongs to. */
const WHERE = /** @type {Record<string, string>} */ ({ ci: '/ci', version: '/wydania', release: '/wydania', health: '/zdrowie', access: '/ustawienia' });

/** Alerts shown the same way everywhere: sidebar and phone badges, the bell and the tab title. */
function alerts(/** @type {any} */ snap, /** @type {any} */ h, /** @type {Set<string>} */ read = new Set()) {
	/** @type {{level: string, title: string, text: string, href: string, where: string, key?: string, read?: boolean}[]} */
	const list = [];
	for (const a of snap.attention ?? []) {
		if (a.level !== 'bad' && a.level !== 'warn') continue;
		const where = WHERE[a.kind] ?? '/';
		list.push({ level: a.level, title: a.title, text: a.label ? `${a.label}: ${a.text}` : a.text, href: a.kind === 'access' ? '/ustawienia?zakladka=repozytoria#repozytoria' : a.repo ? `/app/${a.repo}` : where, where });
	}
	// A short break is only shown next to the time at the top; a longer one is worth a notification.
	const tr = snap.trouble;
	if (tr && Date.now() - tr.since > 3 * 60e3)
		list.push(tr.why === 'limit'
			? { level: 'warn', title: 'Skończył się limit zapytań do GitHuba', text: 'Panel pokazuje ostatnie znane dane o aplikacjach. Limit odnawia się co godzinę.', href: '/', where: '/' }
			: { level: 'warn', title: 'GitHub nie odpowiada', text: 'Panel pokazuje ostatnie znane dane o aplikacjach i próbuje dalej. Gdy GitHub wróci, dane odświeżą się same.', href: '/', where: '/' });
	if (h?.configured && (h.checkedAt || h.error)) {
		const r = hostReport(h.status, h);
		for (const it of r.items) if (it.level === 'bad' || it.level === 'warn') list.push({ level: it.level, title: it.title, text: it.text, href: it.href ?? '/maszyna', where: '/maszyna' });
	}
	for (const p of app().pcs.list()) for (const it of p.report().items) if (it.level === 'bad' || it.level === 'warn') list.push({ level: it.level, title: it.title, text: it.text, href: `/komputer/${p.id}`, where: '/komputer' });
	const reach = app().pcs.list().length ? app().pcAccess.reach() : null;
	if (reach?.level === 'public') list.push({ level: 'bad', title: 'Panel widać z internetu', text: `${reach.why} Terminal, pliki i wyłączanie komputera są zablokowane, dopóki tego nie zamkniesz.`, href: '/komputer/local/bezpieczenstwo', where: '/komputer' });
	for (const a of ownAlerts(app())) list.push({ level: a.level, title: a.title, text: a.text, href: a.href, where: '/ustawienia' });
	const last = app().updater.get().last;
	if (last && !last.ok) list.push({ level: 'warn', title: last.title, text: last.text, href: '/ustawienia?zakladka=kopie#aktualizacja', where: '/ustawienia' });
	for (const x of list) {
		x.key = alertKey(x);
		x.read = read.has(x.key);
	}
	// Unread first; a problem marked as read stays in the bell (greyed) but no longer counts.
	list.sort((a, b) => Number(a.read) - Number(b.read));
	const unread = list.filter((x) => !x.read);
	// One list, so the sidebar, the phone bar, the bell and the tab title always show the same numbers.
	/** @type {Record<string, number>} */
	const badges = {};
	/** @type {Record<string, string>} */
	const worst = {};
	for (const x of unread) {
		badges[x.where] = (badges[x.where] ?? 0) + 1;
		if (x.level === 'bad' || !worst[x.where]) worst[x.where] = x.level === 'bad' ? 'bad' : worst[x.where] ?? 'warn';
	}
	return { list, count: unread.length, badges, worst, bad: unread.some((x) => x.level === 'bad') };
}

export function load({ locals }) {
	const prefs = { mode: locals.mode, theme: locals.theme, density: locals.density, lang: locals.lang, langPref: locals.langPref, look: locals.look };
	if (!locals.user) return { user: null, ...prefs };
	const { db, collector, updater, host, delayed } = app();
	const s = collector.get();
	const u = updater.get();
	const al = alerts(s, host.get(), readAlertKeys(app().db, locals.user.id));
	const acct = /** @type {any} */ (app().db.prepare('SELECT totp_secret, (SELECT COUNT(*) FROM passkeys WHERE user_id = users.id) AS pk FROM users WHERE id = ?').get(locals.user.id));
	return {
		user: locals.user,
		// How this person confirms dangerous actions: a 2FA code, a passkey, or either.
		confirmWith: { totp: !!acct?.totp_secret, passkey: (acct?.pk ?? 0) > 0 },
		...prefs,
		status: { ready: s.ready, updatedAt: s.updatedAt, trouble: s.trouble?.why ?? null, rate: s.rate, hasToken: s.hasToken, level: s.summary?.level ?? 'info' },
		alerts: al,
		waiting: delayed.get(),
		// Read-only for now: switched in Settings, not in the .env file.
		locked: getSetting(db, 'actions_locked', false) === true,
		search: (s.repos ?? []).map((/** @type {any} */ r) => ({ label: r.label, hint: r.full_name, href: `/app/${r.full_name}`, icon: r.icon ?? 'box' })),
		panelUpdate: u.behind > 0 && !u.held ? u.behind : 0
	};
}
