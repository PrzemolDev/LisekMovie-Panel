// Etap 4 terminal: typed-line reconstruction, password lines kept out of the logs, time limits,
// recordings, and the command-bar hints.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTerminals, plainText, terminalSettings, typeKeys } from '../src/lib/server/terminal.js';
import { accept, hints } from '../src/lib/terminal-hints.js';

test('typed lines: backspace, Ctrl+U, arrows and Ctrl+C', () => {
	assert.deepEqual(typeKeys('', 'ls -lx\x7fa\r'), { line: '', done: ['ls -la'] });
	assert.deepEqual(typeKeys('', 'rm x\x15df -h\r').done, ['df -h']);
	assert.deepEqual(typeKeys('', 'top\x1b[A\x1b[B\r').done, ['top']);
	assert.deepEqual(typeKeys('', 'sleep 9\x03').done, ['sleep 9 ^C']);
	assert.equal(typeKeys('', 'cd /v').line, 'cd /v');
	assert.equal(plainText('\x1b[01;32mlisek@vm\x1b[00m:~$ \x1b]0;title\x07ok\r\n'), 'lisek@vm:~$ ok\n');
});

test('settings: off by default, limits clamped', () => {
	assert.equal(terminalSettings({}).enabled, false);
	assert.deepEqual(terminalSettings({ PANEL_TERMINAL: '1', PANEL_TERMINAL_MINUTES: '999', PANEL_TERMINAL_IDLE_MINUTES: '0' }), { enabled: true, minutes: 120, idleMinutes: 5 });
});

function fakeSpawn() {
	/** @type {any[]} */
	const made = [];
	const spawnImpl = (/** @type {string} */ cmd, /** @type {string[]} */ args) => {
		const c = /** @type {any} */ (new EventEmitter());
		c.stdout = new PassThrough();
		c.stderr = new PassThrough();
		c.stdin = new PassThrough();
		c.sent = '';
		c.stdin.on('data', (/** @type {Buffer} */ b) => (c.sent += b.toString()));
		c.kill = () => setImmediate(() => c.emit('close', 0));
		c.cmd = cmd;
		c.args = args;
		made.push(c);
		return c;
	};
	return { made, spawnImpl: /** @type {any} */ (spawnImpl) };
}

test('session: own ssh with a terminal, lines in the audit log, passwords never written down', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-term-'));
	try {
		/** @type {string[][]} */
		const log = [];
		let t = 1_800_000_000_000;
		const { made, spawnImpl } = fakeSpawn();
		const T = createTerminals({ dataDir: dir, config: /** @type {any} */ ({ configured: true, target: 'lisek@192.168.1.20', port: 22, key: '/x/host_key', knownHosts: '/x/kh', name: 'test' }), audit: (...a) => log.push(a), spawnImpl, env: { PANEL_TERMINAL: '1', PANEL_TERMINAL_MINUTES: '15' }, now: () => t });
		const s = T.open({ id: 1, name: 'Przemol' }, 120, 30);
		const c = made[0];
		assert.ok(c.args.includes('-tt') && !c.args.includes('-T'));
		assert.ok(c.args.some((/** @type {string} */ a) => a.endsWith('host_term_key')));
		assert.equal(c.args.at(-1), 'term 120 30');
		assert.equal(T.get(s.id, 2), null, 'another user cannot attach');
		T.input(s, 'df -h\r');
		c.stdout.write('[sudo] password for lisek: ');
		await new Promise((r) => setImmediate(r));
		T.input(s, 'tajne-haslo');
		T.input(s, '\r');
		c.stdout.write('\r\nok\r\n');
		await new Promise((r) => setImmediate(r));
		T.input(s, 'echo widoczne\r');
		assert.match(c.sent, /tajne-haslo/, 'the password still reaches the machine');
		const lines = log.filter((a) => a[1] === 'Terminal: wpisano').map((a) => a[3]);
		assert.deepEqual(lines, ['df -h', '(hasło, nie zapisane)', 'echo widoczne']);
		// Hard time limit.
		t += 16 * 60000;
		T.close(s, 'koniec czasu');
		await new Promise((r) => setTimeout(r, 50));
		const rec = T.recordings()[0];
		const raw = readFileSync(join(dir, 'terminal', rec.file), 'utf8');
		assert.doesNotMatch(raw, /tajne-haslo/);
		assert.match(T.recording(rec.file) ?? '', /password for lisek/);
		assert.equal(T.recording('../panel.db'), null);
		assert.ok(log.some((a) => a[1] === 'Terminal: koniec' && /koniec czasu/.test(a[3])));
		assert.equal(T.forUser(1), null);
		T.stop();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('hints: next word with a description, Tab cycles, sudo and history', () => {
	const h = hints('systemctl st');
	assert.equal(h[0].word, 'status');
	assert.equal(h[0].rest, '<usługa>');
	assert.equal(accept('systemctl st', h[0]), 'systemctl status ');
	const u = hints('systemctl status ', { values: { unit: ['lisekmovie-server', 'postgresql'] } });
	assert.deepEqual(u.map((x) => x.word), ['lisekmovie-server', 'postgresql']);
	assert.equal(accept('systemctl status lis', hints('systemctl status lis')[0]), 'systemctl status lisekmovie-server');
	assert.ok(hints('sudo sys').some((x) => x.word === 'systemctl'));
	const hist = hints('dock', { history: ['docker logs -f jellyseerr'] });
	assert.equal(hist[0].history, true);
	assert.equal(accept('dock', hist[0]), 'docker logs -f jellyseerr');
	assert.deepEqual(hints('exit'), []);
});
