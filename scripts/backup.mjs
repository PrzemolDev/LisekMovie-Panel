#!/usr/bin/env node
// Copies the panel database safely while the panel runs, and keeps the last N days of copies.
//   node scripts/backup.mjs [--every 86400] [--keep 14]
// Used by the "backup" service in docker-compose.yml. DATA_DIR and BACKUP_DIR choose the folders.
import { DatabaseSync, backup } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const arg = (/** @type {string} */ n, /** @type {number} */ d) => {
	const i = process.argv.indexOf(n);
	return i > 0 ? Number(process.argv[i + 1]) : d;
};
const every = arg('--every', 0), keep = arg('--keep', 14);
const src = join(resolve(process.env.DATA_DIR || 'data'), 'panel.db');
const dir = resolve(process.env.BACKUP_DIR || 'backups');

// The copies hold accounts and 2FA secrets: only the user who runs the panel may read them.
process.umask(0o077);

async function once() {
	mkdirSync(dir, { recursive: true });
	const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
	const out = join(dir, `panel-${stamp}.db`);
	const db = new DatabaseSync(src, { readOnly: true });
	try {
		await backup(db, out);
	} finally {
		db.close();
	}
	const old = readdirSync(dir).filter((f) => /^panel-.*\.db$/.test(f)).map((f) => join(dir, f)).filter((f) => Date.now() - statSync(f).mtimeMs > keep * 864e5);
	for (const f of old) rmSync(f);
	console.log(`[backup] ${out} (usunięto starych: ${old.length})`);
}

await once();
if (every > 0) setInterval(() => once().catch((e) => console.error('[backup]', e.message)), every * 1000);
