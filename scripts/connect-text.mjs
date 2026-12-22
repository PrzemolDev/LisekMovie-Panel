// The parts of connect.mjs that only work on text: what was typed, the .env file and the summary at the end.
import { setEnvValue } from './env-file.mjs';

/**
 * What someone may type or paste as the machine's address: "192.168.1.20", "lisek@192.168.1.20", "ssh lisek@host -p 2222",
 * "http://192.168.1.20:8096/" (the server's web address: only the host is taken from it), "host:2222".
 * @param {string} text @param {string} [defPort]
 * @returns {{ user: string, host: string, port: number } | null}
 */
export function parseTarget(text, defPort) {
	let t = text.trim().replace(/^ssh\s+/i, '');
	let port = Number(defPort) || 22;
	const p = /\s+-p\s*(\d+)|^-p\s*(\d+)\s+/.exec(t);
	if (p) {
		port = Number(p[1] ?? p[2]);
		t = t.replace(p[0], ' ').trim();
	}
	const web = /^https?:\/\//i.test(t);
	if (web) t = t.replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '');
	const m = /^(?:([A-Za-z0-9._-]+)@)?([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)(?::(\d+))?$/.exec(t);
	if (!m) return null;
	if (m[3] && !web) port = Number(m[3]);
	if (port < 1 || port > 65535) return null;
	return { user: m[1] ?? '', host: m[2], port };
}

/** .env with these values. @param {string} text @param {Record<string, string>} values */
export function envText(text, values) {
	for (const [k, v] of Object.entries(values)) text = setEnvValue(text, k, v, 'previous value');
	return text;
}

/**
 * What works and what is missing, in plain words.
 * @param {{ status: any, diag: any, server: { ok: boolean, url: string, error: string|null }, terminal: boolean, termOk: boolean, failed: string, statsError: string|null }} o
 */
export function report({ status, diag, server, terminal, termOk, failed, statsError }) {
	/** @type {{ ok: boolean, text: string }[]} */
	const lines = [];
	/** @type {string[]} */
	const missing = [], next = [];
	const line = (/** @type {boolean} */ ok, /** @type {string} */ text, /** @type {string} */ lack, /** @type {string} */ todo = '') => {
		lines.push({ ok, text });
		if (ok) return;
		missing.push(lack);
		if (todo) next.push(todo);
	};
	line(!!status, 'Połączenie panelu z maszyną', 'połączenie z maszyną');
	if (failed) next.push(failed);
	line(!!status?.rootHelper, 'Pomocnik: restart, aktualizacja, kopie, sprzątanie', 'pomocnik na maszynie');
	line(!!diag?.ffmpeg, 'Program do podglądu filmów (ffmpeg)', 'ffmpeg na maszynie', 'Podgląd filmów: poproś kolegę, żeby na maszynie wpisał:\n    sudo apt install ffmpeg');
	if (terminal) line(termOk, 'Terminal w panelu', 'terminal');
	const running = !!status?.service?.running;
	line(running, 'Serwer LisekMovie działa na maszynie', 'serwer LisekMovie', 'Na maszynie nie działa jeszcze serwer LisekMovie. Instaluje go kolega.');
	if (running) line(server.ok, `Ten komputer widzi serwer pod adresem ${server.url}`, 'dostęp do serwera z tego komputera', `Serwer działa, ale ${server.url} stąd nie odpowiada (${server.error ?? 'brak odpowiedzi'}). Zapytaj kolegę o adres i port serwera oraz o zaporę.`);
	if (statsError) line(false, 'Statystyki oglądania', 'klucz statystyk', `Statystyki: ${statsError}. Poproś kolegę o nowy klucz.`);
	return { ok: !missing.length, lines, missing, next };
}
