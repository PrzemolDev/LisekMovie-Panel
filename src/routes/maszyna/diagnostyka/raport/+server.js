// "Pobierz raport diagnostyczny": machine state and recent logs in one text file, with passwords, tokens and
// keys removed, to send to whoever helps. Operators and administrators only; every download is in the audit log.
import { error } from '@sveltejs/kit';
import { app } from '#lib/server/app.js';
import { audit } from '#lib/server/db.js';
import { machineRead } from '#lib/server/machine.js';
import { redact, runChecks } from '#lib/server/diagnose.js';
import { canDo } from '#lib/roles.js';

const PARTS = /** @type {[string, string][]} */ ([
	['Serwer: log usługi (ostatnie linie)', 'logs'],
	['Ostatnia aktualizacja serwera: log', 'update-log'],
	['Ostatnie zadanie (kopia, aktualizacje, kontenery): log', 'job-log'],
	['Usługi z błędem', 'units'],
	['Ustawienia serwera (bez haseł i kluczy)', 'env-get'],
	['Sieć', 'net-info'],
	['Porty i zapora', 'net-root'],
	['SSH i logowania', 'security-info'],
	['Aktualizacje systemu', 'apt-list'],
	['Kontenery Docker', 'docker-list'],
	['Zasilanie', 'power-settings']
]);

/** @param {any} v */
const text = (v) => (typeof v?.text === 'string' ? v.text + (v.job ? `\n\n${JSON.stringify(v.job)}` : '') : JSON.stringify(v, null, 2));

export async function GET({ locals }) {
	if (!locals.user) error(401, 'Zaloguj się');
	if (!canDo(locals.user.role, 'operator')) error(403, 'Raport mogą pobrać operator i administrator.');
	const { host, db } = app();
	if (!host.config.configured) error(404, 'Maszyna nie jest podłączona.');
	const [checked, ...parts] = await Promise.all([runChecks(), ...PARTS.map(([, cmd]) => machineRead(cmd, { ttlMs: 20000, timeoutMs: 45000 }))]);
	const st = host.get().status ?? {};
	const name = String(host.config.name || st.hostname || 'maszyna').replace(/[^A-Za-z0-9._-]+/g, '-');
	const stamp = new Date().toISOString().replace(/[:]/g, '-').slice(0, 16);
	const out = [
		`Raport diagnostyczny LisekMovie Panel`,
		`Maszyna: ${name} · ${st.os ?? ''} · jądro ${st.kernel ?? ''} · agent ${st.agent ?? '?'}`,
		`Utworzony: ${new Date().toISOString()} przez ${locals.user.name}`,
		`Hasła, tokeny i klucze zostały usunięte (***).`,
		'',
		'== Sprawdź wszystko',
		...checked.list.map((c) => `[${c.level.toUpperCase()}] ${c.area}: ${c.title}${c.text ? ' · ' + c.text : ''}`),
		checked.error ? `Błąd: ${checked.error}` : '',
		'',
		'== Stan maszyny (JSON)',
		JSON.stringify(st, null, 2),
		...PARTS.flatMap(([title], i) => ['', `== ${title}`, parts[i]?.error ? `(nie udało się: ${parts[i].error})` : text(parts[i])])
	].join('\n');
	audit(db, locals.user.name, 'Pobierz raport diagnostyczny', host.config.name || host.config.target, 'ok');
	return new Response(redact(out), {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Content-Disposition': `attachment; filename="lisek-diagnostyka-${name}-${stamp}.txt"`,
			'Cache-Control': 'no-store'
		}
	});
}
