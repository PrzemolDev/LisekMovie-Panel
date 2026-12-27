// How the panel's messages look on Discord: a card with a coloured edge, sections, buttons with links
// and a list that opens on click (Discord's "Components V2").
// https://docs.discord.com/developers/components/reference
// A webhook may send these when the address ends with ?with_components=true. Buttons can only open links.
import { isIP } from 'node:net';
import { plural } from '../format.js';

/** Discord's SUPPRESS_NOTIFICATIONS: the message comes without a sound. */
const SILENT = 1 << 12;
const COMPONENTS_V2 = 1 << 15;
const COLOR = { bad: 0xff5f5f, ok: 0x3ecf8e, warn: 0xf0a83c, info: 0xbda24d };
/** Discord takes 4000 characters in one message; some are left for the mention and the headings. */
const ROOM = 3600;

const color = (/** @type {string} */ level) => COLOR[/** @type {keyof typeof COLOR} */ (level)] ?? COLOR.info;
const cut = (/** @type {string} */ s, /** @type {number} */ n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
/** Text from outside (a commit title, an error) shown as it is, not as formatting. Web addresses stay whole. @param {string} s */
export const esc = (s) => String(s ?? '').replace(/https?:\/\/\S+|[\\*_~`|#>[\]<]/g, (m) => (m.length > 1 ? m : '\\' + m));

const text = (/** @type {string} */ content) => ({ type: 10, content });
const line = () => ({ type: 14, divider: true, spacing: 1 });
/** Text with a small picture on the right. @param {string} content @param {string} image */
const withImage = (content, image) => (image ? { type: 9, components: [text(content)], accessory: { type: 11, media: { url: image } } } : text(content));
const isLink = (/** @type {string|undefined|null} */ u) => !!u && u.length <= 512 && /^https?:\/\//.test(u);
/** @param {{ label: string, url: string }[]} links */
const buttons = (links) => (links.length ? [{ type: 1, components: links.slice(0, 5).map((l) => ({ type: 2, style: 5, label: cut(l.label, 80), url: l.url })) }] : []);

/**
 * The panel's address for buttons, or '' when it is only for its own computer or not known.
 * @param {Record<string, string|undefined>} env
 */
export function panelAddress(env) {
	const local = (/** @type {string} */ h) => /^(localhost|127\..*|0\.0\.0\.0|::1?|)$/.test(h);
	try {
		const u = new URL(env.ORIGIN || '');
		if (!local(u.hostname.replace(/^\[|\]$/g, ''))) return u.origin;
	} catch {}
	const host = env.PANEL_HOST || env.HOST || '';
	if (local(host)) return '';
	return `http://${isIP(host) === 6 ? `[${host}]` : host}:${env.PORT || 3000}`;
}

/** Where an event leads: its own address, or a page of the panel. @param {any} e @param {string} panel */
function linksOf(e, panel) {
	const all = [];
	if (isLink(e.url)) all.push({ label: e.button || 'Zobacz', url: e.url });
	if (e.page && panel) all.push({ label: e.pageButton || 'Otwórz panel', url: panel + e.page });
	return all.filter((l) => isLink(l.url));
}

/** One event: what happened, what to do, a button. @param {any} e @param {string} panel @param {string} image */
function card(e, panel, image) {
	const body = [`## ${esc(cut(e.title, 200))}`];
	if (e.text) body.push(esc(cut(e.text, 1800)));
	if (e.next) body.push(`**Co zrobić:** ${esc(cut(e.next, 500))}`);
	if (e.small) body.push(`-# ${esc(cut(e.small, 200))}`);
	return [e.kind === 'release' ? withImage(body.join('\n'), image) : text(body.join('\n')), ...buttons(linksOf(e, panel))];
}

/** The first events that fit in one card, as text. @param {any[]} events @param {string} panel */
function fit(events, panel) {
	/** @type {string[]} */
	const out = [];
	let room = ROOM;
	for (const e of events.slice(0, 12)) {
		const link = linksOf(e, panel)[0];
		const t = [`**${esc(cut(e.title, 200))}**`, e.text ? esc(cut(e.text, 220)) : '', e.next ? `**Co zrobić:** ${esc(cut(e.next, 160))}` : '', link ? `[${link.label}](${link.url})` : ''].filter(Boolean).join('\n');
		if (t.length > room) break;
		room -= t.length;
		out.push(t);
	}
	return out;
}
/** How many of these events one card holds with nothing left out. @param {any[]} events @param {string} panel */
export const fitting = (events, panel) => Math.max(1, fit(events, panel).length);

/** Several events in one card, a few lines each. @param {any[]} events @param {string} panel */
function digest(events, panel) {
	const shown = fit(events, panel);
	/** @type {any[]} */
	const out = [text(`## ${events.length} ${plural(events.length, 'wiadomość', 'wiadomości', 'wiadomości')}`)];
	for (const t of shown) out.push(line(), text(t));
	if (shown.length < events.length) out.push(line(), text(`-# i jeszcze ${events.length - shown.length}, zobacz w panelu`));
	return out;
}

const BAR = 8;
/** @param {number} pct */
const bar = (pct) => {
	const n = Math.max(0, Math.min(BAR, Math.round((pct / 100) * BAR)));
	return `\`${'█'.repeat(n)}${'░'.repeat(BAR - n)} ${String(pct).padStart(3)}%\``;
};

/** The weekly report. @param {any} e @param {string} panel @param {string} image */
function report(e, panel, image) {
	const r = e.report;
	const todo = !r.todo.length ? '✅ Wszystko w porządku.' : r.todo.length === 1 ? `⚠️ **Jedna rzecz do sprawdzenia:** ${esc(r.todo[0])}` : `⚠️ **Do sprawdzenia:**\n${r.todo.map((/** @type {string} */ t) => `- ${esc(t)}`).join('\n')}`;
	/** @type {any[]} */
	const out = [withImage(cut(`## Raport tygodnia\n-# ${r.range}\n${todo}`, 1500), image)];
	if (r.server) out.push(line(), text(`### ${r.server.title}\n${r.server.days}\n-# ${r.server.small}`));
	if (r.disks.length) out.push(line(), text(cut(`### Miejsce na dyskach\n${r.disks.map((/** @type {any} */ d) => `${bar(d.pct)} **${esc(d.name)}** · wolne ${d.free}`).join('\n')}`, 700)));
	out.push(line(), text(`### Kopie\n${r.copies.map((/** @type {any} */ c) => `${c.good ? '✅' : '⚠️'} ${c.name} · ${c.when}`).join('\n')}`));
	if (r.releases.length) {
		const n = r.releases.length;
		let list = '';
		for (const x of r.releases) {
			const one = `**${esc(x.label)}** ${isLink(x.url) ? `[${esc(x.tag)}](${x.url})` : esc(x.tag)}${x.older ? ` i ${x.older} ${plural(x.older, 'wcześniejsza', 'wcześniejsze', 'wcześniejszych')}` : ''}\n`;
			if (list.length + one.length > 900) break;
			list += one;
		}
		out.push({ type: 24, items: [{ label: `Nowe wersje: ${n} ${plural(n, 'program', 'programy', 'programów')}`, description: cut(r.releases.map((/** @type {any} */ x) => x.label).join(', '), 100), components: [text(list.trim())] }] });
	}
	return [...out, ...buttons(linksOf(e, panel))];
}

/**
 * The message for Discord, and a plain one with the same words for when Discord refuses the first.
 * @param {any[]} events
 * @param {{ mention?: string[], silent?: boolean, panel?: string, image?: string }} o mention: who to call; empty = nobody
 */
export function discordMessage(events, { mention = [], silent = false, panel = '', image = '' }) {
	const one = events.length === 1 ? events[0] : null;
	const level = ['bad', 'warn', 'ok'].find((l) => events.some((e) => e.level === l)) ?? 'info';
	const call = mention.map((id) => `<@${id}>`).join(' ');
	const shared = {
		username: 'LisekMovie Panel',
		// The LisekMovie fox from the public Desktop repo; DISCORD_AVATAR_URL in .env picks another picture, an empty value keeps Discord's own.
		...(image ? { avatar_url: image } : {}),
		// Only the chosen people can be mentioned, whatever a commit title or a file name says.
		allowed_mentions: { parse: [], users: mention }
	};
	const inside = !one ? digest(events, panel) : one.report ? report(one, panel, image) : card(one, panel, image);
	return {
		body: { ...shared, flags: COMPONENTS_V2 | (silent ? SILENT : 0), components: [...(call ? [text(call)] : []), { type: 17, accent_color: color(level), components: inside }] },
		plain: {
			...shared,
			...(call ? { content: call } : {}),
			...(silent ? { flags: SILENT } : {}),
			embeds: events.slice(0, 10).map((e) => ({ title: cut(e.title, 256), description: cut([e.text, e.next].filter(Boolean).join('\n'), 500 + (one ? 1500 : 0)), ...(isLink(e.url) ? { url: e.url } : {}), color: color(e.level), footer: { text: e.label } }))
		}
	};
}
