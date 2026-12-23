// Files of the owner's computer: the rules for paths and names, every change, and folders sent as a .zip.
// Everything happens in one temporary folder. The "home" and "panel" folders are made-up ones inside it, so a
// broken rule could never delete anything real on the computer that runs the tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPcFiles, pcName, pcPath } from '../src/lib/server/pc-files.js';
import { zip } from '../src/lib/server/zip.js';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'lmp-pcf-')));
test.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const home = join(base, 'osoba', 'dom'), panel = join(base, 'programy', 'panel');
mkdirSync(home, { recursive: true });
mkdirSync(join(panel, 'data'), { recursive: true });
writeFileSync(join(panel, 'data', 'panel.db'), 'x');
/** @type {string[][]} */
const binned = [];
const files = createPcFiles({ dataDir: join(panel, 'data'), root: panel, home, env: {}, recycle: async (p) => { binned.push(p); return { ok: true }; } });

test('paths: only full paths on this computer', () => {
	assert.equal(pcPath('C:/Users/Ala/', true), 'C:\\Users\\Ala');
	assert.equal(pcPath('c:\\', true), 'c:\\');
	assert.equal(pcPath('/home/ala/', false), '/home/ala');
	for (const p of ['\\\\serwer\\dysk', '//serwer/dysk', '\\\\?\\C:\\x', '\\\\.\\PhysicalDrive0', 'C:x', 'x', '', 'C:\\a\\..\\..\\b', 'C:\\plik.txt:ukryty', 'C:\\a\\CON', 'C:\\nul.txt', 'C:\\a\n']) assert.throws(() => pcPath(p, true), /nie otworzy/, p);
	for (const p of ['etc', '/a/../b', '/a\0b']) assert.throws(() => pcPath(p, false), /nie otworzy/, p);
});

test('names that Windows takes', () => {
	assert.equal(pcName(' Zdjęcia 2026 '), 'Zdjęcia 2026');
	for (const n of ['', '.', '..', 'a/b', 'a\\b', 'a:b', 'a?', 'com1', 'LPT1.txt', 'x.', '.lisek-czesc-1', 'a\nb']) assert.throws(() => pcName(n), /nie da się użyć/, n);
});

test('make, rename, move, bin and delete; nothing is overwritten by accident', async () => {
	const d = join(base, 'dane');
	mkdirSync(join(d, 'cel'), { recursive: true });
	writeFileSync(join(d, 'a.txt'), 'A');
	writeFileSync(join(d, 'cel', 'a.txt'), 'inny');
	await files.mkdir(d, 'Nowy');
	await assert.rejects(files.mkdir(d, 'Nowy'));
	await assert.rejects(files.move([join(d, 'a.txt')], join(d, 'cel')), /jest już „a.txt”/);
	await assert.rejects(files.rename(join(d, 'a.txt'), 'Nowy'), /już tu jest/);
	await files.rename(join(d, 'a.txt'), 'b.txt');
	await files.move([join(d, 'b.txt')], join(d, 'cel'));
	assert.equal(readFileSync(join(d, 'cel', 'b.txt'), 'utf8'), 'A');
	await assert.rejects(files.move([join(d, 'cel')], join(d, 'cel')), /do niego samego/);
	await files.trash([join(d, 'cel', 'b.txt')]);
	assert.deepEqual(binned.at(-1), [join(d, 'cel', 'b.txt')]);
	await files.destroy([join(d, 'cel')]);
	assert.ok(!existsSync(join(d, 'cel')));
	const l = await files.list(d);
	assert.deepEqual(l.rows.map((r) => [r.name, r.dir]), [['Nowy', true]]);
	assert.equal(l.parent, base);
});

test('the panel, its data, the home folder and what holds them stay', async () => {
	const before = binned.length;
	for (const p of [panel, join(panel, 'data', 'panel.db'), join(base, 'programy'), home, join(base, 'osoba')]) {
		await assert.rejects(files.trash([p]), /nie zmienia|nie przenosi/, p);
		await assert.rejects(files.destroy([p]), /nie zmienia|nie przenosi/, p);
		await assert.rejects(files.rename(p, 'inna'), /nie zmienia|nie przenosi/, p);
	}
	assert.equal(binned.length, before);
	await assert.rejects(files.mkdir(join(panel, 'data'), 'x'), /nie zmienia/);
	await assert.rejects(files.upload.write(panel, 'x', 0, new Uint8Array(1)), /nie zmienia/);
	if (process.platform !== 'win32') {
		symlinkSync(panel, join(base, 'skrot'));
		await assert.rejects(files.mkdir(join(base, 'skrot'), 'x'), /nie zmienia/, 'not through a link either');
		await assert.rejects(files.destroy([join(base, 'skrot', 'data')]), /nie zmienia/);
	}
	assert.equal(readFileSync(join(panel, 'data', 'panel.db'), 'utf8'), 'x');
});

