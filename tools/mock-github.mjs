#!/usr/bin/env node
// Fake GitHub API for tests and offline demos.
//
//   node tools/mock-github.mjs [--port 5181] [--fixtures tests/fixtures/github] [--gh] [--record]
//
// Serves saved responses from the fixtures folder, with ETags and rate-limit headers like GitHub.
// --gh     answer unknown paths with the GitHub CLI (`gh api`), for development only
// --token-days N  the token stops working in N days (GitHub says so in a header)
// --record save what --gh returned into the fixtures folder
// Write requests (POST) are logged and answered with 202, nothing is sent anywhere.
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const arg = (/** @type {string} */ n, /** @type {string} */ d) => {
	const i = process.argv.indexOf(n);
	return i > 0 ? process.argv[i + 1] : d;
};
const port = Number(arg('--port', '5181'));
const dir = arg('--fixtures', 'tests/fixtures/github');
const useGh = process.argv.includes('--gh');
const record = process.argv.includes('--record');
const tokenDays = Number(arg('--token-days', '0'));

/** Fixture file name for a request path. @param {string} path @param {boolean} raw */
export const fixtureName = (path, raw) => (raw ? 'raw__' : '') + path.replace(/^\//, '').replace(/[^\w.-]+/g, '_').slice(0, 200) + '.json';

/** @param {string[]} args */
const gh = (args) =>
	new Promise((resolve) => {
		execFile('gh', args, { maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => resolve(err ? null : stdout));
	});

export const writes = [];

const server = createServer(async (req, res) => {
	const url = new URL(req.url ?? '/', 'http://x');
	const path = url.pathname + url.search;
	const raw = String(req.headers.accept ?? '').includes('raw');
	const headers = {
		'x-ratelimit-limit': '5000',
		'x-ratelimit-remaining': '4999',
		'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600),
		'content-type': raw ? 'text/plain' : 'application/json',
		...(tokenDays ? { 'github-authentication-token-expiration': new Date(Date.now() + tokenDays * 864e5).toISOString().slice(0, 19).replace('T', ' ') + ' UTC' } : {})
	};
	if (req.method !== 'GET') {
		let body = '';
		for await (const c of req) body += c;
		writes.push({ method: req.method, path, body });
		console.log('[mock] write', req.method, path, body);
		res.writeHead(202, headers).end('{}');
		return;
	}
	const file = join(dir, fixtureName(path, raw));
	let body = existsSync(file) ? readFileSync(file, 'utf8') : null;
	if (body == null && useGh) {
		const out = await gh(['api', '-H', `Accept: ${raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json'}`, path.replace(/^\//, '')]);
		body = out ?? '__404__';
		if (record) {
			mkdirSync(dir, { recursive: true });
			writeFileSync(file, body);
		}
	}
	if (body == null || body === '__404__') {
		res.writeHead(404, headers).end(JSON.stringify({ message: 'Not Found' }));
		return;
	}
	const etag = '"' + createHash('sha1').update(body).digest('hex') + '"';
	if (req.headers['if-none-match'] === etag) {
		res.writeHead(304, { ...headers, etag }).end();
		return;
	}
	res.writeHead(200, { ...headers, etag }).end(body);
});

server.listen(port, '127.0.0.1', () => console.log(`[mock] GitHub API on http://127.0.0.1:${port} (fixtures: ${dir}${useGh ? ', gh fallback' : ''}${record ? ', recording' : ''})`));
