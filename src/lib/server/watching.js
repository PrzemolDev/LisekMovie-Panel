// "Is anyone watching now?", asked before anything that interrupts watching. The server lists what plays
// at /api/admin/dashboard/sessions, which today only a signed-in administrator may read. The panel asks with
// its API key; while the server refuses, it judges from open connections and how much the server is sending.
import { app } from './app.js';

/** Sending less than this is chatter of open apps, not a film (about 0.8 Mb/s). */
const PLAYING_BPS = 100 * 1024;
const VIDEO = ['movie', 'episode', 'concert', 'tv', 'iptv'];
const LISTEN = ['music', 'audiobook'];

/**
 * @param {{ sessions?: any[]|null, clients?: number|null, tx?: number|null }} m sessions: the server's list, null = not available
 * @returns {{ level: 'ok'|'warn'|'info', sure: boolean, title: string, text: string, people: { name: string, what: string, device: string, position: number|null, duration: number|null, paused: boolean }[] }}
 */
export function watchVerdict({ sessions = null, clients = null, tx = null }) {
	if (sessions) {
		const on = sessions.filter((s) => s.online && [...VIDEO, ...LISTEN].includes(s.kind));
		const people = on.map((s) => ({
			name: String(s.username ?? '?'),
			what: [s.title, s.subtitle].filter(Boolean).join(' · ') || (LISTEN.includes(s.kind) ? 'muzyka albo audiobook' : 'film'),
			device: String(s.device_name || s.client || ''),
			position: typeof s.position_seconds === 'number' ? s.position_seconds : null,
			duration: typeof s.duration_seconds === 'number' ? s.duration_seconds : null,
			paused: s.paused === true
		}));
		const active = people.filter((p) => !p.paused).length;
		if (!people.length) return { level: 'ok', sure: true, title: 'Nikt teraz nie ogląda', text: 'Możesz to zrobić, nikomu nie przerwiesz.', people };
		if (!active) return { level: 'info', sure: true, title: `Wstrzymane odtwarzanie: ${people.length}`, text: 'Nikt teraz nie ogląda, ale ktoś zatrzymał film i może do niego wrócić.', people };
		return { level: 'warn', sure: true, title: `Ogląda teraz: ${active}`, text: 'Lepiej poczekać, aż skończą, albo dać im znać.', people };
	}
	if (clients == null) return { level: 'info', sure: false, title: 'Nie wiadomo, czy ktoś ogląda', text: 'Maszyna nie podała liczby połączeń z serwerem.', people: [] };
	if (clients === 0) return { level: 'ok', sure: true, title: 'Nikt teraz nie ogląda', text: 'Żadna aplikacja nie jest połączona z serwerem.', people: [] };
	if (tx == null) return { level: 'info', sure: false, title: 'Nie wiadomo, czy ktoś ogląda', text: `Otwarte połączenia z serwerem: ${clients}. Mogą to być same włączone aplikacje.`, people: [] };
	if (tx >= PLAYING_BPS) return { level: 'warn', sure: false, title: 'Ktoś prawdopodobnie teraz ogląda', text: `Otwarte połączenia z serwerem: ${clients}, a maszyna wysyła dane w tempie jak przy oglądaniu.`, people: [] };
	return { level: 'info', sure: false, title: 'Raczej nikt teraz nie ogląda', text: `Aplikacje są połączone (${clients}), ale maszyna prawie nic nie wysyła. Ktoś może mieć film na pauzie.`, people: [] };
}

/** Ask now. @param {string|undefined} role names and titles are shown from operator up */
export async function whoWatches(role) {
	const { host, lisek } = app();
	const [sessions] = await Promise.all([lisek.sessions(), host.config.configured && Date.now() - Date.parse(host.get().checkedAt ?? '1970-01-01') > 20e3 ? host.check().catch(() => {}) : null]);
	const h = host.get();
	// Two looks within a second give no speed; the one before is good enough if it is fresh.
	const tx = host.history().findLast((x) => x.tx != null && x.t > Date.now() - 180e3)?.tx ?? null;
	const v = watchVerdict({ sessions, clients: h.ok ? (h.status?.system?.clients ?? null) : null, tx: h.ok ? tx : null });
	return { ...v, exact: !!sessions, people: role === 'viewer' || !role ? [] : v.people };
}
