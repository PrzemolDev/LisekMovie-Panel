// Notifications: tell the owner on Discord, a webhook or e-mail when something important happens
// (tests broke on the main branch, tests are green again, a new version was released).
// Settings and secrets (webhook URLs) stay in the panel's database, never in the browser.
import { createHmac } from 'node:crypto';
import { getSetting, setSetting, audit } from './db.js';
import * as A from './analyze.js';
import { discordMessage, panelAddress } from './discord.js';

const DISCORD_AVATAR = process.env.DISCORD_AVATAR_URL ?? 'https://raw.githubusercontent.com/LisekMovieApp/LisekMovie-Desktop/main/assets/icons/app/icon-512.png';

export const EVENT_KINDS = {
	ci_failed: { label: 'Testy nie przeszły na głównej gałęzi', default: true },
	ci_fixed: { label: 'Testy znowu przechodzą', default: true },
	release: { label: 'Nowa wersja wydana', default: true },
	ci_cancelled_github: { label: 'GitHub nie miał maszyny dla testów', default: false },
	stuck: { label: 'Testy utknęły w kolejce', default: false },
	host_down: { label: 'Maszyna serwera nie odpowiada (i gdy wraca)', default: true },
	host_service: { label: 'Serwer LisekMovie na maszynie przestał działać (i gdy wraca)', default: true },
	host_warn: { label: 'Maszyna: pełny dysk, awaria dysku, przegrzanie, praca na baterii, nieudana aktualizacja', default: true },
	inbox: { label: 'Nowe filmy w folderze „Do dodania”', default: true },
	pc_warn: { label: 'Mój komputer: mało miejsca, awaria dysku, przegrzanie', default: true },
	pc_gone: { label: 'Mój drugi komputer zniknął z sieci (i gdy wraca)', default: true },
	security: { label: 'Bezpieczeństwo: logowanie z nowego urządzenia, zmiana hasła i kluczy', default: true },
	token: { label: 'Token GitHuba niedługo wygaśnie', default: true },
	weekly: { label: 'Raport raz w tygodniu', default: true }
};

export const DEFAULT_NOTIFY = {
	discord: '',
	webhook: '',
	webhookSecret: '',
	email: '',
	events: Object.fromEntries(Object.entries(EVENT_KINDS).map(([k, v]) => [k, v.default])),
	quiet: { on: false, from: 22, to: 8 },
	/** Discord user IDs mentioned when something serious happens. */
	mention: /** @type {string[]} */ ([]),
	/** Serious things also come in quiet hours. */
	urgentAlways: true,
	/** Everything else comes to Discord without a sound. */
	silent: true,
	weekly: { day: 0, hour: 18 },
	/** Address outside that is told every few minutes that the panel is alive (heartbeat.js). */
	heartbeat: '',
	tz: 'Europe/Warsaw'
};

/** @param {import('node:sqlite').DatabaseSync} db */
export const notifySettings = (db) => {
	const s = getSetting(db, 'notify', {});
	return { ...DEFAULT_NOTIFY, ...s, events: { ...DEFAULT_NOTIFY.events, ...(s.events ?? {}) }, quiet: { ...DEFAULT_NOTIFY.quiet, ...(s.quiet ?? {}) }, weekly: { ...DEFAULT_NOTIFY.weekly, ...(s.weekly ?? {}) } };
};

/** A Discord webhook address, nothing else. @param {string} u */
export const isDiscordUrl = (u) => /^https:\/\/(discord|discordapp|ptb\.discord|canary\.discord)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(u);
/** @param {string} u */
export const isHttpsUrl = (u) => {
	try {
		return new URL(u).protocol === 'https:';
	} catch {
		return false;
	}
};

/** Failures of the machine or the server: they mention people and do not wait for the morning. */
const SERIOUS = new Set(['host_down', 'host_service', 'host_warn', 'pc_warn']);
export const isUrgent = (/** @type {{ kind: string, level: string }} */ e) => SERIOUS.has(e.kind) && e.level === 'bad';
/** "It works again" after such a failure. */
const isRelief = (/** @type {{ kind: string, level: string }} */ e) => (e.kind === 'host_down' || e.kind === 'host_service') && e.level === 'ok';

/** Discord user IDs from a text field; null when something else is there. @param {string} s */
export function parseMentions(s) {
	const ids = [...new Set(s.split(/[\s,;]+/).filter(Boolean).map((x) => x.replace(/^<@!?(\d+)>$/, '$1')))];
	return ids.length <= 10 && ids.every((x) => /^\d{17,20}$/.test(x)) ? ids : null;
}

