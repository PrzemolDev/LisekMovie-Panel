// "Can people watch now?", the timeline and the report for an assistant: right answers and nothing private in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/lib/server/db.js';
import { noteTransfer } from '../src/lib/server/transfers.js';
import { buildReport, canWatch, scrub, scrubAll, timeline, toMarkdown } from '../src/lib/server/report.js';

/** @param {string} id @param {any} level @param {string} title @param {any} [more] */
const c = (id, level, title, more) => ({ id, area: 'x', level, title, ...more });
const fine = [c('service', 'ok', 'Usługa serwera działa'), c('http', 'ok', 'Serwer odpowiada'), c('db', 'ok', 'Baza'), c('net', 'ok', 'Internet działa'), c('disk/', 'ok', 'Dysk')];
/** @param {any} x */
const but = (x) => ({ list: fine.map((f) => (f.id === x.id ? x : f)).concat(fine.some((f) => f.id === x.id) ? [] : [x]) });

test('one answer to "can people watch now?"', () => {
	const films = [{ label: 'Filmy', exists: true }, { label: 'Seriale', exists: true }];
	assert.equal(canWatch({ list: fine }, films).level, 'ok');
	assert.equal(canWatch({ list: [c('units', 'ok', '')], error: 'Brak połączenia z maszyną.' }, null).level, 'info', 'no answer is not a no');
	assert.match(canWatch(but(c('db', 'bad', 'Baza danych nie odpowiada')), films).title, /^Nie, teraz/);
	assert.equal(canWatch(but(c('http', 'warn', 'Serwer dopiero się uruchamia')), films).title, 'Jeszcze chwila');
	assert.match(canWatch(but(c('http', 'warn', 'Serwer odpowiada wolno')), films).title, /zacinać/);
	assert.match(canWatch({ list: fine }, [films[0], { label: 'Seriale', exists: false }]).title, /część filmów/);
	assert.match(canWatch({ list: fine }, [{ label: 'Filmy', exists: false }]).title, /nie widzi filmów/);
	assert.match(canWatch(but(c('cert', 'bad', 'Certyfikat wygasł')), films).title, /poza domem/);
	assert.match(canWatch(but(c('disk/', 'bad', 'Dysk / prawie pełny (97%)')), films).title, /zacinać/);
});

test('the timeline joins failures, files, actions and lost messages; the terminal is for administrators', () => {
	const db = openDb(':memory:'), now = 1e12, h = 36e5;
	db.prepare("INSERT INTO incidents (key, kind, level, title, started_at, seen_at, ended_at, helped, helped_by) VALUES ('service','service','bad','Serwer nie działał',?,?,?,'Uruchom serwer','Dana')").run(now - 5 * h, now - 4 * h, now - 4 * h);
	noteTransfer(db, { user: 'Dana', kind: 'upload', title: 'Dark S01E01', path: '/s/x.mkv', size: 5, state: 'ok' });
	db.prepare('UPDATE transfers SET at = ?').run(now - 3 * h);
	const say = db.prepare('INSERT INTO audit (at, user, action, target, result) VALUES (?, ?, ?, ?, ?)');
	say.run(now - 2 * h, 'Dana', 'Uruchom serwer', 'x', 'ok');
	say.run(now - 1 * h, 'Dana', 'Terminal: polecenie', 'ls', 'ok');
	say.run(now - 9 * 864e5, 'Dana', 'Stare', 'x', 'ok');
	db.prepare("INSERT INTO deliveries (at, channel, event, status, error) VALUES (?, 'discord', ?, 'failed', 'HTTP 404')").run(now - h / 2, JSON.stringify({ title: 'Test' }));
	const t = timeline(db, { now });
	assert.deepEqual(t.map((m) => m.kind), ['wiadomosc', 'akcja', 'pliki', 'awaria', 'awaria']);
	assert.match(t[3].title, /^Koniec awarii/);
	assert.equal(timeline(db, { now, admin: true }).length, 6);
});

test('the report has no secrets, addresses, e-mails, people or computers, as text and as JSON', () => {
	const names = ['Dana', 'media-server', 'dom.example.org', ''];
	const dirty = 'Dana@media-server 192.168.1.20 fe80::1c2:3ff:fe04:5 2001:db8:0:1:2:3:4:5 aa:bb:cc:dd:ee:ff owner@example.com https://dom.example.org TMDB_API_KEY=abcdef0123456789 /home/lisek/x C:\\Users\\Dana\\x dana';
	const clean = scrub(dirty, names);
	for (const x of ['Dana', 'dana', 'media-server', '192.168', 'fe80', '2001:db8', 'aa:bb', 'example', 'abcdef0123', 'lisek']) assert.ok(!clean.includes(x), `${x} in: ${clean}`);
	assert.equal(scrub('Serwer 0.5.2 o 12:30:45, wersja 1.2.3.4-beta nie, port 127.0.0.1:8096').includes('127.0.0.1:8096'), true);
	assert.ok(scrub('o 12:30:45').includes('12:30:45'), 'a time is not an address');
	const r = buildReport({ version: '1.4.0', status: { os: 'Ubuntu', agent: 13, hostname: 'media-server', service: { running: true, state: 'active' } }, checks: { list: [...fine, c('public', 'warn', 'Adres dom.example.org nie odpowiada')] }, watch: canWatch({ list: fine }, null), moments: [{ t: 1e12, kind: 'pliki', level: 'ok', title: 'Dodano: Dark S01E01', who: 'Dana' }, { t: 1e12, kind: 'akcja', level: 'info', title: 'Zmień nazwę', text: '/f/Tajny film.mkv', who: 'Dana' }], library: { total: 5, unread: 1, groups: [{ kind: 'unmatched', label: 'Nie rozpoznano', count: 1, list: [{ title: 'Tajny film' }] }] }, disks: [{ mount: '/', pct: 50, size: 1e12, free: 5e11, outlook: null }], log: 'login Dana from 10.1.2.3\n' });
	const safe = scrubAll(r, names), md = toMarkdown(safe), json = JSON.stringify(safe);
	for (const out of [md, json]) for (const x of ['Dana', 'media-server', 'dom.example', '10.1.2.3', 'Tajny film', 'Dark S01E01']) assert.ok(!out.includes(x), x);
	assert.match(md, /Ubuntu/);
	assert.match(md, /Nie rozpoznano: 1/);
	assert.ok(JSON.stringify(scrubAll({ apiKey: 'x1', nested: [{ password: 'y' }] }, [])).indexOf('x1') < 0);
	assert.ok(toMarkdown(buildReport({ version: '1', status: null, checks: { list: [] }, watch: canWatch({ list: [] }, null), moments: [{ t: 1, kind: 'pliki', level: 'ok', title: 'Dodano: Dark' }], titles: true })).includes('Dark'), 'titles only when asked for');
});
