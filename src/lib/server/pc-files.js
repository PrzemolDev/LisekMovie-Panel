// Files of the computer the panel runs on: looking, sending, taking, tidying up. Every path comes from the
// browser, so it is checked here first. The panel can do what the person who started it can do, not more; on top
// of that it never touches the folders Windows or the panel itself needs.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { cp, lstat, mkdir, open, readdir, realpath, rename, rm, stat, statfs } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { crossDevice, reservedName } from '../pc-names.js';
import { zip } from './zip.js';

const PART = '.lisek-czesc-';
export const LIST_MAX = 5000;
const FOUND_MAX = 300;
const SEARCH_MS = 15000;

/** An answer meant for the person, not a fault of the panel. */
export class FileRefusal extends Error {
	/** @param {string} m @param {number} [status] */
	constructor(m, status = 400) {
		super(m);
		this.status = status;
	}
}

/** System errors in plain words. @param {any} e @param {string} [what] */
export function explainFs(e, what = 'To') {
	if (e instanceof FileRefusal) return e.message;
	switch (e?.code) {
		case 'ENOENT': return 'Tego już nie ma w tym miejscu. Odśwież listę.';
		case 'EACCES':
		case 'EPERM': return 'Windows na to nie pozwala. Plik może być otwarty w innym programie albo należeć do systemu.';
		case 'EBUSY': return 'Plik jest teraz używany przez inny program. Zamknij go i spróbuj ponownie.';
		case 'EEXIST':
		case 'ENOTEMPTY': return 'Taka nazwa już tu jest.';
		case 'ENOSPC': return 'Na dysku skończyło się miejsce.';
		case 'ENAMETOOLONG': return 'Nazwa albo ścieżka jest za długa.';
		case 'ENOTDIR': return 'To nie jest folder.';
		case 'EROFS': return 'Ten dysk jest tylko do odczytu.';
		default: return `${what} się nie udało: ${e?.message ?? 'nieznany błąd'}`;
	}
}

/**
 * A full path from the browser. No network places ("\\server\…"): opening one would send the person's Windows
 * sign-in to another computer. No device names and no hidden file streams either.
 * @param {unknown} p @param {boolean} [win]
 */