/** Show only the start of a secret address. @param {string} u */
export const mask = (u) => (u ? u.slice(0, Math.min(36, Math.floor(u.length / 2))) + '…' : '');

/**
 * What changed between two looks at GitHub, as notification events.
 * `seen` remembers what was already announced, so a restart doesn't repeat anything.
 * @param {any[]} repos collector snapshot repos
 * @param {{wf: Record<string, {id: number, state: string, bad?: boolean}>, releases: Record<string, string[]>, seeded?: boolean}} seen
 * @param {{queueStuckMinutes: number}} settings
 */
export function detect(repos, seen, settings, now = Date.now()) {
	/** @type {{kind: keyof typeof EVENT_KINDS, repo: string, label: string, title: string, text: string, url: string, level: 'bad'|'ok'|'warn'|'info', button?: string, small?: string}[]} */
	const ev = [];
	const first = !seen.seeded;
	for (const r of repos) {
		if (r.error) continue;
		for (const w of r.workflows || []) {
			if (!w.counted) continue;
			const key = `${r.full_name}|${w.name}`;
			const x = w.latest;
			const st = A.state(x);
			const prev = seen.wf[key];
			if (prev && prev.id === x.id && prev.state === st) continue;
			if (st === 'queued' && A.minutesBetween(x.created, new Date(now).toISOString()) >= settings.queueStuckMinutes && prev?.state !== 'stuck') {
				if (!first) ev.push({ kind: 'stuck', repo: r.full_name, label: r.label, title: `${r.label}: testy „${w.name}” czekają na maszynę`, text: `Czekają już ${Math.round(A.minutesBetween(x.created, new Date(now).toISOString()))} min. Zwykle to brak wolnej maszyny po stronie GitHuba (najczęściej macOS ARM).`, url: x.url, level: 'warn', button: 'Zobacz testy' });
				seen.wf[key] = { id: x.id, state: 'stuck' };
				continue;
			}
			if (st === 'run' || st === 'queued') continue;
			// A red run followed by one GitHub had no machine for is still to be fixed.
			const wasBad = prev?.state === 'bad' || !!prev?.bad;
			seen.wf[key] = { id: x.id, state: st, ...(st === 'cancelled' && wasBad ? { bad: true } : {}) };
			if (first) continue;
			if (st === 'bad' && prev?.id !== x.id) {
				const why = w.detail?.jobs?.find((/** @type {any} */ j) => j.failedSteps?.length);
				const ex = A.explainFailure(why?.name ?? '', why?.failedSteps?.[0]);
				ev.push({ kind: 'ci_failed', repo: r.full_name, label: r.label, title: `❌ ${r.label}: testy „${w.name}” nie przeszły`, text: `Zmiana: „${x.title}” (${x.sha}). ${ex.text}`, url: x.url, level: 'bad', button: 'Zobacz testy' });
			} else if (st === 'ok' && wasBad) {
				ev.push({ kind: 'ci_fixed', repo: r.full_name, label: r.label, title: `✅ ${r.label}: testy „${w.name}” znowu przechodzą`, text: `Zmiana: „${x.title}” (${x.sha}).`, url: x.url, level: 'ok', button: 'Zobacz testy' });
			} else if (st === 'cancelled' && w.detail?.cancel?.cause === 'github') {
				ev.push({ kind: 'ci_cancelled_github', repo: r.full_name, label: r.label, title: `⚠️ ${r.label}: GitHub nie miał maszyny dla testów „${w.name}”`, text: w.detail.cancel.text, url: x.url, level: 'warn', button: 'Zobacz testy' });
			}
		}
		const tags = (r.releases || []).filter((/** @type {any} */ x) => !x.draft && !x.helper).map((/** @type {any} */ x) => x.tag);
		const known = seen.releases[r.full_name];
		if (known && !first) {
			const last = (r.releases || []).find((/** @type {any} */ x) => !x.draft && !x.helper && known.includes(x.tag))?.tag;
			for (const rel of (r.releases || []).filter((/** @type {any} */ x) => !x.draft && !x.helper && !known.includes(x.tag))) {
				ev.push({ kind: 'release', repo: r.full_name, label: r.label, title: `🎉 ${r.label}: nowa wersja ${rel.tag}${rel.pre ? ' (testowa)' : ''}`, text: rel.assets?.length ? 'Nowa wersja jest do pobrania.' : 'Nowa wersja jest na GitHubie.', small: [rel.assets?.length ? `${rel.assets.length} ${A.plural(rel.assets.length, 'plik', 'pliki', 'plików')}` : '', last ? `poprzednia: ${last}` : ''].filter(Boolean).join(' · '), url: rel.url, level: 'ok', button: rel.assets?.length ? 'Zobacz i pobierz' : 'Zobacz' });
			}
		}
		seen.releases[r.full_name] = [...new Set([...(known ?? []), ...tags])].slice(-50);
	}
	seen.seeded = true;
	return ev;
}

