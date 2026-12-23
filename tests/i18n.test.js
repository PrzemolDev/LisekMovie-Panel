import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { pickLang, translate } from '../src/lib/i18n.js';
import { EN } from '../src/lib/i18n/en.js';

test('language: saved choice wins, then the browser (system) language, then English', () => {
	assert.equal(pickLang('pl', 'en-US,en;q=0.9'), 'pl');
	assert.equal(pickLang('en', 'pl-PL'), 'en');
	assert.equal(pickLang(undefined, 'pl-PL,pl;q=0.9,en-US;q=0.8'), 'pl');
	assert.equal(pickLang('auto', 'de-DE,de;q=0.9,pl;q=0.8,en;q=0.7'), 'pl', 'first known language by order');
	assert.equal(pickLang(undefined, 'en;q=0.5,pl;q=0.9'), 'pl', 'by q value');
	assert.equal(pickLang(undefined, 'de-DE'), 'en');
	assert.equal(pickLang(undefined, null), 'en');
	assert.equal(pickLang(undefined, 'pl;q=0,en'), 'en', 'q=0 means not wanted');
});

test('translate: Polish stays, English from the dictionary, unknown text unchanged', () => {
	assert.equal(translate('pl', 'Wygląd'), 'Wygląd');
	assert.equal(translate('en', 'Wygląd'), EN['Wygląd']);
	assert.equal(translate('en', '  Wygląd '), `  ${EN['Wygląd']} `, 'spaces around are kept');
	assert.equal(translate('en', 'Coś czego nie ma w słowniku'), 'Coś czego nie ma w słowniku');
	assert.equal(translate('en', 42), 42);
	assert.equal(translate('en', '1.0.0'), '1.0.0');
});

test('translate: templates fill the gaps and translate them too', () => {
	const key = Object.keys(EN).find((k) => k === 'Utworzono tag {0}. GitHub buduje teraz pliki wydania. Postęp zobaczysz w Testach (CI), a gotowe wydanie pojawi się tutaj za kilkanaście minut.');
	assert.ok(key);
	const out = translate('en', key.replace('{0}', 'v1.2.3'));
	assert.match(out, /^Tag v1\.2\.3 created\./);
});

test('translate: text made of several known sentences is done piece by piece', () => {
	const out = translate('en', 'Nic do poprawy. Brak danych o funkcjach.');
	assert.equal(out, `${EN['Nic do poprawy.']} ${EN['Brak danych o funkcjach.']}`);
});

test('dictionary: gaps match between Polish and English', () => {
	const gaps = (s) => (s.match(/\{\d\}/g) ?? []).sort().join();
	for (const [pl, en] of Object.entries(EN)) assert.equal(gaps(en), gaps(pl), pl);
});

test('a specific template wins over a general one', () => {
	assert.equal(translate('en', 'Usługi z błędem: 1'), 'Services with an error: 1');
	assert.equal(translate('en', '3 z 12'), '3 of 12');
});

test('every interface text has English (or is listed as the same in both languages)', () => {
	const r = spawnSync(process.execPath, ['tools/i18n-check.mjs', '--check'], { encoding: 'utf8' });
	assert.equal(r.status, 0, r.stdout + r.stderr);
});
