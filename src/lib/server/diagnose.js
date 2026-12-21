// "Sprawdź wszystko": one list of checks in plain words, and the diagnostic report with secrets removed.
import { isBoot } from './devices.js';
import tls from 'node:tls';
import { LIMITS } from './host.js';
import { app } from './app.js';
import { machineRead } from './machine.js';

/** @typedef {{ id: string, area: string, level: 'ok'|'warn'|'bad'|'info', title: string, text?: string, next?: string, href?: string }} Check */

/**
 * Days until the HTTPS certificate of a URL expires, or null when the URL is not https.
 * @param {string|undefined} url
 * @returns {Promise<{host: string, days: number, issuer: string}|{host: string, error: string}|null>}
 */
export function certInfo(url) {
	let u;
	try {
		u = url ? new URL(url) : null;
	} catch {
		return Promise.resolve(null);
	}
	if (!u || u.protocol !== 'https:') return Promise.resolve(null);
	const host = u.hostname;
	return new Promise((resolve) => {
		const s = tls.connect({ host, port: Number(u.port || 443), servername: host, timeout: 8000 }, () => {
			const c = s.getPeerCertificate();
			s.end();
			const days = Math.floor((new Date(c.valid_to).getTime() - Date.now()) / 86400000);
			resolve(s.authorized ? { host, days, issuer: String(c.issuer?.O ?? c.issuer?.CN ?? '') } : { host, error: String(s.authorizationError ?? 'certyfikat nie jest zaufany') });
		});
		s.on('error', (e) => resolve({ host, error: e.message }));
		s.on('timeout', () => {
			s.destroy();
			resolve({ host, error: 'brak odpowiedzi' });
		});
	});
}

/**
 * Turn the machine's answers into checks, worst first.
 * @param {{ status: any, diag: any, units?: any, server?: any, cert?: any }} o
 * @returns {Check[]}
 */