/** Is it quiet time now (hours in the owner's time zone)? @param {{on: boolean, from: number, to: number}} q @param {string} tz */
export function isQuiet(q, tz, now = new Date()) {
	if (!q.on || q.from === q.to) return false;
	const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: tz }).format(now));
	return q.from < q.to ? h >= q.from && h < q.to : h >= q.from || h < q.to;
}

/**
 * @param {{ db: import('node:sqlite').DatabaseSync, collector: any, fetchImpl?: typeof fetch, mailer?: (to: string, subject: string, text: string) => Promise<void>, log?: (m: string) => void }} deps
 */
export function createNotifier({ db, collector, fetchImpl = fetch, mailer, log = console.log }) {
	/** @type {Record<string, string>} */
	const lastError = {};

	/** Serious events go in a message of their own, so the rest can stay without a sound. @param {any[]} events @param {ReturnType<typeof notifySettings>} cfg */
	async function send(events, cfg) {
		await sendOne(events.filter(isUrgent), cfg, true);
		await sendOne(events.filter((e) => !isUrgent(e)), cfg, false);
	}

	/** @param {any[]} events @param {ReturnType<typeof notifySettings>} cfg @param {boolean} urgent */
	async function sendOne(events, cfg, urgent) {
		if (!events.length) return;
		const digest = events.length > 1;
		const title = digest ? `LisekMovie: ${events.length} ${A.plural(events.length, 'zdarzenie', 'zdarzenia', 'zdarzeń')}` : events[0].title;
		const text = events.map((e) => [digest ? `• ${e.title}` : '', e.text, e.next, e.small, e.url].filter(Boolean).join(digest ? '\n  ' : '\n')).join('\n');
		/** @type {Promise<void>[]} */
		const jobs = [];
		if (cfg.discord) {
			const m = discordMessage(events, { mention: urgent ? cfg.mention : [], silent: !urgent && cfg.silent, panel: panelAddress(process.env), image: DISCORD_AVATAR });
			jobs.push(post('discord', `${cfg.discord}?with_components=true`, m.body, undefined, { url: cfg.discord, body: m.plain }));
		}
		if (cfg.webhook) jobs.push(post('webhook', cfg.webhook, { source: 'lisekmovie-panel', events: events.map(({ kind, repo, label, title, text, url, level }) => ({ kind, repo, label, title, text, url, level })) }, cfg.webhookSecret));
		if (cfg.email && mailer) {
			jobs.push(
				mailer(cfg.email, title, text).then(
					() => void delete lastError.email,
					(e) => void (lastError.email = String(e.message || e))
				)
			);
		}
		await Promise.all(jobs);
	}

	/**
	 * @param {string} name @param {string} url @param {any} body @param {string} [secret]
	 * @param {{ url: string, body: any }} [plain] sent instead when the other side does not accept the first: an alarm must arrive, even a less pretty one
	 */
	async function post(name, url, body, secret, plain) {
		const json = JSON.stringify(body);
		/** @type {Record<string, string>} */
		const headers = { 'Content-Type': 'application/json', 'User-Agent': 'lisekmovie-panel' };
		if (secret) headers['X-LisekMovie-Signature'] = 'sha256=' + createHmac('sha256', secret).update(json).digest('hex');
		try {
			const res = await fetchImpl(url, { method: 'POST', headers, body: json, signal: AbortSignal.timeout(15000) });
			if (res.status === 400 && plain) {
				const why = await res.text().catch(() => '');
				log(`notify ${name}: the card was refused, sending a plain message (${why.slice(0, 300)})`);
				return await post(name, plain.url, plain.body);
			}
			if (!res.ok) throw new Error(res.status === 404 || res.status === 401 ? 'zły adres (serwer go nie zna, sprawdź czy webhook nie został usunięty)' : res.status === 429 ? 'za dużo wiadomości naraz, spróbuj za chwilę' : `serwer odpowiedział błędem ${res.status}`);
			delete lastError[name];
		} catch (e) {
			const m = /** @type {Error} */ (e).message;
			lastError[name] = /fetch failed|ENOTFOUND|ECONNREFUSED|timeout|aborted/i.test(m) ? 'brak połączenia z serwerem (internet albo zły adres)' : m;
			log(`notify ${name}: ${lastError[name]}`);
		}
	}

	/** @param {any} snapshot */
	async function onSnapshot(snapshot) {
		const seen = getSetting(db, 'notify_seen', { wf: {}, releases: {} });
		const settings = { queueStuckMinutes: 15, ...getSetting(db, 'settings', {}) };
		const events = detect(snapshot.repos, seen, settings);
		setSetting(db, 'notify_seen', seen);
		await deliver(events);
	}

	/** Send events now, or keep them for after quiet hours. @param {any[]} raw */
	async function deliver(raw) {
		const cfg = notifySettings(db);
		const events = raw.filter((e) => cfg.events[e.kind]);
		/** @type {any[]} */
		const queue = getSetting(db, 'notify_queue', []);
		const enabled = cfg.discord || cfg.webhook || cfg.email;
		if (!enabled) return;
		if (isQuiet(cfg.quiet, cfg.tz)) {
			const now = cfg.urgentAlways ? events.filter((e) => isUrgent(e) || isRelief(e)) : [];
			const later = events.filter((e) => !now.includes(e));
			if (later.length) setSetting(db, 'notify_queue', [...queue, ...later].slice(-50));
			await send(now, cfg);
			return;
		}
		const all = [...queue, ...events];
		if (queue.length) setSetting(db, 'notify_queue', []);
		await send(all, cfg);
	}

	return {
		start() {
			collector.subscribe((/** @type {any} */ s) => onSnapshot(s).catch((e) => log('notify: ' + e.message)));
		},
		/** Events from elsewhere (the server machine monitor). @param {any[]} events */
		push(events) {
			deliver(events).catch((e) => log('notify: ' + e.message));
		},
		lastError: () => ({ ...lastError }),
		/** One message now, whatever the quiet hours and the chosen kinds say: someone asked for it. @param {any} event */
		async sendNow(event) {
			const cfg = notifySettings(db);
			if (!cfg.discord && !cfg.webhook && !(cfg.email && mailer)) return { none: 'Nie ma dokąd wysłać wiadomości. Najpierw wpisz adres Discorda, webhooka albo e-mail i zapisz.' };
			await send([event], cfg);
			return { ...lastError };
		},
		/** Send a test message to every configured channel. @param {string} who */
		async test(who) {
			const cfg = notifySettings(db);
			// Nothing to send to: "sent" would be a lie. Errors of a channel that is gone don't count either.
			for (const k of Object.keys(lastError)) if (!cfg[/** @type {'discord'} */ (k)]) delete lastError[k];
			if (!cfg.discord && !cfg.webhook && !cfg.email) return { none: 'Nie ma dokąd wysłać wiadomości. Najpierw wpisz adres Discorda, webhooka albo e-mail i zapisz.' };
			if (cfg.email && !mailer) {
				if (!cfg.discord && !cfg.webhook) return { none: 'Panel nie ma skrzynki do wysyłania e-maili. Ustaw SMTP_URL w pliku .env i uruchom panel ponownie.' };
				lastError.email = 'panel nie ma skrzynki do wysyłania (SMTP_URL w pliku .env)';
			}
			await send([{ kind: 'release', repo: '', label: 'Panel', title: '🔔 Test powiadomień z LisekMovie Panel', text: `Jeśli to widzisz, powiadomienia działają. Wysłał: ${who}.`, url: '', level: 'info', page: '/ustawienia?zakladka=powiadomienia', pageButton: 'Ustawienia powiadomień' }], cfg);
			// How a failure will look, with the mention. Only when someone is to be mentioned: otherwise it says nothing new.
			if (cfg.discord && cfg.mention.length) await send([{ kind: 'host_service', repo: '', label: 'Panel', title: '🔴 Próba: tak będzie wyglądać awaria', text: 'Nic się nie stało. Przy prawdziwej awarii panel oznaczy te same osoby.', next: 'nic, to tylko próba.', url: '', level: 'bad', page: '/maszyna', pageButton: 'Otwórz Maszynę' }], { ...cfg, webhook: '', email: '' });
			audit(db, who, 'test powiadomień', '', Object.keys(lastError).length ? 'błąd: ' + JSON.stringify(lastError) : 'ok');
			return { ...lastError };
		}
	};
}

/** E-mail through SMTP, set in .env as SMTP_URL (e.g. smtps://user:pass@smtp.example.com:465). */
export function createMailer() {
	const url = process.env.SMTP_URL?.trim();
	if (!url) return undefined;
	const from = process.env.SMTP_FROM?.trim() || 'LisekMovie Panel <panel@localhost>';
	/** @type {any} */
	let t;
	return async (/** @type {string} */ to, /** @type {string} */ subject, /** @type {string} */ text) => {
		t ??= (await import('nodemailer')).createTransport(url);
		await t.sendMail({ from, to, subject, text });
	};
}
