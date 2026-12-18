// Write actions on GitHub: re-run, cancel, start a workflow by hand. Off unless PANEL_ACTIONS=1.
// Every action is checked again on the server, needs a confirmation in the browser, and is
// written to the audit log (who, what, when, result).

/** What each action does, in plain words (shown in the confirmation and in the audit log). */
export const ACTIONS = {
	'rerun-failed': { label: 'Uruchom ponownie nieudane', confirm: 'GitHub uruchomi jeszcze raz tylko te zadania, które się nie udały albo zostały anulowane. Kod się nie zmienia.' },
	rerun: { label: 'Uruchom ponownie wszystko', confirm: 'GitHub uruchomi jeszcze raz wszystkie zadania tego przebiegu. Trwa to tyle, co zwykłe testy.' },
	cancel: { label: 'Anuluj', confirm: 'GitHub zatrzyma ten przebieg. Wynik będzie „anulowane”. Kod się nie zmienia, testy można uruchomić później.' }
};

/**
 * Which actions make sense for a run in this state.
 * @param {string} state from analyze.state()
 * @returns {(keyof typeof ACTIONS)[]}
 */
export function actionsFor(state) {
	if (state === 'run' || state === 'queued') return ['cancel'];
	if (state === 'bad' || state === 'cancelled') return ['rerun-failed', 'rerun'];
	if (state === 'ok') return ['rerun'];
	return [];
}

/**
 * Run one action on GitHub.
 * @param {ReturnType<typeof import('./github.js').createGitHub>} gh
 * @param {string} repo full name, already checked against the panel's list
 * @param {keyof typeof ACTIONS} action
 * @param {number|string} runId
 * @param {string|undefined} writeToken
 */
export async function runAction(gh, repo, action, runId, writeToken) {
	const path = { 'rerun-failed': 'rerun-failed-jobs', rerun: 'rerun', cancel: 'cancel' }[action];
	if (!path || !/^\d{1,20}$/.test(String(runId))) throw new Error('Nieznana akcja');
	await gh.post(`repos/${repo}/actions/runs/${runId}/${path}`, undefined, writeToken);
}

/**
 * Read the `workflow_dispatch` inputs of a workflow file, without a YAML library.
 * Handles the usual layout: on: / workflow_dispatch: / inputs: / <name>: / key: value.
 * Returns null when the workflow can't be started by hand.
 * @param {string} yaml
 * @returns {null | {name: string, description: string, type: string, required: boolean, default: string, options: string[]}[]}
 */
export function dispatchInputs(yaml) {
	const lines = String(yaml).replace(/\r/g, '').split('\n');
	const ind = (/** @type {string} */ l) => l.length - l.trimStart().length;
	const clean = (/** @type {string} */ v) => v.replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2');
	const i = lines.findIndex((l) => /^\s*workflow_dispatch\s*:/.test(l) || /^\s*on\s*:.*\bworkflow_dispatch\b/.test(l) || /^\s*-\s*workflow_dispatch\s*$/.test(l));
	if (i < 0) return null;
	/** @type {any[]} */
	const out = [];
	const base = ind(lines[i]);
	let j = i + 1;
	// find "inputs:" inside the workflow_dispatch block
	for (; j < lines.length; j++) {
		const l = lines[j];
		if (!l.trim() || l.trim().startsWith('#')) continue;
		if (ind(l) <= base) return out;
		if (/^\s*inputs\s*:/.test(l)) break;
	}
	if (j >= lines.length) return out;
	const inBase = ind(lines[j]);
	/** @type {any} */
	let cur = null;
	let nameInd = -1;
	let inOptions = false;
	for (j++; j < lines.length; j++) {
		const l = lines[j];
		if (!l.trim() || l.trim().startsWith('#')) continue;
		const d = ind(l);
		if (d <= inBase) break;
		if (nameInd < 0) nameInd = d;
		if (d === nameInd) {
			const m = l.trim().match(/^([A-Za-z0-9_-]+)\s*:/);
			if (!m) continue;
			cur = { name: m[1], description: '', type: 'string', required: false, default: '', options: [] };
			out.push(cur);
			inOptions = false;
			continue;
		}
		if (!cur) continue;
		const t = l.trim();
		if (inOptions && t.startsWith('- ')) {
			cur.options.push(clean(t.slice(2)));
			continue;
		}
		const kv = t.match(/^([A-Za-z_]+)\s*:\s*(.*)$/);
		if (!kv) continue;
		inOptions = false;
		const [, k, v] = kv;
		if (k === 'description') cur.description = clean(v);
		else if (k === 'type') cur.type = clean(v);
		else if (k === 'required') cur.required = clean(v) === 'true';
		else if (k === 'default') cur.default = clean(v);
		else if (k === 'options') {
			const inline = v.trim().match(/^\[(.*)\]$/);
			if (inline) cur.options = inline[1].split(',').map(clean).filter(Boolean);
			else inOptions = true;
		}
	}
	return out;
}