export function pcPath(p, win = process.platform === 'win32') {
	const s = String(p ?? '');
	const lib = win ? path.win32 : path.posix;
	const bad = !s || s.length > 4000 || /[\0-\x1f]/.test(s) || (win ? !/^[A-Za-z]:[\\/]/.test(s) || /[:*?"<>|]/.test(s.slice(2)) : !s.startsWith('/'));
	if (bad || s.split(/[\\/]/).includes('..') || (win && s.split(/[\\/]/).slice(1).some((x) => x && reservedName(x)))) throw new FileRefusal('Tej ścieżki panel nie otworzy.');
	const n = lib.normalize(s);
	return n.length > lib.parse(n).root.length ? n.replace(win ? /[\\/]+$/ : /\/+$/, '') : n;
}

/** One name of a file or folder that Windows accepts too. @param {unknown} n */
export function pcName(n) {
	const s = String(n ?? '').trim();
	if (!s || s === '.' || s === '..' || /[\0-\x1f<>:"/\\|?*]/.test(s) || /[. ]$/.test(s) || reservedName(s) || s.startsWith(PART) || Buffer.byteLength(s) > 240) throw new FileRefusal('Tej nazwy nie da się użyć. Nie może mieć znaków < > : " / \\ | ? * ani kropki na końcu.');
	return s;
}

const real = (/** @type {string} */ p) => realpath(p).catch(() => p);
const same = (/** @type {string} */ p) => (process.platform === 'win32' ? p.toLowerCase() : p);
/** Is `p` the folder `dir` or something in it? @param {string} p @param {string} dir */
const inside = (p, dir) => same(p) === same(dir) || same(p).startsWith(same(dir).replace(/[\\/]$/, '') + path.sep);

/** @param {{ dataDir: string, recycle: (paths: string[]) => Promise<any>, root?: string, env?: NodeJS.ProcessEnv, home?: string }} o */
export function createPcFiles({ dataDir, recycle, root = process.cwd(), env = process.env, home = homedir() }) {
	const win = process.platform === 'win32';
	/** Never changed as a whole, nor anything inside. */
	const closed = (win ? [env.SystemRoot, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData] : ['/bin', '/boot', '/dev', '/etc', '/lib', '/lib64', '/proc', '/run', '/sbin', '/sys', '/usr', '/var']).filter((x) => !!x).map(String).concat(root, dataDir);

	/** May this be renamed, moved, deleted or written into? @param {string} p @param {boolean} [write] only adding something to the folder */
	async function changeable(p, write = false) {
		// A link must not lead around the rule.
		const r = path.join(await real(path.dirname(p)), path.basename(p));
		for (const x of [p, r, write ? await real(p) : r]) {
			if (closed.some((d) => inside(x, d))) throw new FileRefusal('Tego folderu panel nie zmienia: potrzebuje go system albo sam panel.', 403);
			if (!write && (path.dirname(x) === x || inside(home, x) || closed.some((d) => inside(d, x)))) throw new FileRefusal('Tego folderu panel nie przenosi ani nie usuwa, bo w środku są rzeczy potrzebne do działania komputera.', 403);
		}
	}
	/** @param {string} p */
	const isThere = (p) => lstat(p).then(() => true, () => false);
	/** "film.mkv" -> "film (2).mkv" @param {string} dir @param {string} name */
	async function freeName(dir, name) {
		const { name: stem, ext } = path.parse(name);
		for (let i = 2; ; i++) {
			const n = `${stem} (${i})${ext}`;
			if (!(await isThere(path.join(dir, n)))) return n;
		}
	}
	const partOf = (/** @type {string} */ dir, /** @type {string} */ name) => path.join(dir, PART + createHash('sha256').update(name).digest('hex').slice(0, 20));

	/** Move, also to another disk. @param {string} from @param {string} to */
	async function carry(from, to) {
		try {
			await rename(from, to);
		} catch (e) {
			if (!crossDevice(e)) throw e;
			const half = path.join(path.dirname(to), PART + createHash('sha256').update(from).digest('hex').slice(0, 20));
			try {
				await cp(from, half, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, errorOnExist: true, force: false });
				await rename(half, to);
			} catch (x) {
				await rm(half, { recursive: true, force: true }).catch(() => {});
				throw x;
			}
			await rm(from, { recursive: true });
		}
	}

	/** @param {string[]} tops @returns {AsyncGenerator<{ name: string, path: string|null, mtime: Date, size: number }>} */
	async function* walk(tops) {
		/** @type {[string, string][]} */
		const todo = tops.map((p) => [p, path.basename(p) || p.replace(/[:\\/]/g, '')]);
		while (todo.length) {
			const [p, name] = /** @type {[string, string]} */ (todo.pop());
			const s = await lstat(p).catch(() => null);
			if (!s || s.isSymbolicLink()) continue; // a link could lead anywhere, or round in a circle
			if (s.isFile()) yield { name, path: p, mtime: s.mtime, size: s.size };
			else if (s.isDirectory()) {
				const l = await readdir(p).catch(() => []);
				if (!l.length) yield { name, path: null, mtime: s.mtime, size: 0 };
				for (const n of l.reverse()) if (!n.startsWith(PART)) todo.push([path.join(p, n), `${name}/${n}`]);
			}
		}
	}

	return {
		/** Where a person starts: their own folders, then the disks. */
		async places() {
			const cloud = env.OneDrive;
			/** @type {{ label: string, icon: string, path: string, free: number|null }[]} */
			const out = [];
			/** @type {[string, string, string[]][]} */
			const mine = [['Pulpit', 'desktop', ['Desktop', 'Pulpit']], ['Pobrane', 'download', ['Downloads', 'Pobrane']], ['Dokumenty', 'text', ['Documents', 'Dokumenty']], ['Obrazy', 'image', ['Pictures', 'Obrazy']], ['Filmy', 'film', ['Videos', 'Wideo']]];
			for (const [label, icon, names] of mine) {
				const p = names.flatMap((n) => [...(cloud ? [path.join(cloud, n)] : []), path.join(home, n)]).find((x) => existsSync(x));
				if (p) out.push({ label, icon, path: p, free: null });
			}
			out.push({ label: 'Folder użytkownika', icon: 'user', path: home, free: null });
			const roots = win ? [...'CDEFGHIJKLMNOPQRSTUVWXYZAB'].map((l) => l + ':\\') : ['/'];
			const disks = await Promise.all(roots.map(async (p) => {
				// A sleeping or missing disk must not hold up the page.
				const s = await Promise.race([statfs(p).catch(() => null), new Promise((r) => setTimeout(r, 1500, null).unref())]);
				return s && /** @type {any} */ (s).blocks ? { label: win ? `Dysk ${p.slice(0, 2)}` : 'Cały dysk', icon: 'disk', path: p, free: /** @type {any} */ (s).bavail * /** @type {any} */ (s).bsize } : null;
			}));
			return [...out, .../** @type {typeof out} */ (disks.filter(Boolean))];
		},
		/** @param {unknown} dir */
		async list(dir) {
			const p = pcPath(dir);
			const all = (await readdir(p, { withFileTypes: true })).filter((e) => !e.name.startsWith(PART));
			const rows = await Promise.all(all.slice(0, LIST_MAX).map(async (e) => {
				const s = await stat(path.join(p, e.name)).catch(() => null);
				const folder = s ? s.isDirectory() : e.isDirectory();
				return { name: e.name, dir: folder, size: folder ? 0 : (s?.size ?? 0), mtime: s?.mtimeMs ?? 0, link: e.isSymbolicLink(), locked: !s, hidden: e.name.startsWith('.') || /^(desktop\.ini|thumbs\.db|\$RECYCLE\.BIN|System Volume Information|pagefile\.sys|swapfile\.sys|hiberfil\.sys|DumpStack\.log(\.tmp)?|NTUSER\.DAT.*|ntuser\..*)$/i.test(e.name) };
			}));
			const top = path.dirname(p);
			return { path: p, parent: top === p ? null : top, rows, more: Math.max(0, all.length - LIST_MAX), free: await statfs(p).then((s) => s.bavail * s.bsize, () => null) };
		},
		/** Find by name in a folder and everything below it. @param {unknown} dir @param {unknown} q @param {AbortSignal} [signal] */
		async search(dir, q, signal) {
			const words = String(q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
			if (!words.length) throw new FileRefusal('Wpisz, czego szukać.');
			const top = pcPath(dir), end = Date.now() + SEARCH_MS;
			/** @type {any[]} */
			const found = [];
			const todo = [top];
			while (todo.length && found.length < FOUND_MAX && Date.now() < end && !signal?.aborted) {
				const batch = todo.splice(0, 16);
				await Promise.all(batch.map(async (d) => {
					for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
						const p = path.join(d, e.name);
						if (e.isDirectory()) todo.push(p);
						if (found.length < FOUND_MAX && !e.name.startsWith(PART) && words.every((w) => e.name.toLowerCase().includes(w))) {
							const s = await stat(p).catch(() => null);
							found.push({ name: e.name, in: d, dir: e.isDirectory(), size: s?.isFile() ? s.size : 0, mtime: s?.mtimeMs ?? 0 });
						}
					}
				}));
			}
			return { found, cut: todo.length > 0 };
		},
		/** An ordinary file to read. @param {unknown} file */
		async file(file) {
			const p = pcPath(file);
			const s = await stat(p);
			if (!s.isFile()) throw new FileRefusal('To nie jest plik.');
			return { path: p, name: path.basename(p), size: s.size, mtime: s.mtime, tag: `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`, read: (/** @type {number} */ from, /** @type {number} */ to, /** @type {AbortSignal|undefined} */ signal) => createReadStream(p, { start: from, end: to, highWaterMark: 1 << 20, signal }) };
		},
		/** Several things or a folder as one archive. @param {unknown[]} paths @param {AbortSignal} [signal] @param {(n: string) => void} [onSkip] */
		async archive(paths, signal, onSkip) {
			const all = paths.map((p) => pcPath(p));
			for (const p of all) await lstat(p);
			const one = path.basename(all[0]) || all[0].replace(/[:\\/]/g, '') || 'dysk';
			return { name: `${all.length === 1 ? one : path.basename(path.dirname(all[0])) || 'pliki'}.zip`, paths: all, bytes: zip(walk(all), { signal, onSkip }) };
		},
		/** @param {unknown} dir @param {unknown} name */
		async mkdir(dir, name) {
			const d = pcPath(dir), p = path.join(d, pcName(name));
			await changeable(d, true);
			await mkdir(p);
			return p;
		},
		/** Folders for an uploaded folder. @param {unknown} dir @param {unknown} sub */
		async mkdirs(dir, sub) {
			const d = pcPath(dir), parts = String(sub ?? '').split('/').map(pcName);
			if (parts.length > 40) throw new FileRefusal('Za dużo folderów w sobie.');
			await changeable(d, true);
			const p = path.join(d, ...parts);
			await changeable(path.join(d, parts[0]), true);
			await mkdir(p, { recursive: true });
			return p;
		},
		/** @param {unknown} file @param {unknown} name */
		async rename(file, name) {
			const p = pcPath(file), n = pcName(name), to = path.join(path.dirname(p), n);
			await changeable(p);
			// Only the size of letters changes: on Windows that is the same file.
			if (same(p) !== same(to) && (await isThere(to))) throw new FileRefusal(`„${n}” już tu jest. Wybierz inną nazwę.`, 409);
			await rename(p, to);
			return to;
		},
		/** @param {unknown[]} files @param {unknown} dir */
		async move(files, dir) {
			const d = pcPath(dir), all = files.map((f) => pcPath(f));
			await changeable(d, true);
			if (!(await stat(d)).isDirectory()) throw new FileRefusal('To nie jest folder.');
			for (const p of all) {
				await changeable(p);
				if (inside(await real(d), await real(p))) throw new FileRefusal('Folderu nie da się przenieść do niego samego.');
				if (await isThere(path.join(d, path.basename(p)))) throw new FileRefusal(`W tym folderze jest już „${path.basename(p)}”. Niczego nie przeniesiono.`, 409);
			}
			for (const p of all) await carry(p, path.join(d, path.basename(p)));
			return d;
		},
		/** To the Recycle Bin. @param {unknown[]} files */
		async trash(files) {
			const all = files.map((f) => pcPath(f));
			for (const p of all) {
				await changeable(p);
				await lstat(p);
			}
			const r = await recycle(all);
			if (!r?.ok) throw new FileRefusal(explainRecycle(r?.message), r?.message === 'no bin' || r?.message === 'too big' ? 409 : 400);
			return all;
		},
		/** For good. @param {unknown[]} files */
		async destroy(files) {
			const all = files.map((f) => pcPath(f));
			for (const p of all) {
				await changeable(p);
				await lstat(p);
			}
			for (const p of all) await rm(p, { recursive: true });
			return all;
		},
		/** Which of these names are taken? @param {unknown} dir @param {unknown[]} names may hold "/" for folders */
		async taken(dir, names) {
			const d = pcPath(dir);
			const out = [];
			for (const n of names.slice(0, 5000)) if (await isThere(path.join(d, ...String(n).split('/').map(pcName)))) out.push(String(n));
			return out;
		},
		upload: {
			/** How much of a half-sent file is here already. @param {unknown} dir @param {unknown} name */
			have: (dir, name) => stat(partOf(pcPath(dir), pcName(name))).then((s) => s.size, () => 0),
			/** @param {unknown} dir @param {unknown} name @param {number} offset @param {Uint8Array} bytes */
			async write(dir, name, offset, bytes) {
				const d = pcPath(dir), p = partOf(d, pcName(name));
				await changeable(d, true);
				const size = await stat(p).then((s) => s.size, () => 0);
				// Going back is fine (a chunk sent again), leaving a gap is not.
				if (offset > size) return { ok: false, raw: `offset ${size}` };
				const h = await open(p, offset === 0 ? 'w' : 'r+');
				try {
					for (let at = 0; at < bytes.length; ) at += (await h.write(bytes, at, bytes.length - at, offset + at)).bytesWritten;
					await h.truncate(offset + bytes.length);
				} finally {
					await h.close();
				}
				return { ok: true };
			},
			/** @param {unknown} dir @param {unknown} name @param {number} size @param {boolean} over replace the file that has this name */
			async finish(dir, name, size, over) {
				const d = pcPath(dir), n = pcName(name), p = partOf(d, n), to = path.join(d, n);
				await changeable(d, true);
				const s = await stat(p);
				if (s.size !== size) throw new FileRefusal('Plik nie dotarł w całości. Spróbuj jeszcze raz.');
				const h = await open(p, 'r+');
				await h.sync().finally(() => h.close());
				if (!(await isThere(to))) {
					await rename(p, to);
					return { name: n, replaced: false };
				}
				if (!over || (await stat(to)).isDirectory()) {
					const free = await freeName(d, n);
					await rename(p, path.join(d, free));
					return { name: free, replaced: false };
				}
				await changeable(to);
				await rename(p, to);
				return { name: n, replaced: true };
			},
			/** @param {unknown} dir @param {unknown} name */
			drop: (dir, name) => rm(partOf(pcPath(dir), pcName(name)), { force: true })
		}
	};
}

/** @param {string|undefined} m */
function explainRecycle(m) {
	if (m === 'no bin') return 'Ten dysk nie ma Kosza (tak jest na pendrive’ach i dyskach sieciowych). Możesz usunąć to na zawsze.';
	if (m === 'too big') return 'To jest większe niż Kosz tego dysku. Możesz usunąć to na zawsze.';
	if (m === 'in use') return 'Windows nie przeniósł tego do Kosza. Plik jest pewnie otwarty w innym programie.';
	if (m === 'part') return 'Do Kosza trafiła tylko część. Resztę blokuje inny program.';
	return `Nie udało się przenieść do Kosza${m ? `: ${m}` : '.'}`;
}

/** The desktop's own bin on Linux. @param {string[]} paths @returns {Promise<any>} */
export function linuxTrash(paths) {
	return new Promise((ok) => {
		const p = spawn('gio', ['trash', '--', ...paths], { stdio: ['ignore', 'ignore', 'pipe'] });
		let err = '';
		p.stderr.on('data', (d) => (err += d));
		p.on('error', () => ok({ ok: false, message: 'no bin' }));
		p.on('close', (c) => ok(c === 0 ? { ok: true } : { ok: false, message: err.trim().slice(0, 200) || 'no bin' }));
	});
}
