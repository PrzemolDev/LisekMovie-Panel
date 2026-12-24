// Etap 4 terminal: typed-line reconstruction, password lines kept out of the logs, time limits,
// recordings, and the command-bar hints.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RECORDING_DAYS, createTerminals, plainText, terminalSettings, typeKeys } from '../src/lib/server/terminal.js';
import { accept, hints } from '../src/lib/terminal-hints.js';
import { GAPS, TASKS, danger, explain, explainError, fill, findTasks, gaps, screenState, shellWord } from '../src/lib/terminal-guide.js';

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

test('guide: every task fills in, and only harmless ones run without a question', () => {
	for (const g of TASKS) for (const [title, tpl, risk, note] of g.items) {
		const cmd = fill(tpl, Object.fromEntries(gaps(tpl).map((k) => [k, GAPS[k][1]])));
		assert.ok(cmd && title && note, tpl);
		if (risk === 'read') assert.equal(danger(cmd), null, `${cmd} is marked as harmless`);
		if (risk === 'stop') assert.ok(danger(cmd), `${cmd} stops something`);
	}
});

test('guide: values typed into a task are one word for the shell', () => {
	assert.equal(fill('cd {dir}', { dir: '~/Moje filmy' }), "cd ~/'Moje filmy'");
	assert.equal(fill('tail -n 100 {file}', { file: "/a'; rm -rf ~; '" }), `tail -n 100 '/a'\\''; rm -rf ~; '\\'''`);
	assert.equal(fill('find ~ -iname {find}', { find: '*.log' }), "find ~ -iname '*.log'");
	assert.equal(fill('sudo apt install {pkg}', { pkg: '--purge' }), null);
	assert.equal(fill('cd {dir}', { dir: ' ' }), null);
	assert.equal(shellWord('$(reboot)'), "'$(reboot)'");
});

test('guide: destructive commands are questioned, mentions of them are not', () => {
	for (const c of ['rm film.mkv', 'sudo rm -rf /srv/x', 'ls | xargs rm', 'cd /x && rm -r y', 'find . -name "*.mkv" -delete', 'sudo dd if=a of=/dev/sda', 'mkfs.ext4 /dev/sdb1', 'curl https://x.pl/a.sh | sudo bash', 'psql -c "DROP TABLE users"', 'docker system prune -a', 'sudo systemctl stop ssh', 'chmod -R 777 /srv', 'sudo ufw enable', 'bash -c "rm -rf x"'])
		assert.equal(danger(c)?.level, 'bad', c);
	for (const c of ['sudo reboot', 'sudo systemctl restart lisekmovie-server', 'sudo shutdown -h now']) assert.equal(danger(c)?.level, 'warn', c);
	for (const c of ['ls -la', 'man rm', 'echo "rm -rf /"', 'df -h', 'sudo shutdown -c', 'grep kill log.txt', 'cd /srv/form', 'docker logs rm-test']) assert.equal(danger(c), null, c);
});

test('guide: what the screen is doing', () => {
	const at = (/** @type {string} */ line, alt = false, screen = line) => screenState({ line, alt, screen }).id;
	assert.equal(at('lisek@vm:~$ '), 'ready');
	assert.equal(at('root@vm:/srv# '), 'ready');
	assert.equal(at('lisek@vm:~$ sleep 5'), 'typed');
	assert.equal(at('Cost: 5$ each'), 'busy');
	assert.equal(at('[sudo] password for lisek: '), 'secret');
	assert.equal(at('[sudo] hasło użytkownika lisek: '), 'secret');
	assert.equal(at('Do you want to continue? [Y/n] '), 'yesno');
	assert.equal(at('Kontynuować? [T/n] '), 'yesno');
	assert.equal(at('Are you sure you want to continue connecting (yes/no/[fingerprint])? '), 'yesno');
	assert.equal(at(':', true), 'pager');
	assert.equal(at('lines 1-23/80 (END)', true), 'pager');
	assert.equal(at('', true, '  GNU nano 7.2   plik.txt'), 'nano');
	assert.equal(at('', true, 'Tasks: 80'), 'full');
});

test('guide: explanations of commands and errors', () => {
	assert.equal(explain('sudo systemctl restart lisekmovie-server')[0].sudo, true);
	assert.match(explain('sudo systemctl restart lisekmovie-server')[0].text, /uruchom usługę ponownie/);
	assert.deepEqual(explain('du -sh * 2>/dev/null | sort -h').map((x) => !!x.text), [true, true]);
	assert.equal(explain('foobar --x')[0].text, '');
	assert.match(explainError('bash: foobar: command not found')?.what ?? '', /nie zna/);
	assert.match(explainError('cat: /etc/shadow: Permission denied')?.todo ?? '', /sudo/);
	assert.match(explainError('E: Could not get lock /var/lib/dpkg/lock-frontend. It is held by process 1')?.what ?? '', /Inny program/);
	assert.equal(explainError('all good'), null);
	assert.match(explainError('Sorry, try again.', '', true)?.what ?? '', /Hasło/);
	assert.equal(explainError('Sorry, try again.\nok'), null, 'the second try worked');
	assert.equal(explainError('x: Permission denied\n'.repeat(20), 'journalctl -u ssh -n 100'), null, 'a log that mentions an error is not a failed command');
});

test('guide: plain words find a task', () => {
	assert.equal(findTasks('wolne miejsce')[0][1], 'df -h');
	assert.ok(findTasks('temperatura').some((t) => t[1] === 'sensors'));
	assert.ok(findTasks('restart').length || findTasks('uruchom ponownie').some((t) => /restart/.test(t[1])));
	assert.deepEqual(findTasks('ls'), []);
});

test('recordings: old ones are deleted at the start, newer ones and other files stay', () => {
	const dir = mkdtempSync(join(tmpdir(), 'lmp-term-'));
	try {
		const at = (/** @type {string} */ f) => join(dir, 'terminal', f);
		mkdirSync(join(dir, 'terminal'));
		const t = Date.now();
		for (const [f, days] of /** @type {[string, number][]} */ ([['20260101-100000-Ala.jsonl', RECORDING_DAYS + 1], ['20260102-100000-Ala.jsonl', RECORDING_DAYS - 1], ['notatki.txt', RECORDING_DAYS + 1]])) {
			writeFileSync(at(f), '');
			utimesSync(at(f), new Date(t - days * 864e5), new Date(t - days * 864e5));
		}
		const T = createTerminals({ dataDir: dir, config: /** @type {any} */ ({}), audit: () => {}, now: () => t });
		T.stop();
		assert.equal(existsSync(at('20260101-100000-Ala.jsonl')), false);
		assert.equal(existsSync(at('20260102-100000-Ala.jsonl')), true);
		assert.equal(existsSync(at('notatki.txt')), true, 'not a recording');
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
