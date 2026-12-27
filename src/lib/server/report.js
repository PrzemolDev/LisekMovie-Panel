// Answers built from many places at once: "can people watch now?", one timeline of everything that happened,
// and a report about the panel and the machine for an AI assistant, with everything private taken out.
import { totalmem } from 'node:os';
import { redact } from './diagnose.js';

/** @typedef {import('./diagnose.js').Check} Check */

/**
 * One answer to "can people watch films now?" from the list of checks. The first thing that stops watching decides.
 * @param {{ list: Check[], error?: string|null }} res @param {{ label: string, exists?: boolean }[]|null} folders library folders, null: not known
 * @returns {{ level: 'ok'|'warn'|'bad'|'info', title: string, text: string, next?: string }}
 */
export function canWatch({ list, error }, folders) {
	const by = Object.fromEntries(list.map((c) => [c.id, c])), is = (/** @type {string} */ id, /** @type {string} */ level) => by[id]?.level === level;
	if (!by.service && !by.http) return { level: 'info', title: 'Nie wiadomo, czy można teraz oglądać', text: error || 'Maszyna nie odpowiedziała panelowi.', next: 'Serwer może działać mimo to. Sprawdź w aplikacji.' };
	for (const id of ['service', 'db', 'http']) if (is(id, 'bad')) return { level: 'bad', title: 'Nie, teraz nie można oglądać', text: `${by[id].title}.`, next: by[id].next };
	if (is('http', 'warn') && !/wolno/.test(by.http.title)) return { level: 'warn', title: 'Jeszcze chwila', text: `${by.http.title}. Zwykle trwa to mniej niż minutę.` };
	const gone = (folders ?? []).filter((f) => f.exists === false).map((f) => f.label);
	if (gone.length) return { level: 'bad', title: folders?.length === gone.length ? 'Nie, serwer nie widzi filmów' : 'Tylko część filmów się odtworzy', text: `Serwer działa, ale nie widać folderów: ${gone.join(', ')}.`, next: 'Sprawdź, czy dysk z filmami jest podłączony.' };
	const outside = ['cert', 'public', 'net'].filter((id) => is(id, 'bad') || is(id, 'warn')).map((id) => by[id].title);
	if (outside.length) return { level: 'warn', title: 'W domu tak, poza domem może się nie udać', text: `${outside.join('. ')}.` };
	const slow = [...list.filter((c) => ['temp', 'mem', 'http'].includes(c.id) && ['warn', 'bad'].includes(c.level)), ...list.filter((c) => c.id.startsWith('disk') && c.level === 'bad')].map((c) => c.title);
	if (slow.length) return { level: 'warn', title: 'Tak, ale film może się zacinać', text: `${slow.join('. ')}.` };
	return { level: 'ok', title: 'Tak, można oglądać', text: folders?.length ? 'Serwer odpowiada, baza działa, a foldery z filmami są na miejscu.' : 'Serwer odpowiada i baza działa.' };
}

/** @typedef {{ t: number, kind: 'awaria'|'pliki'|'akcja'|'wiadomosc', level: 'ok'|'warn'|'bad'|'info', title: string, text?: string, who?: string }} Moment */
const good = (/** @type {string|null} */ r) => /^(ok|success|włączone|wyłączone)/i.test(r ?? '');
/**
 * Failures, added films, what people did and messages that did not arrive, on one line of time, the newest first.
 * @param {import('node:sqlite').DatabaseSync} db @param {{ days?: number, admin?: boolean, limit?: number, now?: number }} [o] admin: also what was done in the terminal
 * @returns {Moment[]}
 */
