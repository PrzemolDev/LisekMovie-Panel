// Other computers of the owner: connected over SSH with a key that can start one program there and nothing else
// (deploy/pc-agent/podlacz.ps1 sets that up). The code that script prints carries the computer's own key, so the
// panel knows from the first connection that it talks to the right one.
import { spawnSync } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { getSetting, setSetting } from './db.js';
import { isHome } from './pc-access.js';

export const PC_USER = 'lisek-panel';
export const SCRIPT_URL = 'https://raw.githubusercontent.com/PrzemolDev/LisekMovie-Panel/main/deploy/pc-agent/podlacz.ps1';

/** @typedef {{ id: string, name: string, host: string, port: number, mac: string, key: string }} Remote */

/** The code from the other computer. Everything in it is checked: it ends up in a command. @param {unknown} text */
export function readCode(text) {
	const m = /LISEK-([A-Za-z0-9_-]{40,2000})/.exec(String(text ?? '').replace(/\s+/g, ''));
	if (!m) return null;
	let j;
	try {
		j = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8'));
	} catch {
		return null;
	}
	const ips = (Array.isArray(j?.ips) ? j.ips : [j?.ips]).filter((/** @type {any} */ x) => typeof x === 'string' && isIPv4(x) && isHome(x));
	const port = Number(j?.port);
	if (j?.v !== 1 || !ips.length || !Number.isInteger(port) || port < 1 || port > 65535 || !/^ssh-ed25519 [A-Za-z0-9+/]{60,80}={0,2}$/.test(j.key ?? '')) return null;
	return { name: String(j.name ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 40) || 'Komputer', ips, port, mac: /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(j.mac ?? '') ? j.mac : '', key: j.key };
}

/** The panel's own key for these computers, made when first needed. @param {string} dataDir */
export function panelKey(dataDir) {
	const f = join(dataDir, 'pc_key');
	if (!existsSync(f)) {
		const r = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'lisekmovie-panel', '-f', f], { windowsHide: true, timeout: 15000 });
		if (r.status !== 0) throw new Error('Brak programu ssh-keygen. W Windows: Ustawienia → Aplikacje → Funkcje opcjonalne → Klient OpenSSH.');
	}
	return readFileSync(f + '.pub', 'utf8').trim().split(/\s+/).slice(0, 2).join(' ');
}
/** One line to paste in PowerShell on the other computer. @param {string} key */
export const connectCommand = (key) => `& ([scriptblock]::Create((irm ${SCRIPT_URL}))) -Key '${key}'`;
export const removeCommand = `& ([scriptblock]::Create((irm ${SCRIPT_URL}))) -Remove`;

/** @param {string} dataDir @param {import('node:sqlite').DatabaseSync} db */
export function createRemotes(db, dataDir) {
	const known = join(dataDir, 'pc_known_hosts');
	/** @returns {Remote[]} */
	const list = () => getSetting(db, 'pc_list', []);
	/** @param {Remote[]} l */
	function save(l) {
		setSetting(db, 'pc_list', l);
		writeFileSync(known, l.map((r) => `${r.id} ${r.key}\n`).join(''), { mode: 0o600 });
	}
	return {
		list,
		/** @param {Omit<Remote, 'id'>} r */
		add(r) {
			// The same computer connected again (e.g. after a new address) keeps its history.
			const old = list().find((x) => x.key === r.key);
			const one = { ...r, id: old?.id ?? 'pc' + Date.now().toString(36) };
			save([...list().filter((x) => x.id !== one.id), one]);
			return one;
		},
		/** @param {string} id @param {string} host */
		move(id, host) {
			save(list().map((x) => (x.id === id ? { ...x, host } : x)));
		},
		/** @param {string} id */
		remove(id) {
			save(list().filter((x) => x.id !== id));
		},
		/** How to start the agent there; its commands are added at the end. @param {string} id */
		agent(id) {
			const r = list().find((x) => x.id === id);
			if (!r) return null;
			if (!existsSync(known)) save(list());
			return {
				cmd: 'ssh',
				args: ['-i', join(dataDir, 'pc_key'), '-p', String(r.port), '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'IdentityAgent=none', '-o', 'ConnectTimeout=8', '-o', 'ServerAliveInterval=5', '-o', 'ServerAliveCountMax=2',
					'-o', 'StrictHostKeyChecking=yes', '-o', `HostKeyAlias=${r.id}`, '-o', `UserKnownHostsFile=${known}`, '-o', 'LogLevel=ERROR', '-T', `${PC_USER}@${r.host}`]
			};
		}
	};
}

/** The "wake up" message: the card's address sixteen times, to everybody in each home network this computer is in. @param {string} mac @returns {Promise<void>} */
export function wake(mac) {
	const one = Buffer.from(mac.replace(/:/g, ''), 'hex');
	if (one.length !== 6) return Promise.reject(new Error('Nie znam adresu karty sieciowej tego komputera.'));
	const packet = Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(one)]);
	const to = new Set(['255.255.255.255']);
	for (const l of Object.values(networkInterfaces())) for (const a of l ?? []) if (a.family === 'IPv4' && !a.internal) {
		const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
		to.add(ip.map((n, i) => (n & mask[i]) | (~mask[i] & 255)).join('.'));
	}
	return new Promise((ok, bad) => {
		const s = createSocket('udp4');
		s.once('error', (e) => { s.close(); bad(new Error('Sieć nie przyjęła sygnału budzenia: ' + e.message)); });
		s.bind(0, async () => {
			s.setBroadcast(true);
			const sent = await Promise.all([...to].map((ip) => new Promise((r) => s.send(packet, 9, ip, (e) => r(!e)))));
			s.close(() => (sent.some(Boolean) ? ok() : bad(new Error('Sieć nie przyjęła sygnału budzenia.'))));
		});
	});
}
