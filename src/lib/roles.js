// Who may do what: three roles, checked on the server for every change (hooks.server.js) and used by
// the pages to grey out buttons a role can't use. Shared by server and browser.

/** @typedef {'viewer'|'operator'|'admin'} Role */

export const ROLES = /** @type {const} */ ({
	viewer: { rank: 0, label: 'Podgląd', text: 'Widzi wszystko, niczego nie zmienia.' },
	operator: { rank: 1, label: 'Operator', text: 'Może robić bezpieczne rzeczy: uruchomić serwer ponownie, zaktualizować go, zrobić kopię bazy, zainstalować łatki bezpieczeństwa, powtórzyć testy.' },
	admin: { rank: 2, label: 'Administrator', text: 'Może wszystko, w tym przywracać bazę, zmieniać ustawienia, wyłączać maszynę i zarządzać osobami. Najważniejsze akcje wymagają kodu 2FA.' }
});

/** @param {string|null|undefined} r @returns {Role} */
export const roleOf = (r) => (r === 'viewer' || r === 'operator' ? r : r === 'admin' ? 'admin' : 'viewer');

/** Changes anyone signed in may make: their own account, view settings, reading things again. */
const ANYONE = new Set([
	'/logout?/default', '/ustawienia?/password', '/ustawienia?/passkeyRemove', '/ustawienia?/forgetDevice', '/api/passkey', '/ustawienia?/recovery', '/ustawienia?/ghLink', '/ustawienia?/ghUnlink',
	'/api/mode', '/api/refresh', '/api/alerts', '/zgodnosc?/check', '/maszyna?/check', '/maszyna/dysk?/scan', '/maszyna/uslugi?/logs', '/maszyna/uslugi?/dockerLogs', '/maszyna/diagnostyka?/check', '/maszyna/system?/mbVerify', '/maszyna/serwer?/preview', '/komputer?/check', '/komputer/[pc]?/check'
]);

/** Safe actions for operators (nothing here deletes data or stops anything for long). */
const OPERATOR = new Set([
	'/maszyna/diagnostyka?/plan', '/maszyna/serwer?/check', '/maszyna/serwer?/backup', '/maszyna/system?/refresh', '/maszyna/siec?/test', '/maszyna/uslugi?/dockerRestart', '/maszyna/system?/mbBackup',
	'/maszyna/pliki/wyslij?/default', '/maszyna/pliki?/mkdir', '/maszyna/pliki?/rename', '/maszyna/pliki?/move', '/maszyna/pliki?/untrash', '/maszyna/pliki?/permCheck', '/maszyna/pliki?/scan', '/ustawienia?/checkUpdate', '/ustawienia?/notifyTest',
	'/app/[owner]/[repo]?/dispatch', '/run/[owner]/[repo]/[id]?/act'
]);

/**
 * The lowest role that may run a form action or an API write.
 * @param {string|null|undefined} routeId e.g. "/maszyna/serwer"
 * @param {string} action form action name ("default" for the default action), "" for an API route
 * @param {(name: string) => string[]} field the values the form sends under a name
 * @returns {Role}
 */
export function requiredRole(routeId, action, field = () => []) {
	const key = action ? `${routeId}?/${action}` : String(routeId);
	if (ANYONE.has(key)) return 'viewer';
	if (OPERATOR.has(key)) return 'operator';
	const one = (/** @type {string} */ n) => field(n)[0] ?? '';
	if (key === '/maszyna?/act' && ['restart', 'server-start', 'update', 'update-lowmem'].includes(one('action'))) return 'operator';
	if (key === '/maszyna/diagnostyka?/repair' && ['server-start', 'server-restart', 'db-restart', 'units', 'update', 'update-lowmem'].includes(one('fix'))) return 'operator';
	if (key === '/maszyna/uslugi?/act' && ['unit-restart', 'unit-reset'].includes(one('a'))) return 'operator';
	if (key === '/maszyna/system?/upgrade' && one('which') === 'security') return 'operator';
	// Only for the grey button: the server checks the real folder kind again.
	if (key === '/maszyna/pliki?/trash' && one('kind') === 'upload') return 'operator';
	if (key === '/maszyna/dysk?/clean' && field('id').length && field('id').every((id) => id.startsWith('cargo-dev:'))) return 'operator';
	return 'admin';
}

/** @param {string|null|undefined} have @param {Role} need */
export const canDo = (have, need) => ROLES[roleOf(have)].rank >= ROLES[need].rank;

/** Why a button is grey for this role, or null. @param {string|null|undefined} have @param {Role} need */
export const roleBlock = (have, need) => (canDo(have, need) ? null : `Twoja rola: ${ROLES[roleOf(have)].label}. Ta akcja wymaga roli ${ROLES[need].label}.`);
