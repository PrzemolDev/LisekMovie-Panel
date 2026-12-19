// Plain-language names for listening ports and the "to improve" list of the security page.

const KNOWN = /** @type {Record<string, string>} */ ({
	22: 'SSH: zdalne logowanie, przez nie łączy się panel',
	53: 'DNS: tłumaczenie nazw stron na adresy',
	80: 'strona WWW (HTTP)',
	443: 'strona WWW (HTTPS)',
	631: 'drukarki (CUPS)',
	5432: 'baza danych PostgreSQL',
	5353: 'wykrywanie urządzeń w sieci (mDNS)',
	8080: 'serwer LisekMovie (API)',
	3000: 'aplikacja WWW LisekMovie',
	51820: 'WireGuard (VPN)',
	2375: 'Docker bez szyfrowania (niebezpieczne)',
	2376: 'Docker',
	6379: 'Redis'
});
const PROG = /** @type {Record<string, string>} */ ({
	sshd: 'SSH: zdalne logowanie, przez nie łączy się panel',
	'systemd-resolve': 'DNS systemu (tylko ta maszyna)',
	postgres: 'baza danych PostgreSQL',
	'lisek-server': 'serwer LisekMovie',
	node: 'aplikacja WWW LisekMovie (Node.js)',
	cupsd: 'drukarki (CUPS)',
	'avahi-daemon': 'wykrywanie urządzeń w sieci (mDNS)',
	dockerd: 'Docker',
	'docker-proxy': 'port kontenera Docker',
	chronyd: 'synchronizacja zegara',
	smbd: 'udostępnianie plików Windows (Samba)',
	nginx: 'serwer WWW nginx',
	caddy: 'serwer WWW Caddy'
});

/** "tcp\t0.0.0.0:8096\tlisek-server" -> what it is and who can reach it. @param {string} line @param {number} serverPort */
export function portInfo(line, serverPort = 8096) {
	const [proto, addr, prog] = String(line).split('\t');
	const i = addr.lastIndexOf(':');
	const host = addr.slice(0, i).replace(/^\[|\]$/g, ''), port = Number(addr.slice(i + 1));
	const local = /^(127\.|::1$|localhost)/.test(host) || host === '::1';
	const what = port === serverPort ? 'serwer LisekMovie (aplikacje łączą się tutaj)' : PROG[prog] ?? KNOWN[port] ?? (prog ? `program ${prog}` : 'nieznany program');
	return { proto, host, port, prog: prog ?? '', local, what, reach: local ? 'tylko ta maszyna' : 'sieć domowa (i dalej, jeśli router przekierowuje port)' };
}

/**
 * Things worth fixing, most important first.
 * @param {any} sec security-info @param {any} root net-root @param {any} status agent status
 * @returns {{level: 'bad'|'warn'|'info', title: string, text: string}[]}
 */
export function securityTodo(sec, root, status) {
	/** @type {{level: 'bad'|'warn'|'info', title: string, text: string}[]} */
	const out = [];
	const ssh = Object.fromEntries((sec?.sshd ?? []).map((/** @type {string} */ l) => l.split(' ')));
	if (ssh.permitrootlogin === 'yes') out.push({ level: 'bad', title: 'Konto root może logować się hasłem przez SSH', text: 'To najczęściej atakowane konto. Pokaż to koledze: w ustawieniach SSH trzeba ustawić PermitRootLogin no.' });
	if ((sec?.sshFails7d ?? 0) > 50) out.push({ level: 'warn', title: `Nieudane logowania przez SSH: ${sec.sshFails7d} w 7 dni`, text: 'Ktoś próbuje zgadnąć hasło. Wyłącz logowanie hasłem (panel łączy się kluczem, więc dalej działa).' });
	if (ssh.passwordauthentication === 'yes') out.push({ level: 'info', title: 'SSH przyjmuje hasła', text: 'Bezpieczniej jest wpuszczać tylko klucze. Uwaga: „npm run host-setup” potrzebuje hasła, więc wyłącz je dopiero po instalacji, a przed ponowną instalacją włącz na chwilę.' });
	const pub = (root?.ports ?? []).filter((/** @type {any} */ p) => !p.local);
	if (pub.some((/** @type {any} */ p) => p.port === 5432)) out.push({ level: 'warn', title: 'Baza danych jest dostępna z sieci', text: 'PostgreSQL słucha na wszystkich adresach. Wystarczy, żeby słuchał tylko na tej maszynie (listen_addresses = localhost).' });
	if (pub.some((/** @type {any} */ p) => p.port === 2375)) out.push({ level: 'bad', title: 'Docker jest dostępny z sieci bez hasła', text: 'Każdy w sieci może przejąć maszynę. Pokaż to koledze od razu.' });
	if (root?.firewall === 'ufw-off' || root?.firewall === 'none') out.push({ level: 'info', title: 'Zapora sieciowa jest wyłączona', text: 'W sieci domowej za routerem to częste i zwykle w porządku. Jeśli maszyna ma publiczny adres albo przekierowane porty, warto ją włączyć.' });
	if (sec && sec.autoUpdates === false) out.push({ level: 'info', title: 'Brak automatycznych łatek bezpieczeństwa', text: 'Pakiet unattended-upgrades nie jest zainstalowany. Instaluj łatki w Maszyna → System albo ustaw je w Harmonogramie.' });
	if ((status?.system?.securityUpdates ?? 0) > 0) out.push({ level: 'warn', title: `Zaległe łatki bezpieczeństwa: ${status.system.securityUpdates}`, text: 'Zainstaluj je w Maszyna → System.' });
	const order = { bad: 0, warn: 1, info: 2 };
	return out.sort((a, b) => order[a.level] - order[b.level]);
}
