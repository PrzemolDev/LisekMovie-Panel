// Lists interface texts that have no English in src/lib/i18n/en.js.
//   npm run i18n            missing texts, one per line
//   npm run i18n -- --json  the same as a JSON object ready to paste into en.js and fill in
//   npm run i18n -- --check   fails when a text is neither translated nor listed in tools/i18n-same.json (CI)
//   npm run i18n -- --accept  writes tools/i18n-same.json: every text missing now is the same in English, or not for people
//   npm run i18n -- --unused  dictionary entries no longer found in the code
// Texts are: text in Svelte markup and text attributes (what tr() wraps), and string and template
// literals in the code that look like words for people (template gaps become {0}, {1}, ...).
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseSvelte } from 'svelte/compiler';
import { parse as parseJs } from 'acorn';
import { EN } from '../src/lib/i18n/en.js';

const LETTER = /\p{L}/u;
const PL = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;
const ATTRS = new Set(['title', 'aria-label', 'placeholder', 'alt', 'label', 'aria-description']);
// Calls whose string arguments are never shown to people.
const QUIET = /^(require|import|fetch|querySelector|querySelectorAll|getElementById|addEventListener|removeEventListener|get|set|has|delete|getAll|startsWith|endsWith|includes|indexOf|split|replace|replaceAll|match|test|join|padStart|padEnd|toLocaleString|toLocaleDateString|toLocaleTimeString|Intl|DateTimeFormat|NumberFormat|RegExp|setAttribute|getAttribute|removeAttribute|createElement|invalidate|goto|redirect|json|text|spawn|execFile|exec|readFileSync|writeFileSync|existsSync|mkdirSync|join|resolve|prepare|run|all|on|once|emit|setHeader|append|cookies|env|log|warn|debug|sshArgs|agent|root|root2|ghApi|gh|api|raw|audit|setting|getSetting|setSetting|kv|row|statement|sql|header|Error)$/;

/** @param {string} dir @returns {string[]} */
function files(dir) {
	return readdirSync(dir).flatMap((n) => {
		const p = join(dir, n);
		return statSync(p).isDirectory() ? (n === 'i18n' ? [] : files(p)) : /\.(svelte|js)$/.test(n) && !n.endsWith('.d.ts') ? [p] : [];
	});
}

