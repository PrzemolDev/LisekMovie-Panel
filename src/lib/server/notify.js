// Notifications: tell the owner on Discord, a webhook or e-mail when something important happens
// (tests broke on the main branch, tests are green again, a new version was released).
// Settings and secrets (webhook URLs) stay in the panel's database, never in the browser.
import { createHmac } from 'node:crypto';
import { getSetting, setSetting, audit } from './db.js';
import * as A from './analyze.js';
import { createDeliveries } from './deliveries.js';
import { discordMessage, fitting, panelAddress } from './discord.js';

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
	/** @type {{kind: keyof typeof EVENT_KINDS, repo: string, label: string, title: string, text: string, url: string, level: 'bad'|'ok'|'warn'|'info', button?: string, small?: string, key?: string}[]} */
	const ev = [];
	const first = !seen.seeded;
	for (const r of repos) {
		if (r.error) continue;
		for (const w of r.workflows || []) {
			if (!w.counted) continue;
			const key = `${r.full_name}|${w.name}`;
			const x = w.result ?? w.latest;
			const st = A.state(x);
			const prev = seen.wf[key];
			/** The same run, tried again, is a new event. @param {string} kind */
			const once = (kind) => `${kind}|${key}|${x.id}|${x.attempt ?? 1}`;
			if (prev && prev.id === x.id && prev.state === st) continue;
			if (st === 'queued' && A.minutesBetween(x.created, new Date(now).toISOString()) >= settings.queueStuckMinutes && prev?.state !== 'stuck') {
				if (!first) ev.push({ kind: 'stuck', key: once('stuck'), repo: r.full_name, label: r.label, title: `${r.label}: testy „${w.name}” czekają na maszynę`, text: `Czekają już ${Math.round(A.minutesBetween(x.created, new Date(now).toISOString()))} min. Zwykle to brak wolnej maszyny po stronie GitHuba (najczęściej macOS ARM).`, url: x.url, level: 'warn', button: 'Zobacz testy' });
				seen.wf[key] = { id: x.id, state: 'stuck' };
				continue;
			}
			if (st === 'run' || st === 'queued') continue;
			// A red run followed by one that was skipped or had no machine is still to be fixed.
			const wasBad = prev?.state === 'bad' || !!prev?.bad;
			seen.wf[key] = { id: x.id, state: st, ...((st === 'cancelled' || st === 'skipped') && wasBad ? { bad: true } : {}) };
			if (first) continue;
			if (st === 'bad' && prev?.id !== x.id) {
				const why = w.detail?.jobs?.find((/** @type {any} */ j) => j.failedSteps?.length);
				const ex = A.explainFailure(why?.name ?? '', why?.failedSteps?.[0]);
				ev.push({ kind: 'ci_failed', key: once('ci_failed'), repo: r.full_name, label: r.label, title: `❌ ${r.label}: testy „${w.name}” nie przeszły`, text: `Zmiana: „${x.title}” (${x.sha}). ${ex.text}`, url: x.url, level: 'bad', button: 'Zobacz testy' });
			} else if (st === 'ok' && wasBad) {
				ev.push({ kind: 'ci_fixed', key: once('ci_fixed'), repo: r.full_name, label: r.label, title: `✅ ${r.label}: testy „${w.name}” znowu przechodzą`, text: `Zmiana: „${x.title}” (${x.sha}).`, url: x.url, level: 'ok', button: 'Zobacz testy' });
			} else if (st === 'cancelled' && w.detail?.cancel?.cause === 'github') {
				ev.push({ kind: 'ci_cancelled_github', key: once('ci_cancelled_github'), repo: r.full_name, label: r.label, title: `⚠️ ${r.label}: GitHub nie miał maszyny dla testów „${w.name}”`, text: w.detail.cancel.text, url: x.url, level: 'warn', button: 'Zobacz testy' });
			}
		}
		const tags = (r.releases || []).filter((/** @type {any} */ x) => !x.draft && !x.helper).map((/** @type {any} */ x) => x.tag);
		const known = seen.releases[r.full_name];
		if (known && !first) {
			const last = (r.releases || []).find((/** @type {any} */ x) => !x.draft && !x.helper && known.includes(x.tag))?.tag;
			for (const rel of (r.releases || []).filter((/** @type {any} */ x) => !x.draft && !x.helper && !known.includes(x.tag))) {
				ev.push({ kind: 'release', key: `release|${r.full_name}|${rel.tag}`, repo: r.full_name, label: r.label, title: `🎉 ${r.label}: nowa wersja ${rel.tag}${rel.pre ? ' (testowa)' : ''}`, text: rel.assets?.length ? 'Nowa wersja jest do pobrania.' : 'Nowa wersja jest na GitHubie.', small: [rel.assets?.length ? `${rel.assets.length} ${A.plural(rel.assets.length, 'plik', 'pliki', 'plików')}` : '', last ? `poprzednia: ${last}` : ''].filter(Boolean).join(' · '), url: rel.url, level: 'ok', button: rel.assets?.length ? 'Zobacz i pobierz' : 'Zobacz' });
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

/** Why a message did not go out, and what to do about it. */
class SendError extends Error {
	/** @param {string} m @param {{ final?: boolean, split?: boolean, down?: boolean, after?: number }} [o]
	 * final: trying again changes nothing; split: maybe one of the events is at fault; down: nothing gets through now; after: ms the other side asked to wait */
	constructor(m, o = {}) {
		super(m);
		this.o = o;
	}
}

/** Discord and others say how long to wait in seconds, or give a date. @param {Response} res */
function retryAfter(res) {
	const v = res.headers?.get('retry-after');
	const ms = v ? (Number.isFinite(Number(v)) ? Number(v) * 1000 : Date.parse(v) - Date.now()) : NaN;
	return Math.min(Math.max(Number.isFinite(ms) ? ms : 60e3, 1000), 6 * 3600e3);
}

/** At most this many events in one message. */
const BATCH = 10;
/** An event older than this says when it happened. */
const LATE = 5 * 60e3;
/** A service that refuses a whole message for so long gets its events one by one: one of them may be the reason. */
const SOLO = 3 * 3600e3;
const NOWHERE = 'Nie ma dokąd wysłać wiadomości. Najpierw wpisz adres Discorda, webhooka albo e-mail i zapisz.';
const NO_MAILER = 'panel nie ma skrzynki do wysyłania (SMTP_URL w pliku .env)';

/**
 * @param {{ db: import('node:sqlite').DatabaseSync, collector: any, fetchImpl?: typeof fetch, mailer?: (to: string, subject: string, text: string) => Promise<void>, log?: (m: string) => void, now?: () => number }} deps
 */
export function createNotifier({ db, collector, fetchImpl = fetch, mailer, log = console.log, now = Date.now }) {
	const box = createDeliveries(db, now);
	/** @typedef {import('./deliveries.js').Channel} Channel */
	/** @typedef {import('./deliveries.js').Row} Row */
	const CHANNELS = /** @type {Channel[]} */ (['discord', 'webhook', 'email']);
	/** @param {ReturnType<typeof notifySettings>} cfg */
	const channels = (cfg) => CHANNELS.filter((c) => cfg[c]);
	/** A service that asked to be left alone until then. @type {Partial<Record<Channel, number>>} */
	const paused = {};
	/** @type {Partial<Record<Channel, Promise<void>>>} */
	const running = {};
	/** @type {Set<Channel>} */
	const more = new Set();

	box.recover();
	// Panels up to 1.3.0 kept messages for after the quiet hours in one setting.
	const old = getSetting(db, 'notify_queue', []);
	if (old.length) {
		const cfg = notifySettings(db);
		together(() => {
			for (const e of old) for (const c of channels(cfg)) box.add(e, c);
			db.prepare("DELETE FROM settings WHERE key = 'notify_queue'").run();
		});
	}

	/** All of it is saved or nothing. @param {() => void} fn */
	function together(fn) {
		db.exec('SAVEPOINT notify');
		try {
			fn();
			db.exec('RELEASE notify');
		} catch (e) {
			db.exec('ROLLBACK TO notify; RELEASE notify');
			throw e;
		}
	}

	/** One message with these events. Throws a SendError. @param {Channel} channel @param {Row[]} rows @param {ReturnType<typeof notifySettings>} cfg */
	async function sendOne(channel, rows, cfg) {
		const urgent = isUrgent(rows[0].event);
		const when = (/** @type {number} */ t) => new Intl.DateTimeFormat('pl-PL', { timeZone: cfg.tz, day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(t);
		const events = rows.map((r) => (now() - r.at > LATE && !r.event.report ? { ...r.event, text: `Zdarzenie: ${when(r.at)}. ${r.event.text ?? ''}`.trim() } : r.event));
		if (channel === 'discord') {
			const m = discordMessage(events, { mention: urgent ? cfg.mention : [], silent: !urgent && cfg.silent, panel: panelAddress(process.env), image: DISCORD_AVATAR });
			// wait=true: Discord answers when the message is there, not when it has taken the request.
			return post(channel, `${cfg.discord}?wait=true&with_components=true`, m.body, {}, { url: `${cfg.discord}?wait=true`, body: m.plain });
		}
		if (channel === 'webhook') {
			const body = { source: 'lisekmovie-panel', events: rows.map(({ id, at, event: { kind, repo, label, title, text, url, level } }) => ({ kind, repo, label, title, text, url, level, id, at: new Date(at).toISOString() })) };
			/** @type {Record<string, string>} */
			// The same numbers come again when a message is repeated, so the other side can drop it.
			const headers = { 'X-LisekMovie-Delivery': rows.map((r) => r.id).join(',') };
			if (cfg.webhookSecret) headers['X-LisekMovie-Signature'] = 'sha256=' + createHmac('sha256', cfg.webhookSecret).update(JSON.stringify(body)).digest('hex');
			return post(channel, cfg.webhook, body, headers);
		}
		if (!mailer) throw new SendError(NO_MAILER, { final: true });
		const digest = events.length > 1;
		const title = digest ? `LisekMovie: ${events.length} ${A.plural(events.length, 'zdarzenie', 'zdarzenia', 'zdarzeń')}` : events[0].title;
		const text = events.map((e) => [digest ? `• ${e.title}` : '', e.text, e.next, e.small, e.url].filter(Boolean).join(digest ? '\n  ' : '\n')).join('\n');
		try {
			await mailer(cfg.email, title, text);
		} catch (e) {
			const { code, responseCode } = /** @type {any} */ (e);
			if (code === 'EAUTH') throw new SendError('serwer poczty odrzucił login albo hasło (SMTP_URL w pliku .env)', { final: true });
			if (responseCode >= 500) throw new SendError(`serwer poczty odmówił (błąd ${responseCode}), sprawdź adres e-mail`, { final: true });
			throw new SendError(responseCode ? `serwer poczty prosi, żeby spróbować później (błąd ${responseCode})` : 'brak połączenia z serwerem poczty', { down: true });
		}
	}

	/**
	 * @param {string} name @param {string} url @param {any} body @param {Record<string, string>} [extra] headers
	 * @param {{ url: string, body: any }} [plain] sent instead when the other side does not accept the first: an alarm must arrive, even a less pretty one
	 * @returns {Promise<void>}
	 */
	async function post(name, url, body, extra = {}, plain) {
		/** @type {Response} */
		let res;
		try {
			res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'lisekmovie-panel', ...extra }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
		} catch {
			// The reason from Node can hold the address, which is a secret.
			throw new SendError('brak połączenia z serwerem (internet albo zły adres)', { down: true });
		}
		if (res.ok) return;
		if (res.status === 400 && plain) {
			const why = await res.text().catch(() => '');
			log(`notify ${name}: the card was refused, sending a plain message (${why.slice(0, 300)})`);
			return post(name, plain.url, plain.body, extra);
		}
		if ([401, 403, 404, 410].includes(res.status)) throw new SendError('zły adres (serwer go nie zna, sprawdź czy webhook nie został usunięty)', { final: true });
		if (res.status === 429) throw new SendError('za dużo wiadomości naraz, serwer prosi o przerwę', { down: true, after: retryAfter(res) });
		if (res.status >= 500 || res.status === 408 || res.status === 425) throw new SendError(`serwer odpowiedział błędem ${res.status}`, { split: res.status === 500 });
		throw new SendError(`serwer nie przyjął wiadomości (błąd ${res.status})`, { final: true, split: true });
	}

	/** Which of the waiting messages go together: the serious ones first and apart, so the rest can stay without a sound. @param {Row[]} rows @param {Set<number>} solo */
	function nextBatch(rows, solo) {
		const urgent = rows.filter((r) => isUrgent(r.event));
		const group = urgent.length ? urgent : rows;
		// The weekly report has a look of its own, which a list of events would lose.
		const alone = (/** @type {Row} */ r) => r.event.report || solo.has(r.id) || (r.since != null && now() - r.since > SOLO && /błędem 5/.test(r.error ?? ''));
		if (alone(group[0])) return group.slice(0, 1);
		const end = group.findIndex(alone);
		const list = group.slice(0, Math.min(BATCH, end < 0 ? BATCH : end));
		return list.length > 1 && list[0].channel === 'discord' ? list.slice(0, fitting(list.map((r) => ({ ...r.event, text: `${'x'.repeat(40)}${r.event.text ?? ''}` })), panelAddress(process.env))) : list;
	}

	/** Send what is due on one channel. @param {Channel} channel */
	async function pass(channel) {
		/** @type {Set<number>} */
		const tried = new Set();
		/** @type {Set<number>} */
		const solo = new Set();
		// Something has just got through: the ones that wait for their next try do not have to any more.
		let open = false;
		for (let refused = 0; refused < 3; ) {
			const cfg = notifySettings(db);
			const waiting = box.waiting(channel);
			if (!waiting.length) return;
			if (!cfg[channel]) return box.failed(waiting.map((r) => r.id), 'ten kanał usunięto z ustawień');
			if ((paused[channel] ?? 0) > now()) return;
			const quiet = isQuiet(cfg.quiet, cfg.tz, new Date(now()));
			const may = waiting.filter((r) => !tried.has(r.id) && (!quiet || passes(r, cfg)));
			// One message is due: the ones that wait for their next try go with it, so everything arrives in order.
			if (!may.some((r) => open || (r.next_at ?? 0) <= now())) return;
			const batch = nextBatch(may, solo);
			const ids = batch.map((r) => r.id);
			box.begin(ids);
			try {
				await sendOne(channel, batch, cfg);
				box.sent(ids);
				refused = 0;
				open = true;
			} catch (e) {
				const { message, o } = e instanceof SendError ? e : new SendError('nie udało się wysłać (błąd panelu)');
				log(`notify ${channel}: ${message}`);
				if (o.split && o.final && ids.length > 1) {
					box.later(ids, message, 0);
					ids.forEach((id) => solo.add(id));
					continue;
				}
				ids.forEach((id) => tried.add(id));
				if (o.final) {
					box.failed(ids, message);
					continue;
				}
				box.later(ids, message, o.after);
				refused++;
				const until = box.get(ids[0])?.next_at ?? now() + 60e3;
				if (o.after) paused[channel] = now() + o.after;
				if (o.down || refused >= 3 || !batch.some((r) => r.since != null && now() - r.since > SOLO)) return box.hold(channel, until);
			}
		}
	}

	/** Does this message go out in quiet hours? @param {Row} r @param {ReturnType<typeof notifySettings>} cfg */
	const passes = (r, cfg) => !!r.once || (cfg.urgentAlways && (isUrgent(r.event) || isRelief(r.event)));

	/** One pass at a time on a channel, or a message could go twice. @param {Channel} channel @returns {Promise<void>} */
	function flushOne(channel) {
		more.add(channel);
		return (running[channel] ??= (async () => {
			try {
				while (more.delete(channel)) await pass(channel);
			} catch (e) {
				log('notify: ' + /** @type {Error} */ (e).message);
			} finally {
				delete running[channel];
			}
		})());
	}
	const flush = () => Promise.all(CHANNELS.map(flushOne)).then(() => {});

	/** Put events in the queue of every channel. @param {any[]} raw */
	function enqueue(raw) {
		const cfg = notifySettings(db);
		for (const e of raw.filter((e) => cfg.events[e.kind])) for (const c of channels(cfg)) box.add(e, c);
		for (const c of channels(cfg)) box.trim(c, isUrgent);
		box.prune();
	}

	/** One message now, tried once. @param {any} event @param {Channel[]} to @param {ReturnType<typeof notifySettings>} cfg @returns {Promise<Record<string, string>>} what failed */
	async function direct(event, to, cfg) {
		/** @type {Record<string, string>} */
		const errors = {};
		await Promise.all(to.map(async (c) => {
			const id = /** @type {number} */ (box.add(event, c, { once: true }));
			box.begin([id]);
			try {
				await sendOne(c, [/** @type {Row} */ (box.get(id))], cfg);
				box.sent([id]);
			} catch (e) {
				errors[c] = e instanceof SendError ? e.message : 'nie udało się wysłać (błąd panelu)';
				box.failed([id], errors[c]);
			}
		}));
		box.prune();
		// It works again: what waited can go.
		for (const c of to) if (!errors[c] && box.wake(c)) flushOne(c);
		return errors;
	}

	/** The database cannot be written, for example on a full disk: the alarm about that must still go out. Tried once. @param {any[]} events */
	function unsaved(events) {
		const cfg = notifySettings(db);
		for (const event of events.filter((e) => cfg.events[e.kind] && isUrgent(e)))
			for (const channel of channels(cfg)) sendOne(channel, [/** @type {Row} */ ({ id: 0, at: now(), channel, event })], cfg).catch((e) => log(`notify ${channel}: ${e.message}`));
	}

	/** @param {any} snapshot */
	async function onSnapshot(snapshot) {
		const seen = getSetting(db, 'notify_seen', { wf: {}, releases: {} });
		const settings = { queueStuckMinutes: 15, ...getSetting(db, 'settings', {}) };
		const events = detect(snapshot.repos, seen, settings);
		// "Already announced" and the announcement are saved together: a panel closed in between loses neither.
		together(() => {
			enqueue(events);
			setSetting(db, 'notify_seen', seen);
		});
		await flush();
	}

	return {
		start() {
			collector.subscribe((/** @type {any} */ s) => onSnapshot(s).catch((e) => log('notify: ' + e.message)));
			// Next tries, and the end of quiet hours.
			setInterval(flush, 15e3).unref?.();
			flush();
		},
		/** Events from elsewhere (the server machine monitor). Saved before this returns. @param {any[]} events */
		push(events) {
			try {
				together(() => enqueue(events));
				flush();
			} catch (e) {
				log('notify: ' + /** @type {Error} */ (e).message);
				unsaved(events);
			}
		},
		flush,
		lastError() {
			const cfg = notifySettings(db);
			return /** @type {Record<string, string>} */ (Object.fromEntries(channels(cfg).map((c) => [c, box.last(c)?.error]).filter(([, e]) => e)));
		},
		/** Channels that messages have not been getting through for a while. @returns {Channel[]} */
		trouble: () => channels(notifySettings(db)).filter((c) => {
			const l = box.last(c);
			return l?.error && (l.status === 'failed' || (l.since != null && now() - l.since > 10 * 60e3));
		}),
		/** What was sent and what was not, newest first. @param {{ security: boolean, limit?: number }} o */
		history(o) {
			const cfg = notifySettings(db);
			const quiet = isQuiet(cfg.quiet, cfg.tz, new Date(now()));
			return box.list(o).map((r) => ({
				id: r.id, at: r.at, channel: r.channel, kind: r.event.kind, level: r.event.level, title: r.event.title, text: r.event.text ?? '', status: r.status, attempts: r.attempts,
				error: r.error, triedAt: r.tried_at, sentAt: r.sent_at, nextAt: r.next_at, afterQuiet: r.status === 'wait' && quiet && !passes(r, cfg)
			}));
		},
		/**
		 * One more try for a message that did not go out, or for all of them. One that was delivered is never sent again.
		 * @param {number|'all'} which @param {{ security: boolean }} o @returns {Promise<{ sent: number, left: number, error: string|null }>}
		 */
		async retry(which, { security }) {
			const cfg = notifySettings(db);
			const ids = (which === 'all' ? box.failedIds() : [which]).filter((id) => {
				const r = box.get(id);
				return r && (security || r.event.kind !== 'security') && cfg[r.channel] && box.again(id);
			});
			if (!ids.length) return { sent: 0, left: 0, error: 'Tej wiadomości nie można wysłać jeszcze raz: już doszła, właśnie jest wysyłana albo jej kanału nie ma w ustawieniach.' };
			await flush();
			const after = ids.map((id) => box.get(id)).filter((r) => r != null);
			const left = after.filter((r) => r.status !== 'sent');
			return { sent: after.length - left.length, left: left.length, error: left[0]?.error ?? (left.length ? 'serwer prosi o przerwę, panel wyśle ją później' : null) };
		},
		/** One message now, whatever the quiet hours and the chosen kinds say: someone asked for it. @param {any} event */
		async sendNow(event) {
			const cfg = notifySettings(db);
			if (!cfg.discord && !cfg.webhook && !(cfg.email && mailer)) return { none: NOWHERE };
			return direct(event, channels(cfg), cfg);
		},
		/** Send a test message to every configured channel. @param {string} who */
		async test(who) {
			const cfg = notifySettings(db);
			// Nothing to send to: "sent" would be a lie.
			if (!cfg.discord && !cfg.webhook && !cfg.email) return { none: NOWHERE };
			if (cfg.email && !mailer && !cfg.discord && !cfg.webhook) return { none: 'Panel nie ma skrzynki do wysyłania e-maili. Ustaw SMTP_URL w pliku .env i uruchom panel ponownie.' };
			const errors = await direct({ kind: 'release', repo: '', label: 'Panel', title: '🔔 Test powiadomień z LisekMovie Panel', text: `Jeśli to widzisz, powiadomienia działają. Wysłał: ${who}.`, url: '', level: 'info', page: '/ustawienia?zakladka=powiadomienia', pageButton: 'Ustawienia powiadomień' }, channels(cfg), cfg);
			// How a failure will look, with the mention. Only when someone is to be mentioned: otherwise it says nothing new.
			if (cfg.discord && cfg.mention.length) Object.assign(errors, await direct({ kind: 'host_service', repo: '', label: 'Panel', title: '🔴 Próba: tak będzie wyglądać awaria', text: 'Nic się nie stało. Przy prawdziwej awarii panel oznaczy te same osoby.', next: 'nic, to tylko próba.', url: '', level: 'bad', page: '/maszyna', pageButton: 'Otwórz Maszynę' }, ['discord'], cfg));
			audit(db, who, 'test powiadomień', '', Object.keys(errors).length ? 'błąd: ' + JSON.stringify(errors) : 'ok');
			return errors;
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
