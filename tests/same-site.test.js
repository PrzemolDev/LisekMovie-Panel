// Which requests count as sent by another website (src/lib/server/same-site.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crossSite } from '../src/lib/server/same-site.js';

const url = new URL('http://localhost:3000/login');
/** @param {Record<string, string>} headers @param {string} [method] */
const req = (headers, method = 'POST') => /** @type {any} */ ({ method, headers: new Headers({ 'content-type': 'application/x-www-form-urlencoded', ...headers }) });

test('only the panel own address may send forms', () => {
	assert.equal(crossSite(req({ origin: 'http://localhost:3000' }), url, false), false);
	assert.equal(crossSite(req({ origin: 'https://evil.example', host: 'localhost:3000' }), url, false), true);
	assert.equal(crossSite(req({ host: 'localhost:3000' }), url, false), true, 'no Origin at all');
	assert.equal(crossSite(req({ origin: 'null', host: 'localhost:3000' }), url, true), true);
	assert.equal(crossSite(req({ origin: 'https://evil.example' }, 'GET'), url, false), false);
	assert.equal(crossSite(req({ 'content-type': 'multipart/form-data; boundary=x', origin: 'https://evil.example' }), url, false), true);
	assert.equal(crossSite(req({ 'content-type': 'text/plain; application/json', origin: 'https://evil.example' }), url, false), true);
	assert.equal(crossSite(req({ 'content-type': 'application/json' }), url, false), false, 'a browser asks first before sending JSON to another site');
});

test('opened to the home network: the address the browser used counts too', () => {
	const lan = { host: '192.168.1.20:3000' };
	assert.equal(crossSite(req({ ...lan, origin: 'http://192.168.1.20:3000' }), url, true), false);
	assert.equal(crossSite(req({ ...lan, origin: 'http://192.168.1.20:3000' }), url, false), true, 'only when the panel is open to the network');
	assert.equal(crossSite(req({ ...lan, origin: 'http://192.168.1.99:3000' }), url, true), true, 'another device');
	assert.equal(crossSite(req({ ...lan, origin: 'http://192.168.1.20:8096' }), url, true), true, 'another program on the same computer');
});
