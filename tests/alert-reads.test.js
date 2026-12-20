import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/lib/server/db.js';
import { alertKey, readAlertKeys, markAlerts } from '../src/lib/server/alert-reads.js';

test('alert key: same problem with other numbers is the same; worse level or other place is new', () => {
	const a = { level: 'warn', href: '/maszyna/dysk', title: 'Dysk zajęty w 86%' };
	assert.equal(alertKey(a), alertKey({ ...a, title: 'Dysk zajęty w 88%' }));
	assert.notEqual(alertKey(a), alertKey({ ...a, level: 'bad' }));
	assert.notEqual(alertKey(a), alertKey({ ...a, href: '/ci' }));
});

test('mark read and unread, per person', () => {
	const db = openDb(':memory:');
	const k = alertKey({ level: 'bad', href: '/ci', title: 'Testy nie przeszły' });
	assert.equal(markAlerts(db, 1, [k, 'not-a-key'], true), 1);
	assert.ok(readAlertKeys(db, 1).has(k));
	assert.equal(readAlertKeys(db, 2).size, 0, 'another person still sees it as new');
	markAlerts(db, 1, [k], false);
	assert.equal(readAlertKeys(db, 1).size, 0);
});
