// One way to run a machine action from a page: actions switch, 2FA when asked, the agent call,
// the audit log entry and a plain-language answer.
import { fail } from '@sveltejs/kit';
import { actionsOff, app } from './app.js';
import { audit } from './db.js';
import { explainAgent } from './host.js';
import { checkReauth } from './reauth.js';

/**
 * @param {{ user?: {id: number, name: string}|null }} locals
 * @param {{ cmd: string, label: string, ok: string, target?: string, totp?: FormDataEntryValue|null|false, timeoutMs?: number, extra?: Record<string, any>, wait?: string }} o
 *   totp: the typed code when the action needs a second check, false when it does not
 *   wait: run it only after 30 seconds, in which it can be called off; the text says what will happen
 */
export async function machineAct(locals, o) {
	const { host, db, actionsEnabled, delayed } = app();
	const extra = o.extra ?? {};
	if (!actionsEnabled) return fail(403, { ...extra, actError: actionsOff() });
	if (!host.config.configured) return fail(400, { ...extra, actError: 'Maszyna nie jest podłączona (LISEK_HOST_SSH w pliku .env).' });
	const who = locals.user?.name ?? '?';
	const target = o.target ?? (host.config.name || host.config.target);
	if (o.totp !== false && o.totp !== undefined) {
		const bad = checkReauth(db, locals.user, o.totp);
		if (bad) {
			audit(db, who, o.label, target, 'odrzucone: zły kod 2FA');
			return fail(403, { ...extra, actError: bad });
		}
	}
	if (o.wait) {
		const { wait, ...now } = o;
		const id = delayed.plan({ label: o.label, target, who }, async () => {
			const r = /** @type {any} */ (await machineAct(locals, { ...now, totp: false }));
			return 'status' in r ? { ok: false, text: r.data.actError } : { ok: true, text: r.actOk };
		});
		return id ? { ...extra, actOk: wait } : fail(409, { ...extra, actError: 'Inna ważna akcja już czeka na wykonanie. Anuluj ją albo poczekaj.' });
	}
	try {
		const r = await host.call(o.cmd, o.timeoutMs ?? 60000);
		if (r?.ok === false) {
			audit(db, who, o.label, target, 'odmowa: ' + r.message);
			return fail(409, { ...extra, actError: explainAgent(r.message) });
		}
		audit(db, who, o.label, target, 'ok');
		forgetReads();
		host.check().catch(() => {});
		return { ...extra, actOk: o.ok, result: r };
	} catch (e) {
		const m = /** @type {Error} */ (e).message;
		audit(db, who, o.label, target, 'błąd: ' + m);
		return fail(502, { ...extra, actError: m });
	}
}

/** Answers kept for a short while, so moving between tabs does not wait for SSH every time. */
const G = /** @type {any} */ (globalThis);
const cache = /** @type {Map<string, {at: number, stamp: string, p: Promise<any>}>} */ (G.__lmpMachineCache ??= new Map());

/** Changes whenever a job or an update finishes, so cached answers made before it are not reused. */
function stamp() {
	const s = app().host.get().status;
	return `${s?.job?.state}:${s?.job?.finished}:${s?.update?.state}:${s?.update?.finished}`;
}

/**
 * Read-only agent call for a page: the answer, or {error} in plain words.
 * @param {string} cmd
 * @param {{ timeoutMs?: number, ttlMs?: number }} [o] ttlMs: reuse an answer this young (0 = always ask)
 */
export function machineRead(cmd, { timeoutMs = 60000, ttlMs = 0 } = {}) {
	const now = Date.now(), st = stamp();
	const hit = cache.get(cmd);
	if (ttlMs && hit && now - hit.at < ttlMs && hit.stamp === st) return hit.p;
	const p = app()
		.host.call(cmd, timeoutMs)
		.then((r) => (r?.ok === false ? { error: explainAgent(r.message) } : (r ?? { error: 'Brak odpowiedzi' })))
		.catch((e) => ({ error: /** @type {Error} */ (e).message }));
	cache.set(cmd, { at: now, stamp: st, p });
	p.then((r) => r?.error && cache.delete(cmd));
	return p;
}

/** Forget cached answers (after an action changed something). */
export const forgetReads = () => cache.clear();

/** "lisekmovie-db-20261219-143012-1.0.0-beta+ab6ac22-panel.sql.gz" -> when, version, kind. @param {string} name */
export function backupInfo(name) {
	const m = /^lisekmovie-db-(\d{8})-(\d{6})-(.+?)(?:-(panel|before-restore))?\.sql\.gz$/.exec(name);
	if (!m) return { name, at: null, version: '', kind: 'other' };
	const [, d, t, version, kind] = m;
	const at = Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4)}`);
	return { name, at, version, kind: kind ?? 'update' };
}

/** The server settings the panel may change (none of them is a secret), with plain-language help. */
export const ENV_FIELDS = [
	{ key: 'LISEK_LOG_LEVEL', label: 'Szczegółowość logów', help: 'Ile serwer zapisuje w logach. „info” wystarcza na co dzień; „debug” pomaga szukać błędu, ale logi szybko rosną.', options: ['error', 'warn', 'info', 'debug'], def: 'info', re: /^[a-z][a-z0-9_:=,]{0,199}$/ },
	{ key: 'LISEK_TRICKPLAY', label: 'Miniatury na pasku przewijania', help: 'Podgląd klatek, gdy przesuwasz pasek w odtwarzaczu. Tworzenie miniatur obciąża maszynę po dodaniu nowych filmów.', bool: true, def: '1', re: /^[01]$/ },
	{ key: 'LISEK_TRUST_PROXY', label: 'Serwer stoi za innym serwerem z HTTPS', help: 'Włącz tylko, jeśli przed serwerem LisekMovie działa reverse proxy (np. Caddy, nginx). Inaczej zostaw wyłączone.', bool: true, def: '0', re: /^[01]$/, advanced: true },
	{ key: 'LISEK_BIND_ADDR', label: 'Adres i port, na którym serwer słucha', help: 'Np. 0.0.0.0:8080. Zła wartość sprawi, że aplikacje nie połączą się z serwerem. Zmieniaj tylko, gdy wiesz po co.', def: '0.0.0.0:8080', re: /^([0-9.]{7,15}|\[[0-9a-fA-F:]{2,39}\]):[0-9]{1,5}$/, advanced: true },
	{ key: 'LISEK_CORS_ORIGINS', label: 'Inne strony, które mogą łączyć się z serwerem', help: 'Adresy oddzielone przecinkami, np. https://moja-strona.pl. Zwykle puste.', def: '', re: /^$|^https?:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?(,https?:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?)*$/, advanced: true },
	{ key: 'LISEK_FFMPEG', label: 'Ścieżka do ffmpeg', help: 'Pusta = ffmpeg z systemu. Ścieżka ustawiona w panelu administratora serwera ma pierwszeństwo.', def: '', re: /^$|^\/[A-Za-z0-9._/-]{1,200}$/, advanced: true },
	{ key: 'LISEK_FFPROBE', label: 'Ścieżka do ffprobe', help: 'Pusta = ffprobe z systemu.', def: '', re: /^$|^\/[A-Za-z0-9._/-]{1,200}$/, advanced: true },
	{ key: 'TZ', label: 'Strefa czasowa', help: 'Np. Europe/Warsaw. Wpływa na godziny w logach i harmonogramach serwera.', def: 'Europe/Warsaw', re: /^[A-Za-z_]{1,20}(\/[A-Za-z0-9_+-]{1,30}){0,2}$/ }
];