/** Text that a person reads, not a code word. @param {string} s */
function wordy(s) {
	const t = s.trim();
	if (!LETTER.test(t)) return false;
	if (PL.test(t)) return true;
	if (/^[\w$.:/#@?&=%-]+$/.test(t) && !/^\p{Lu}\p{Ll}+$/u.test(t)) return false; // identifiers, paths, URLs, keys
	if (/[{};<>]|=>|\(\)|^\.|\$\{/.test(t)) return false; // code, CSS, HTML
	return /\s/.test(t) || /^\p{Lu}/u.test(t);
}

/** @type {Map<string, string>} text -> first place */
const found = new Map();
const add = (/** @type {string} */ s, /** @type {string} */ where) => {
	const t = s.replace(/\s+/g, ' ').trim();
	if (t && !found.has(t)) found.set(t, where);
};

/** Walk an ESTree tree, collecting literals. */
function walkJs(/** @type {any} */ node, /** @type {any} */ parent, /** @type {string} */ where) {
	if (!node || typeof node !== 'object') return;
	if (Array.isArray(node)) { for (const n of node) walkJs(n, parent, where); return; }
	if (typeof node.type !== 'string') return;
	if (node.type === 'ImportDeclaration' || node.type === 'ExportAllDeclaration') return;
	if (node.type === 'Literal' && typeof node.value === 'string') {
		if (quiet(node, parent)) return;
		if (wordy(node.value)) add(node.value, where);
		return;
	}
	if (node.type === 'TemplateLiteral' && parent?.type !== 'TaggedTemplateExpression') {
		if (!quiet(node, parent)) {
			const s = node.quasis.map((/** @type {any} */ q, /** @type {number} */ i) => q.value.cooked + (i < node.expressions.length ? `{${i}}` : '')).join('');
			if (node.expressions.length > 9) {} else if (wordy(s.replace(/\{\d\}/g, ''))) add(s, where);
		}
	}
	for (const k of Object.keys(node)) {
		if (k === 'parent' || k === 'loc' || k === 'start' || k === 'end') continue;
		const v = node[k];
		if (v && typeof v === 'object') walkJs(v, node, where);
	}
}
/** @param {any} node @param {any} p */
function quiet(node, p) {
	if (!p) return false;
	if (p.type === 'Property' && p.key === node && !p.computed) return true;
	if (p.type === 'MemberExpression' && p.property === node) return true;
	if (p.type === 'BinaryExpression' && /^[!=]==?$|^in$/.test(p.operator)) return true;
	if (p.type === 'SwitchCase' && p.test === node) return true;
	if (p.type === 'CallExpression' && p.arguments.includes(node)) {
		const c = p.callee;
		const name = c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' && !c.computed ? c.property.name : '';
		if (QUIET.test(name)) return true;
	}
	return false;
}

for (const f of files('src')) {
	const src = readFileSync(f, 'utf8');
	if (f.endsWith('.svelte')) {
		const ast = parseSvelte(src, { modern: true });
		(function walk(/** @type {any} */ n) {
			if (!n || typeof n !== 'object') return;
			if (Array.isArray(n)) return n.forEach(walk);
			if (n.type === 'Text' && LETTER.test(n.data)) add(n.data, f);
			if ((n.type === 'RegularElement' || n.type === 'SvelteElement') && !['script', 'style'].includes(n.name)) {
				for (const a of n.attributes) {
					if (a.type !== 'Attribute' || a.value === true) continue;
					const vals = Array.isArray(a.value) ? a.value : [a.value];
					if (ATTRS.has(a.name) && vals.length === 1 && vals[0].type === 'Text' && LETTER.test(vals[0].data)) add(vals[0].data, f);
					for (const v of vals) if (v.type === 'ExpressionTag') walkJs(v.expression, v, f);
				}
			}
			if (n.type === 'Component' || n.type === 'SvelteComponent') {
				for (const a of n.attributes) {
					if (a.type !== 'Attribute' || a.value === true) continue;
					const vals = Array.isArray(a.value) ? a.value : [a.value];
					if (vals.length === 1 && vals[0].type === 'Text' && wordy(vals[0].data) && !['name', 'class', 'href', 'id', 'level', 'icon', 'kind', 'tone', 'size', 'variant', 'type', 'to', 'for'].includes(a.name)) add(vals[0].data, f);
					for (const v of vals) if (v.type === 'ExpressionTag') walkJs(v.expression, v, f);
				}
			}
			if (n.type === 'ExpressionTag' || n.type === 'HtmlTag' || n.type === 'IfBlock' || n.type === 'EachBlock' || n.type === 'ConstTag' || n.type === 'AwaitBlock' || n.type === 'KeyBlock' || n.type === 'RenderTag' || n.type === 'SnippetBlock') {
				for (const k of ['expression', 'test', 'declaration', 'value']) if (n[k]) walkJs(n[k], n, f);
			}
			for (const k of ['fragment', 'nodes', 'body', 'consequent', 'alternate', 'pending', 'then', 'catch', 'fallback']) if (n[k]) walk(n[k]);
		})(ast.fragment);
		for (const s of [ast.instance, ast.module]) if (s) walkJs(s.content, null, f);
	} else {
		walkJs(parseJs(src, { ecmaVersion: 'latest', sourceType: 'module' }), null, f);
	}
}

const has = (/** @type {string} */ k) => k in EN;
const args = process.argv.slice(2);
if (args.includes('--unused')) {
	for (const k of Object.keys(EN)) if (!found.has(k)) console.log(k);
} else {
	const missing = [...found].filter(([k]) => !has(k));
	const SAME = new URL('./i18n-same.json', import.meta.url);
	if (args.includes('--accept')) writeFileSync(SAME, JSON.stringify(missing.map(([k]) => k).sort(), null, '\t') + '\n');
	else if (args.includes('--check')) {
		const same = new Set(JSON.parse(readFileSync(SAME, 'utf8')));
		const bad = missing.filter(([k]) => !same.has(k));
		for (const [k, w] of bad) console.log(`${w}\t${k}`);
		console.log(bad.length ? `${bad.length} new texts have no English: add them to src/lib/i18n/en.js (or, when they are the same in English, run npm run i18n -- --accept).` : 'Every text has English.');
		process.exitCode = bad.length ? 1 : 0;
	} else if (args.includes('--json')) console.log(JSON.stringify(Object.fromEntries(missing.map(([k, w]) => [k, w])), null, '\t'));
	else {
		for (const [k, w] of missing) console.log(`${w}\t${k}`);
		console.error(`${missing.length} of ${found.size} texts have no English.`);
	}
}
