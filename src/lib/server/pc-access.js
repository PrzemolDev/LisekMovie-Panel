// The locks on the terminal, the files and the power of the owner's computers. Together these are full power
// over a computer, so there are three: they are off until an administrator turns them on, each sign-in opens
// them with a passkey or a 2FA code for a short time, and they stay closed on a panel the internet can reach.
import { readFileSync } from 'node:fs';
import { BlockList, isIP } from 'node:net';
import { join } from 'node:path';
import util from 'node:util';
import { getSetting, setSetting } from './db.js';

/** Without a click or a key for this long, the panel asks for the passkey or the code again. */
export const OPEN_MINUTES = 15;

const HOME = new BlockList();
for (const [net, bits] of /** @type {[string, number][]} */ ([['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16], ['100.64.0.0', 10]])) HOME.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of /** @type {[string, number][]} */ ([['::1', 128], ['fc00::', 7], ['fe80::', 10]])) HOME.addSubnet(net, bits, 'ipv6');

/** An address in the home network, the VPN or this computer itself. @param {string} ip */
export function isHome(ip) {
	const a = ip.replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '');
	const v = isIP(a);
	return v === 0 ? false : HOME.check(a, v === 4 ? 'ipv4' : 'ipv6');
}

/** A name that only means something at home or in the VPN. @param {string} name */
const homeName = (name) => /^[^.]*$|\.(local|lan|home|internal|localdomain|home\.arpa|localhost|fritz\.box|ts\.net)$/i.test(name);
/** @param {string} host an address from a URL or a Host header */
const isPublicHost = (host) => {
	const h = host.replace(/^\[([^\]]*)\](:\d+)?$/, '$1').replace(/^([^:]*):\d+$/, '$1');
	return !!h && (isIP(h) ? !isHome(h) : !homeName(h));
};

/**
 * Who can reach this panel: only this computer, the home network, or the internet.
 * @param {NodeJS.ProcessEnv} env @param {boolean} seenPublic someone opened the panel from a public address
 * @returns {{ level: 'here'|'home'|'public', why: string }}
 */
export function exposure(env = process.env, seenPublic = false) {
	if (env.PANEL_DOCKER === '1' || env.PANEL_DOMAIN?.trim()) return { level: 'public', why: 'Panel działa na serwerze z własną domeną.' };
	let host = '';
	try {
		host = env.ORIGIN ? new URL(env.ORIGIN).hostname.replace(/^\[|\]$/g, '') : '';
	} catch {}
	if (host && isPublicHost(host)) return { level: 'public', why: `Panel ma publiczny adres ${host}.` };
	if (seenPublic) return { level: 'public', why: 'Ktoś otworzył panel spoza sieci domowej i VPN. Port panelu jest pewnie przekierowany na routerze.' };
	const listen = env.HOST || env.PANEL_HOST || '';
	return /^(127\.|localhost$|::1$)/.test(listen) ? { level: 'here', why: 'Panel otworzysz tylko na tym komputerze.' } : { level: 'home', why: 'Panel widać w sieci domowej i przez VPN.' };
}

/** Names that belong to the panel: tokens and settings a program started from the panel must not see. */
function panelNames(root = process.cwd()) {
	const names = new Set();
	for (const f of ['.env', '.env.example']) {
		try {
			for (const k of Object.keys(util.parseEnv(readFileSync(join(root, f), 'utf8')))) names.add(k);
		} catch {}
	}
	return names;
}
/** The environment for a shell or another program, without the panel's secrets. @param {NodeJS.ProcessEnv} env */
export function cleanEnv(env = process.env) {
	const mine = panelNames();
	return Object.fromEntries(Object.entries(env).filter(([k]) => !mine.has(k) && !/^(PANEL|LISEK|GITHUB|SMTP|DISCORD)_|^(ORIGIN|HOST|PORT|DATA_DIR|BODY_SIZE_LIMIT|SHUTDOWN_TIMEOUT|SSH_ORIGINAL_COMMAND|NODE_OPTIONS|NODE_CHANNEL_FD)$/.test(k)));
}

/** @param {{ db: import('node:sqlite').DatabaseSync, off?: () => string|null, env?: NodeJS.ProcessEnv, now?: () => number, onPublic?: (why: string) => void }} o onPublic: said once, when the way in from the internet is first seen */
export function createPcAccess({ db, off = () => null, env = process.env, now = Date.now, onPublic = () => {} }) {
	/** Sign-in (hash of its cookie) -> until when it is open. @type {Map<string, number>} */
	const open = new Map();
	/** Stops what is still being copied when control is turned off. */
	let stop = new AbortController();
	const reach = () => exposure(env, getSetting(db, 'seen_public', 0) > now() - 7 * 864e5);
	const on = () => getSetting(db, 'pc_control', false) === true;

	/** Why the terminal, the files and the power do not work now, or null. */
	const blocked = () => off() ?? (reach().level === 'public' ? `${reach().why} Dlatego terminal, pliki i wyłączanie komputera są zablokowane.` : on() ? null : 'Terminal, pliki i wyłączanie komputera są wyłączone. Włączysz je w zakładce Bezpieczeństwo tego komputera.');
	return {
		reach,
		on,
		blocked,
		signal: () => stop.signal,
		/** @param {boolean} value */
		set(value) {
			setSetting(db, 'pc_control', value);
			if (!value) this.stop();
		},
		/** Everybody confirms again, and what is still being copied stops. */
		stop() {
			open.clear();
			stop.abort();
			stop = new AbortController();
		},
		/** Called for every request: one from outside, or through a public name (a tunnel), is remembered for a week. @param {string} ip @param {string|null} [host] */
		saw(ip, host) {
			const outside = isIP(ip.replace(/^::ffff:(?=\d+\.)/i, '')) !== 0 && !isHome(ip);
			if ((outside || isPublicHost(host ?? '')) && getSetting(db, 'seen_public', 0) < now() - 3600e3) {
				const known = reach().level === 'public';
				setSetting(db, 'seen_public', now());
				if (!known) onPublic(reach().why);
			}
		},
		/** The owner closed the hole (e.g. removed the port on the router). */
		forget: () => setSetting(db, 'seen_public', 0),
		/** @param {string|null|undefined} sid */
		unlock(sid) {
			if (sid) open.set(sid, now() + OPEN_MINUTES * 60000);
		},
		/** @param {string|null|undefined} sid */
		lock(sid) {
			if (sid) open.delete(sid);
		},
		/** Is it open for this sign-in? Using it keeps it open. @param {string|null|undefined} sid @param {boolean} [touch] */
		opened(sid, touch = true) {
			const until = sid ? open.get(sid) : 0;
			if (!sid || !until || until < now() || blocked()) {
				if (sid) open.delete(sid);
				return false;
			}
			if (touch) open.set(sid, now() + OPEN_MINUTES * 60000);
			return true;
		}
	};
}