export function timeline(db, { days = 7, admin = false, limit = 400, now = Date.now() } = {}) {
	const from = now - days * 864e5, all = (/** @type {string} */ sql) => /** @type {any[]} */ (db.prepare(sql).all(from));
	/** @type {Moment[]} */
	const out = [];
	for (const i of all('SELECT * FROM incidents WHERE COALESCE(ended_at, seen_at) >= ?')) {
		if (i.started_at >= from) out.push({ t: i.started_at, kind: 'awaria', level: i.level === 'bad' ? 'bad' : 'warn', title: i.title });
		if (i.ended_at) out.push({ t: i.ended_at, kind: 'awaria', level: 'ok', title: `Koniec awarii: ${i.title}`, text: i.helped ? `Pomogło: ${i.helped}` : undefined, who: i.helped_by ?? undefined });
	}
	for (const t of all('SELECT * FROM transfers WHERE at >= ?')) out.push({ t: t.at, kind: 'pliki', level: t.state === 'ok' ? 'ok' : t.state === 'bad' ? 'bad' : 'info', title: t.state === 'ok' ? `Dodano: ${t.title}` : t.state === 'bad' ? `Nie udało się dodać: ${t.title}` : `Przerwano dodawanie: ${t.title}`, text: t.message ?? undefined, who: t.kind === 'auto' ? undefined : t.user });
	for (const a of all(`SELECT * FROM audit WHERE at >= ? ${admin ? '' : "AND action NOT LIKE 'Terminal:%'"} ORDER BY id DESC LIMIT 2000`)) out.push({ t: a.at, kind: 'akcja', level: good(a.result) ? 'info' : 'warn', title: a.action, text: [a.target, good(a.result) ? '' : a.result].filter(Boolean).join(' · ') || undefined, who: a.user });
	for (const d of all("SELECT at, channel, event, error FROM deliveries WHERE at >= ? AND status = 'failed'")) { let e = {}; try { e = JSON.parse(d.event); } catch { /* the title is only a help */ } out.push({ t: d.at, kind: 'wiadomosc', level: 'warn', title: 'Powiadomienie nie doszło', text: [/** @type {any} */ (e).title, d.error].filter(Boolean).join(' · ') }); }
	return out.sort((a, b) => b.t - a.t).slice(0, limit);
}

const escaped = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Secrets, addresses, e-mails and the names given out of a text.
 * @param {string} text @param {string[]} [names] people, computers and addresses the panel knows
 */
