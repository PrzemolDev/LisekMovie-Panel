// Small edits of the panel's .env that keep everything else in it (comments, order, Windows line ends).

/**
 * Set a value. The old line stays as a comment, so it can be brought back by hand.
 * @param {string} text the file @param {string} key @param {string} value
 * @param {string} [note] written before the old line; '' = do not keep the old line
 */
export function setEnvValue(text, key, value, note = 'previous machine') {
	const nl = /\r\n/.test(text) ? '\r\n' : '\n';
	const line = `${key}=${value}`;
	const lines = text.split(/\r?\n/);
	const at = lines.findLastIndex((l) => new RegExp(`^\\s*${key}\\s*=`).test(l));
	if (at < 0) return text.replace(/\s*$/, '') + (text.trim() ? nl : '') + line + nl;
	const old = lines[at].trim();
	if (old === line) return text;
	lines.splice(at, 1, ...(note ? [`# ${note}: ${old}`] : []), line);
	return lines.join(nl);
}
