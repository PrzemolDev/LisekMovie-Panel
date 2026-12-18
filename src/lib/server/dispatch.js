// Workflows that can be started by hand (workflow_dispatch), with their input fields.
import { dispatchInputs } from './actions.js';

/**
 * @param {ReturnType<typeof import('./github.js').createGitHub>} gh
 * @param {string} repo full name
 * @param {string} branch default branch
 */
export async function manualWorkflows(gh, repo, branch) {
	const list = (await gh.get(`repos/${repo}/actions/workflows?per_page=100`)).workflows || [];
	const out = [];
	for (const w of list) {
		if (w.state !== 'active' || !/^\.github\/workflows\/[^/]+\.ya?ml$/.test(w.path)) continue;
		let yaml = '';
		try {
			yaml = await gh.get(`repos/${repo}/contents/${w.path}?ref=${encodeURIComponent(branch)}`, { raw: true });
		} catch {
			continue;
		}
		const inputs = dispatchInputs(yaml);
		if (inputs) out.push({ id: w.id, name: w.name, path: w.path, inputs });
	}
	return out;
}

/**
 * Check what the browser sent against the workflow's own inputs. Unknown fields are dropped.
 * @param {{name: string, type: string, required: boolean, options: string[]}[]} inputs
 * @param {FormData} f
 * @returns {{ values: Record<string, string>, problem: string|null }}
 */
export function readInputs(inputs, f) {
	/** @type {Record<string, string>} */
	const values = {};
	for (const i of inputs) {
		let v = String(f.get('in_' + i.name) ?? '').trim();
		if (i.type === 'boolean') v = f.get('in_' + i.name) === 'true' ? 'true' : 'false';
		if (i.type === 'choice' && v && !i.options.includes(v)) return { values, problem: `Pole „${i.name}”: wybierz jedną z opcji.` };
		if (i.type === 'number' && v && !/^-?\d+(\.\d+)?$/.test(v)) return { values, problem: `Pole „${i.name}” musi być liczbą.` };
		if (i.required && !v) return { values, problem: `Pole „${i.name}” jest wymagane.` };
		if (v.length > 500) return { values, problem: `Pole „${i.name}” jest za długie.` };
		if (v !== '') values[i.name] = v;
	}
	return { values, problem: null };
}