export function scrub(text, names = []) {
	let t = redact(text)
		.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '(e-mail)')
		.replace(/\b(?:[0-9a-f]{2}:){5}[0-9a-f]{2}\b/gi, '(adres karty)')
		.replace(/(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.]*\.\d)/g, (ip) => (/^(127\.|0\.0\.0\.0)/.test(ip) ? ip : '(adres IP)'))
		.replace(/(?<![\w:])(?:[0-9a-f]{1,4}:){3,7}(?::?[0-9a-f]{1,4})(?![\w:])/gi, '(adres IP)')
		.replace(/(?<![\w:])(?:fe80|f[cd][0-9a-f]{2}|2[0-9a-f]{3})(?::[0-9a-f]{0,4}){2,7}/gi, '(adres IP)')
		.replace(/\/home\/[^/\s"']+/g, '/home/(osoba)').replace(/([A-Z]:\\+Users\\+)[^\\\s"']+/gi, '$1(osoba)');
	for (const n of [...new Set(names)].filter((x) => x && x.length >= 3).sort((a, b) => b.length - a.length)) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped(n)}(?![\\p{L}\\p{N}])`, 'giu'), '(nazwa)');
	return t;
}

/** Scrub every text inside, so that what is saved as JSON is as clean as the page. @param {any} v @param {string[]} names @returns {any} */
export const scrubAll = (v, names) => (typeof v === 'string' ? scrub(v, names) : Array.isArray(v) ? v.map((x) => scrubAll(x, names)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /(pass|secret|token|api_?key|private)/i.test(k) ? '***' : scrubAll(x, names)])) : v);

/**
 * What an assistant needs to help, in one object.
 * @param {{ version: string, status: any, checks: { list: Check[], error?: string|null }, watch: any, moments: Moment[], library?: any, devices?: any, disks?: any[], log?: string|null, titles?: boolean, now?: number }} x
 */
export function buildReport({ version, status: s, checks, watch, moments, library, devices, disks, log, titles = false, now = Date.now() }) {
	return {
		about: 'Raport panelu LisekMovie dla asystenta AI. Usunięto hasła, klucze, adresy i nazwy osób oraz komputerów.',
		ask: 'Na podstawie raportu wskaż najbardziej prawdopodobną przyczynę problemów, powiedz, co sprawdzić najpierw, i oddziel to, co pewne, od tego, co tylko prawdopodobne.',
		at: new Date(now).toISOString(),
		panel: { version, node: process.version, system: process.platform, memoryGB: Math.round(totalmem() / 2 ** 30) },
		machine: s ? { os: s.os ?? null, kernel: s.kernel ?? null, agent: s.agent ?? null, cpuPercent: s.cpu ?? null, memory: s.mem ?? null, service: s.service ? { state: s.service.state, running: s.service.running, version: s.service.version ?? null, seconds: s.service.seconds ?? null } : null, update: s.update ? { state: s.update.state, exit: s.update.exit ?? null } : null, temperatures: (s.temps ?? []).slice(0, 12) } : null,
		canWatch: { level: watch.level, answer: watch.title, why: watch.text },
		checks: { error: checks.error ?? null, list: checks.list.map(({ level, area, title, text }) => ({ level, area, title, ...(text ? { text } : {}) })) },
		disks: (disks ?? []).map((d) => ({ mount: d.mount, percent: d.pct, size: d.size, free: d.free, perDay: d.outlook ? Math.round(d.outlook.perDay) : null, daysLeft: d.outlook?.left != null ? Math.round(d.outlook.left) : null })),
		library: library && !library.error ? { files: library.total, notRead: library.unread, problems: library.groups.map((/** @type {any} */ g) => ({ kind: g.kind, name: g.label, count: g.count, ...(titles ? { examples: g.list.slice(0, 5).map((/** @type {any} */ i) => i.title) } : {}) })) } : null,
		playback: devices && !devices.error ? { last30days: { plays: devices.stats.plays, withConversion: devices.stats.transcoded, hours: devices.stats.hours }, byApp: devices.watched, filesByApp: devices.sums } : null,
		// Actions carry targets and people, which may be titles and names: only what happened is kept.
		events: moments.slice(0, 80).map((m) => ({ at: new Date(m.t).toISOString(), kind: m.kind, level: m.level, what: titles || m.kind !== 'pliki' ? m.title : m.title.replace(/: .*/, '') })),
		...(log ? { serverLog: log.split('\n').slice(-80) } : {})
	};
}

const size = (/** @type {number} */ n) => `${(n / 1e9).toFixed(0)} GB`;
/** The same report to read and paste. @param {any} r */
export function toMarkdown(r) {
	const L = ['# Raport panelu LisekMovie', '', r.about, '', `**Prośba:** ${r.ask}`, '', `- Utworzony: ${r.at}`, `- Panel: ${r.panel.version}, Node ${r.panel.node}, ${r.panel.system}, ${r.panel.memoryGB} GB RAM`];
	if (r.machine) L.push(`- Maszyna: ${r.machine.os ?? '?'}, jądro ${r.machine.kernel ?? '?'}, agent ${r.machine.agent ?? '?'}, procesor ${r.machine.cpuPercent ?? '?'}%`);
	if (r.machine?.service) L.push(`- Usługa serwera: ${r.machine.service.running ? 'działa' : 'nie działa'} (${r.machine.service.state ?? '?'})${r.machine.service.version ? `, wersja ${r.machine.service.version}` : ''}`);
	if (r.machine?.update) L.push(`- Ostatnia aktualizacja serwera: ${r.machine.update.state}${r.machine.update.exit != null ? `, kod ${r.machine.update.exit}` : ''}`);
	L.push('', '## Czy można oglądać?', '', `${r.canWatch.answer}. ${r.canWatch.why}`, '', '## Sprawdzenia', '');
	if (r.checks.error) L.push(`Błąd: ${r.checks.error}`, '');
	for (const c of r.checks.list) L.push(`- [${c.level}] ${c.area}: ${c.title}${c.text ? `. ${c.text}` : ''}`);
	if (r.disks.length) L.push('', '## Dyski', '', ...r.disks.map((/** @type {any} */ d) => `- ${d.mount ?? '?'}: zajęte ${d.percent}%, wolne ${size(d.free)} z ${size(d.size)}${d.daysLeft != null ? `, przy obecnym tempie pełny za ${d.daysLeft} dni` : ''}`));
	if (r.library) L.push('', '## Biblioteka', '', `- Plików: ${r.library.files}, nieodczytanych przez serwer: ${r.library.notRead}`, ...r.library.problems.map((/** @type {any} */ p) => `- ${p.name}: ${p.count}${p.examples?.length ? ` (np. ${p.examples.join('; ')})` : ''}`));
	if (r.playback) L.push('', '## Odtwarzanie, ostatnie 30 dni', '', `- Odtworzeń: ${r.playback.last30days.plays}, z przeliczaniem obrazu: ${r.playback.last30days.withConversion}, godzin: ${r.playback.last30days.hours}`, ...Object.entries(r.playback.byApp).map(([a, n]) => `- ${a}: ${n} w 90 dni`));
	if (r.events.length) L.push('', '## Co się działo', '', ...r.events.map((/** @type {any} */ e) => `- ${e.at} [${e.level}] ${e.what}`));
	if (r.serverLog) L.push('', '## Koniec dziennika serwera', '', '```text', ...r.serverLog.map((/** @type {string} */ l) => l.replaceAll('```', "'''")), '```');
	return L.join('\n') + '\n';
}
