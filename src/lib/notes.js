// Release notes (Markdown) to simple blocks the page can show safely as plain text.

/** @param {string} md @returns {{type: 'h'|'li'|'p', text: string}[]} */
export function notesBlocks(md) {
	/** @type {{type: 'h'|'li'|'p', text: string}[]} */
	const out = [];
	for (const raw of String(md || '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
		const line = raw.trim();
		if (!line || /^!\[|^<img|^<\/?(p|div|picture|source|br)/i.test(line) || /^[-=*_]{3,}$/.test(line)) continue;
		const clean = (/** @type {string} */ s) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, '$1').replace(/<[^>]+>/g, '').trim();
		let m;
		if ((m = line.match(/^#{1,6}\s+(.*)/))) out.push({ type: 'h', text: clean(m[1]) });
		else if ((m = line.match(/^(?:[-*+]|\d+\.)\s+(.*)/))) out.push({ type: 'li', text: clean(m[1]) });
		else out.push({ type: 'p', text: clean(line) });
	}
	return out.filter((b) => b.text);
}

/** Which system a download is for, from its file name. @param {string} name */
export function platformOf(name) {
	const n = name.toLowerCase();
	const arch = /arm64|aarch64/.test(n) ? ' (ARM)' : /x86_64|x64|amd64/.test(n) ? ' (x64)' : '';
	if (/\.msi$/.test(n)) return 'Windows, instalator' + arch;
	if (/windows|win64|\.exe$/.test(n) || (n.endsWith('.zip') && /win/.test(n))) return 'Windows, przenośna' + arch;
	if (/\.dmg$|macos|darwin/.test(n)) return 'macOS' + arch;
	if (/\.deb$/.test(n)) return 'Linux (Debian/Ubuntu)' + arch;
	if (/\.appimage$/.test(n)) return 'Linux (AppImage)' + arch;
	if (/\.rpm$/.test(n)) return 'Linux (Fedora)' + arch;
	if (/linux|\.tar\.gz$/.test(n)) return 'Linux' + arch;
	if (/\.apk$|\.aab$/.test(n)) return 'Android';
	if (/\.ipa$/.test(n)) return 'iPhone / iPad';
	if (/sha256|checksum|\.sig$|\.minisig$/.test(n)) return 'sumy kontrolne';
	return '—';
}
