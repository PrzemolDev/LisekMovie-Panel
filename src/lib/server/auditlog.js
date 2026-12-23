// The audit log page: filters shared by the page and its CSV export.

/** Rough groups of actions, by words in the action name. */
export const KINDS = /** @type {const} */ ({
	login: { label: 'Logowanie i konto', like: ['logowanie%', 'konto%', 'wylogowanie%', '%klucz dostępu%', '%2FA%', '%hasł%', 'nowe kody odzyskiwania', 'zapomniane komputery'] },
	terminal: { label: 'Terminal', like: ['Terminal:%'] },
	files: { label: 'Pliki', like: ['%plik%', '%kosz%', '%folder%', '%uprawnienia%'] },
	machine: { label: 'Maszyna i serwer', like: ['%maszyn%', '%serwer%', '%usług%', '%kopi%', '%aktualiz%', '%harmonogram%', '%strażnik%', '%kontener%', '%restart%', '%przywró%'] },
	people: { label: 'Osoby i ustawienia', like: ['%zaprosz%', '%rol%', '%osob%', '%ustawie%', '%repo%', '%hasł%', '%konta', '%akcji%'] },
	github: { label: 'GitHub', like: ['%test%', '%uruchom%', '%anuluj%', '%wydaj%', '%workflow%', '%tag%'] }
});

/**
 * @param {URLSearchParams} q
 * @param {boolean} [admin] what was typed in the terminal is for administrators only, like the recordings of its sessions
 */
export function auditFilter(q, admin = false) {
	/** @type {string[]} */
	const where = [];
	/** @type {(string|number)[]} */
	const args = [];
	if (!admin) where.push("action NOT LIKE 'Terminal:%'");
	const text = (q.get('q') ?? '').trim().slice(0, 100);
	if (text) {
		where.push("(action LIKE ? ESCAPE '\\' OR target LIKE ? ESCAPE '\\' OR result LIKE ? ESCAPE '\\')");
		const l = '%' + text.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
		args.push(l, l, l);
	}
	const user = (q.get('kto') ?? '').trim();
	if (user) {
		where.push('user = ?');
		args.push(user);
	}
	const kind = /** @type {keyof typeof KINDS} */ (q.get('rodzaj') ?? '');
	if (kind in KINDS) {
		where.push('(' + KINDS[kind].like.map(() => 'action LIKE ?').join(' OR ') + ')');
		args.push(...KINDS[kind].like);
	}
	const res = q.get('wynik') ?? '';
	if (res === 'ok') where.push("(result LIKE 'ok%' OR result LIKE 'success%')");
	if (res === 'bad') where.push("NOT (result LIKE 'ok%' OR result LIKE 'success%')");
	const day = (/** @type {string} */ k, /** @type {number} */ add) => {
		const v = q.get(k) ?? '';
		if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
		const t = new Date(v + 'T00:00:00').getTime();
		return Number.isFinite(t) ? t + add : null;
	};
	const from = day('od', 0), to = day('do', 864e5);
	if (from != null) {
		where.push('at >= ?');
		args.push(from);
	}
	if (to != null) {
		where.push('at < ?');
		args.push(to);
	}
	return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', args };
}

/** @param {unknown} v */
export const csvCell = (v) => {
	const s = String(v ?? '');
	// Leading = + - @ would run as a formula in a spreadsheet.
	const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
	return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