test('an upload goes on after a break and never leaves a gap', async () => {
	const d = join(base, 'wysylka');
	mkdirSync(d);
	const up = files.upload, b = (/** @type {string} */ s) => Buffer.from(s);
	assert.equal(await up.have(d, 'film.mkv'), 0);
	assert.deepEqual(await up.write(d, 'film.mkv', 0, b('abc')), { ok: true });
	assert.equal(await up.have(d, 'film.mkv'), 3);
	assert.deepEqual(await up.write(d, 'film.mkv', 5, b('x')), { ok: false, raw: 'offset 3' });
	assert.deepEqual(await up.write(d, 'film.mkv', 3, b('def')), { ok: true });
	assert.deepEqual((await files.list(d)).rows, [], 'a half-sent file is not shown');
	await assert.rejects(up.finish(d, 'film.mkv', 7, false), /w całości/);
	assert.deepEqual(await up.finish(d, 'film.mkv', 6, false), { name: 'film.mkv', replaced: false });
	assert.equal(readFileSync(join(d, 'film.mkv'), 'utf8'), 'abcdef');
	assert.deepEqual(await files.taken(d, ['film.mkv', 'x/y.txt']), ['film.mkv']);
	await up.write(d, 'film.mkv', 0, b('nowy'));
	assert.deepEqual(await up.finish(d, 'film.mkv', 4, false), { name: 'film (2).mkv', replaced: false });
	await up.write(d, 'film.mkv', 0, b('nowszy'));
	assert.deepEqual(await up.finish(d, 'film.mkv', 6, true), { name: 'film.mkv', replaced: true });
	assert.equal(readFileSync(join(d, 'film.mkv'), 'utf8'), 'nowszy');
	await up.write(d, 'pusty', 0, b(''));
	await up.finish(d, 'pusty', 0, false);
	await files.mkdirs(d, 'A/B');
	assert.deepEqual(readdirSync(d).sort(), ['A', 'film (2).mkv', 'film.mkv', 'pusty']);
});

test('search looks deeper and wants every word', async () => {
	const d = join(base, 'szukaj', 'Lato 2026', 'morze');
	mkdirSync(d, { recursive: true });
	writeFileSync(join(d, 'Zdjecie z plazy.jpg'), 'x');
	const r = await files.search(join(base, 'szukaj'), 'PLAZY zdjecie');
	assert.deepEqual(r.found.map((f) => [f.name, f.in]), [['Zdjecie z plazy.jpg', d]]);
	assert.equal(r.cut, false);
	await assert.rejects(files.search(base, ' '), /czego szukać/);
});

const python = ['python3', 'python'].find((p) => spawnSync(p, ['-c', 'import zipfile']).status === 0);
/** @param {string} code @param {string} file */
const py = (code, file) => execFileSync(python ?? '', ['-X', 'utf8', '-c', code, file], { encoding: 'utf8' }).trim();
test('a folder becomes a correct .zip', { skip: python ? false : 'no python' }, async () => {
	const d = join(base, 'Zażółć');
	mkdirSync(join(d, 'pusty'), { recursive: true });
	mkdirSync(join(d, 'gęś'), { recursive: true });
	writeFileSync(join(d, 'gęś', 'duży.bin'), Buffer.alloc(3_000_000, 'abc'));
	writeFileSync(join(d, 'zero.txt'), '');
	const a = await files.archive([d]);
	assert.equal(a.name, 'Zażółć.zip');
	const out = [];
	for await (const c of a.bytes) out.push(c);
	const z = join(base, 'x.zip');
	writeFileSync(z, Buffer.concat(out));
	const seen = py('import zipfile,sys,json;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps([z.testzip(),sorted([i.filename,i.file_size] for i in z.infolist())]))', z);
	assert.deepEqual(JSON.parse(seen), [null, [['Zażółć/gęś/duży.bin', 3000000], ['Zażółć/pusty/', 0], ['Zażółć/zero.txt', 0]]]);
});

test('files said to be over 4 GB use the large format, and one that vanished is left out', { skip: python ? false : 'no python' }, async () => {
	const p = join(base, 'maly.bin');
	writeFileSync(p, 'maly');
	/** @type {string[]} */
	const skipped = [];
	const out = [];
	async function* list() {
		yield { name: 'wielki.bin', path: p, mtime: new Date(), size: 5e9 };
		yield { name: 'nie-ma.bin', path: p + 'x', mtime: new Date(), size: 1 };
		yield { name: 'b.bin', path: p, mtime: new Date(1900, 1, 1), size: 4 };
	}
	for await (const c of zip(list(), { onSkip: (n) => skipped.push(n) })) out.push(c);
	const z = join(base, 'y.zip');
	writeFileSync(z, Buffer.concat(out));
	assert.equal(py('import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(),[z.read(n) for n in z.namelist()])', z), "None [b'maly', b'maly']");
	assert.deepEqual(skipped, ['nie-ma.bin']);
});
