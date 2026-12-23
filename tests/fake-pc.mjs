// Stands in for a Windows laptop: answers like deploy/pc-agent/lisek-pc.ps1 (PANEL_PC_AGENT=tests/fake-pc.mjs).
import { appendFileSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const GB = 1024 ** 3;
const [verb = 'status', a1 = ''] = process.argv.slice(2);
const say = (/** @type {any} */ o) => console.log(JSON.stringify(o));
const decode = (/** @type {string} */ a) => Buffer.from(a.slice(1), 'base64url').toString('utf8');
if (process.env.FAKE_PC_LOG) appendFileSync(process.env.FAKE_PC_LOG, [verb, a1 && decode(a1)].join(' ').trim() + '\n');
const wave = (/** @type {number} */ mid, /** @type {number} */ by) => Math.round((mid + Math.sin(Date.now() / 9000) * by) * 10) / 10;
const prog = (/** @type {string} */ name, /** @type {string} */ label, /** @type {number} */ n, /** @type {number} */ cpu, /** @type {number} */ mb, safe = true) => ({ name, label, n, cpu, rss: mb * 1048576, safe });
const all = [prog('chrome', 'Google Chrome', 23, 6.4, 2900), prog('Code', 'Visual Studio Code', 11, 3.1, 1450), prog('node', 'Node.js JavaScript Runtime', 2, 1.2, 210, false), prog('Discord', 'Discord', 6, 0.9, 640), prog('explorer', 'Eksplorator Windows', 1, 0.6, 320, false), prog('Spotify', 'Spotify', 5, 0.4, 410), prog('steam', 'Steam', 3, 0.2, 380)];
const top = { cpu: [...all].sort((a, b) => b.cpu - a.cpu), mem: [...all].sort((a, b) => b.rss - a.rss) };
const gpus = [{ id: 'nv', name: 'NVIDIA GeForce RTX 4060 Laptop GPU', driver: '32.0.15', busy: 12, temp: 48, mhz: 1605, watts: 14.2, vramUsed: 1.4 * GB, vramTotal: 8 * GB }];
const mem = { total: 32 * GB, available: 18.5 * GB, swapTotal: 4 * GB, swapFree: 3.6 * GB };
const live = () => ({ t: Date.now(), cpu: wave(18, 9), cores: [22, 8, 31, 12, 5, 9, 14, 3], mem, rx: 2_400_000, tx: 180_000, read: 900_000, write: 300_000, gpu: 12, gpus, drives: [{ name: '#0', readBps: 900_000, writeBps: 300_000 }], temp: null, fan: null, top });

if (verb === 'live') {
	say(live());
	setInterval(() => say(live()), 1000);
} else if (verb === 'recycle') {
	// The bin is a folder next to the test's log; nothing is deleted.
	const paths = Buffer.from(readFileSync(0, 'utf8'), 'base64').toString('utf8').split('\n');
	const bin = join(dirname(process.env.FAKE_PC_LOG ?? ''), 'kosz');
	if (!process.env.FAKE_PC_LOG || paths.some((p) => /pendrive/.test(p))) say({ ok: false, message: 'no bin' });
	else {
		mkdirSync(bin, { recursive: true });
		for (const p of paths) renameSync(p, join(bin, basename(p)));
		say({ ok: true, count: paths.length });
	}
} else if (verb === 'kill') {
	const p = all.find((x) => x.name === decode(a1));
	say(!p ? { ok: false, message: 'no such program' } : p.safe ? { ok: true, closed: p.n, left: 0 } : { ok: false, message: 'protected program' });
} else if (verb === 'status') {
	const t = Math.round(Date.now() / 1000);
	say({
		agent: 1, pc: true, time: t, hostname: 'LAPTOP', machineKey: 'fakepc', os: 'Microsoft Windows 11 Pro', kernel: '10.0.26100', uptime: 200_000,
		machine: { vendor: 'LENOVO', product: '82WQ', version: 'Legion 5' }, cpuModel: 'AMD Ryzen 7 7840HS', cores: 8, cpuMhz: 3800, cpuMaxMhz: 5100, cpu: 18, coreUse: [22, 8, 31, 12, 5, 9, 14, 3], mem,
		disks: [{ mount: 'C:', source: 'Windows', path: 'C:\\', size: 476 * GB, used: 466 * GB, avail: 10 * GB }, { mount: 'D:', source: 'Dane', path: 'D:\\', size: 931 * GB, used: 402 * GB, avail: 529 * GB }],
		drives: [{ name: '#0', id: 'pc0', model: 'Samsung SSD 980', ssd: true, size: 1024 * GB, readBps: 900_000, writeBps: 300_000, temp: null, smart: true }],
		temps: [], fans: [], power: { ac: true, batteries: [{ percent: 80, status: 'Not charging' }] }, batteryHealth: { percent: 91, cycles: null }, gpus,
		ifaces: [{ name: 'Wi-Fi', about: 'Intel(R) Wi-Fi 6E', state: 'up', ip: '192.168.1.34', mbit: 866, wifi: true, virtual: false, main: true, mac: '', rxBps: 2_400_000, txBps: 180_000 }, { name: 'Dom', about: 'WireGuard Tunnel', state: 'up', ip: '10.8.0.2', mbit: null, wifi: false, virtual: true, main: false, mac: '', rxBps: 12_000, txBps: 3_000 }],
		net: { rx: 5e9, tx: 1e9 }, speed: { rx: 2_400_000, tx: 180_000 }, top, system: { procs: 268, rebootRequired: true, bootTime: t - 200_000 }
	});
} else if (verb === 'power') {
	say(['restart', 'off', 'sleep', 'cancel'].includes(decode(a1)) ? { ok: true } : { ok: false, message: 'unknown command' });
} else if (verb === 'shot') {
	// A 2x1 picture; the page shows whatever the computer sends.
	say({ ok: true, width: 2, height: 1, jpeg: '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=' });
} else if (verb === 'clean-scan') {
	say({ ok: true, temp: { count: 1840, bytes: 3.2 * GB }, bin: { count: 12, bytes: 0.7 * GB } });
} else if (verb === 'clean') {
	say({ ok: true, count: 12, bytes: 0.7 * GB });
} else if (verb === 'updates') {
	say({ ok: true, windows: [{ title: '2026-12 Aktualizacja zbiorcza dla systemu Windows 11 (KB5070001)', important: true, bytes: 900e6 }], apps: [{ name: 'Mozilla Firefox', id: 'Mozilla.Firefox', have: '146.0', next: '147.0.1' }, { name: 'VLC media player', id: 'VideoLAN.VLC', have: '3.0.21', next: '3.0.23' }] });
} else if (verb === 'errors') {
	say({ ok: true, items: [{ source: 'Microsoft-Windows-Kernel-Power', id: 41, count: 1, last: Date.now() - 26 * 3600e3, critical: true, text: 'System został uruchomiony ponownie bez uprzedniego czystego zamknięcia.' }, { source: 'Application Error', id: 1000, count: 4, last: Date.now() - 3 * 3600e3, critical: false, text: 'Nazwa aplikacji powodującej błąd: gra.exe' }] });
} else {
	say({ ok: false, message: 'unknown command' });
	process.exitCode = 1;
}