export function checks({ status, diag, units, server, cert }) {
	/** @type {Check[]} */
	const out = [];
	const add = (/** @type {Check} */ c) => out.push(c);
	const s = status ?? {};
	const d = diag && !diag.error ? diag : null;

	// Server
	if (s.service) {
		if (!s.service.running) add({ id: 'service', area: 'Serwer', level: 'bad', title: 'Serwer LisekMovie nie działa', text: `Usługa ${s.service.name} jest wyłączona.`, next: 'Uruchom go w Maszyna → Przegląd albo zobacz przyczynę w Usługi.', href: '/maszyna' });
		else add({ id: 'service', area: 'Serwer', level: 'ok', title: 'Usługa serwera działa' });
	}
	if (d) {
		if (d.http >= 200 && d.http < 300) add({ id: 'http', area: 'Serwer', level: d.httpTime > 2 ? 'warn' : 'ok', title: d.httpTime > 2 ? 'Serwer odpowiada wolno' : 'Serwer odpowiada', text: d.httpTime != null ? `Odpowiedź po ${Math.round(d.httpTime * 1000)} ms (na samej maszynie).` : undefined });
		else add({ id: 'http', area: 'Serwer', level: 'bad', title: 'Serwer nie odpowiada', text: d.http ? `Na pytanie o stan odpowiedział kodem ${d.http}.` : `Na porcie ${s.system?.port ?? 8096} nikt nie odpowiada.`, next: 'Zobacz log serwera w Maszyna → Przegląd.', href: '/maszyna' });
		if (d.db === 0) add({ id: 'db', area: 'Baza danych', level: 'ok', title: 'Baza danych przyjmuje połączenia' });
		else if (d.db != null) add({ id: 'db', area: 'Baza danych', level: 'bad', title: 'Baza danych nie odpowiada', text: d.db === 2 ? 'PostgreSQL nie przyjmuje połączeń.' : 'PostgreSQL odrzuca połączenia (np. dopiero startuje).', next: 'Zobacz Maszyna → Usługi (postgresql).', href: '/maszyna/uslugi' });
	}

	// Disk and memory
	for (const k of s.disks ?? []) {
		const total = k.used + k.avail;
		const pct = total ? Math.round((k.used / total) * 100) : 0;
		if (isBoot(k.mount)) add(pct >= LIMITS.disk ? { id: 'disk' + k.mount, area: 'Dysk', level: 'warn', title: `Partycja startowa ${k.mount} prawie pełna (${pct}%)`, text: 'Mogą się nie udać aktualizacje jądra systemu.' } : { id: 'disk' + k.mount, area: 'Dysk', level: 'ok', title: `Partycja startowa ${k.mount}: zajęte ${pct}%` });
		else if (pct >= LIMITS.diskBad) add({ id: 'disk' + k.mount, area: 'Dysk', level: 'bad', title: `Dysk ${k.mount} prawie pełny (${pct}%)`, next: 'Zwolnij miejsce w Maszyna → Dysk i sprzątanie.', href: '/maszyna/dysk' });
		else if (pct >= LIMITS.disk) add({ id: 'disk' + k.mount, area: 'Dysk', level: 'warn', title: `Dysk ${k.mount} zajęty w ${pct}%`, next: 'Warto posprzątać w Maszyna → Dysk i sprzątanie.', href: '/maszyna/dysk' });
		else add({ id: 'disk' + k.mount, area: 'Dysk', level: 'ok', title: `Dysk ${k.mount}: zajęte ${pct}%` });
	}
	if (s.mem?.total) {
		const used = Math.round(((s.mem.total - s.mem.available) / s.mem.total) * 100);
		add({ id: 'mem', area: 'Pamięć', level: used >= LIMITS.mem ? 'warn' : 'ok', title: used >= LIMITS.mem ? `Pamięć prawie pełna (${used}%)` : `Pamięć: zajęte ${used}%` });
	}

	// Services
	const failed = units?.failed?.length ?? s.system?.failedUnits ?? 0;
	add(failed ? { id: 'units', area: 'Usługi', level: 'warn', title: `Usługi z błędem: ${failed}`, next: 'Zobacz Maszyna → Usługi.', href: '/maszyna/uslugi' } : { id: 'units', area: 'Usługi', level: 'ok', title: 'Wszystkie usługi systemowe działają' });

	// Network
	if (d) {
		if (!d.dns) add({ id: 'net', area: 'Sieć', level: 'bad', title: 'Maszyna nie widzi internetu (DNS)', next: 'Sprawdź router i kabel / Wi-Fi.', href: '/maszyna/siec' });
		else if (!d.internet) add({ id: 'net', area: 'Sieć', level: 'warn', title: 'Strony w internecie nie odpowiadają', text: 'Nazwy działają, ale test HTTPS się nie udał.', href: '/maszyna/siec' });
		else add({ id: 'net', area: 'Sieć', level: 'ok', title: 'Internet działa' });
		if (d.ntp === 'no') add({ id: 'ntp', area: 'Sieć', level: 'warn', title: 'Zegar maszyny nie jest synchronizowany', text: 'Zły czas psuje logowanie w aplikacjach i certyfikaty.' });
	}

	// GPU / transcoding
	if (d) {
		const hw = String(d.hwaccels ?? '').trim();
		if (!d.ffmpeg) add({ id: 'ffmpeg', area: 'Przygotowanie filmów', level: 'warn', title: 'Nie widać programu ffmpeg w systemie', text: 'Serwer może mieć własny (LISEK_FFMPEG). Jeśli filmy nie chcą się odtwarzać w innej jakości, pokaż to koledze.' });
		else if (d.dri) add({ id: 'gpu', area: 'Przygotowanie filmów', level: 'ok', title: 'Karta graficzna dostępna do przygotowania filmów', text: `Urządzenie ${d.dri.trim()}; ffmpeg umie: ${hw || 'tylko procesor'}.` });
		else add({ id: 'gpu', area: 'Przygotowanie filmów', level: 'info', title: 'Filmy przygotowuje sam procesor', text: 'Brak karty graficznej do sprzętowego kodowania (/dev/dri). Działa, ale wolniej i z większym zużyciem procesora.' });
	}
	if (s.temps?.length) {
		const max = Math.max(...s.temps.map((/** @type {any} */ t) => t.c ?? 0));
		if (max >= LIMITS.temp) add({ id: 'temp', area: 'Sprzęt', level: max >= LIMITS.tempBad ? 'bad' : 'warn', title: `Maszyna jest gorąca: ${Math.round(max)} °C`, text: 'Sprawdź, czy wentylator nie jest zakurzony i czy nic nie zasłania otworów.' });
	}
	if (s.power?.batteries?.length && s.power.ac === false) add({ id: 'ac', area: 'Sprzęt', level: 'warn', title: 'Maszyna działa na baterii', next: 'Podłącz zasilacz.' });

	// Certificate of the address the apps use
	if (cert && 'error' in cert) add({ id: 'cert', area: 'Certyfikat', level: 'bad', title: `Certyfikat HTTPS ${cert.host} nie działa`, text: cert.error });
	else if (cert) add({ id: 'cert', area: 'Certyfikat', level: cert.days < 7 ? 'bad' : cert.days < 21 ? 'warn' : 'ok', title: cert.days < 0 ? `Certyfikat HTTPS ${cert.host} wygasł` : `Certyfikat HTTPS ${cert.host} ważny jeszcze ${cert.days} dni`, text: cert.days < 21 ? 'Zwykle odnawia się sam (Let’s Encrypt). Jeśli nie, pokaż to koledze.' : undefined });
	if (server?.configured && !server.ok) add({ id: 'public', area: 'Serwer', level: 'warn', title: 'Adres serwera dla aplikacji nie odpowiada', text: server.error ?? undefined, href: '/serwer' });

	const order = { bad: 0, warn: 1, info: 2, ok: 3 };
	return out.sort((a, b) => order[a.level] - order[b.level]);
}


/** Ask the machine and word the answers (about 10 s at most). */
export async function runChecks() {
	const { host, lisek } = app();
	const [diag, units, cert] = await Promise.all([
		machineRead('diag', { ttlMs: 20000, timeoutMs: 45000 }),
		machineRead('units', { ttlMs: 20000 }),
		certInfo(process.env.LISEK_SERVER_URL?.trim())
	]);
	await host.check().catch(() => {});
	const h = host.get();
	return {
		at: new Date().toISOString(),
		error: h.ok ? (diag.error ?? null) : (h.error ?? 'Brak połączenia z maszyną.'),
		list: checks({ status: h.status, diag, units: units.error ? null : units, server: lisek?.get?.() ?? null, cert })
	};
}

/** Lines that look like secrets lose their values. Applied to the whole report text. @param {string} text */
export function redact(text) {
	return String(text)
		.replace(/\b([a-z][a-z0-9+.-]*:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1$2:***@')
		.replace(/\b(authorization|cookie|set-cookie)(\s*[:=]\s*)[^\n]+/gi, '$1$2***')
		.replace(/\b(bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 ***')
		.replace(/\b([A-Z0-9_]*(?:PASS(?:WORD)?|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|SALT|CREDENTIALS?)[A-Z0-9_]*)(\s*[=:]\s*)("[^"\n]*"|'[^'\n]*'|[^\s,;}]+)/gi, '$1$2***')
		.replace(/("(?:[a-z_]*?(?:password|secret|token|api_?key)[a-z_]*)"\s*:\s*)"[^"]*"/gi, '$1"***"')
		.replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abpr]-[A-Za-z0-9-]{10,})\b/g, '***')
		.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '-----PRIVATE KEY REMOVED-----');
}
