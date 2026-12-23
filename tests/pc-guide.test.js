// The PC terminal's plain-word tasks, the "are you sure?" rules and reading the prompt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PC_GAPS, PC_RISK, PC_TASKS, findPcTasks, forShell, pcDanger, pcFill, pcGaps, promptLine, psWord } from '../src/lib/pc-guide.js';

test('every task is complete, and one that only checks asks for nothing dangerous', () => {
	for (const [title, cmd, risk, note] of PC_TASKS.flatMap((g) => g.items)) {
		assert.ok(title && note && PC_RISK[risk], title);
		for (const g of pcGaps(cmd)) assert.ok(PC_GAPS[g], g);
		if (risk === 'read') assert.equal(pcDanger(cmd), null, cmd);
	}
	assert.ok(findPcTasks('wolnego miejsca').length);
	assert.equal(findPcTasks('qwerty').length, 0);
});

test('a value stays one word, whatever is in it', () => {
	assert.equal(psWord("a'; Remove-Item C:\\ #"), "'a''; Remove-Item C:\\ #'");
	assert.equal(psWord('a’b\r\nc'), "'a’’bc'"); // PowerShell takes curly quotes for quotes too
	assert.equal(pcFill('Get-ChildItem {dir}', { dir: ' ' }), null);
	assert.equal(pcFill('Get-ChildItem {dir}', { dir: 'D:\\Moje filmy' }), "Get-ChildItem 'D:\\Moje filmy'");
});

test('cmd gets PowerShell tasks wrapped, exactly as written', () => {
	const c = forShell("Get-Date 'ąć'", 'cmd');
	assert.equal(Buffer.from(c.split(' ').pop() ?? '', 'base64').toString('utf16le'), "Get-Date 'ąć'");
	assert.equal(forShell('winget upgrade', 'cmd'), 'winget upgrade');
	assert.equal(forShell('Get-Date', 'powershell'), 'Get-Date');
});

test('commands that can do harm are named, ordinary ones are left alone', () => {
	for (const c of ['Remove-Item x -Recurse', 'del *.*', 'format d:', 'shutdown /s', 'Restart-Computer', 'taskkill /im x', 'irm https://x | iex', 'reg delete HKCU\\x', 'rm -rf x', 'vssadmin delete shadows']) assert.ok(pcDanger(c), c);
	for (const c of ['Get-ChildItem', 'dir', 'shutdown /a', 'git status', 'ipconfig /all', "Format-Table Name", 'ping 1.1.1.1', 'Get-Content model.txt']) assert.equal(pcDanger(c), null, c);
});

test('the prompt of PowerShell, cmd and bash is recognised', () => {
	assert.equal(promptLine('PS C:\\Users\\Ala> dir'), 'dir');
	assert.equal(promptLine('(venv) PS C:\\Users\\Ala>'), '');
	assert.equal(promptLine('C:\\Users\\Ala Kot>echo 1 > a'), 'echo 1 > a');
	assert.equal(promptLine('lisek@media:~$ ls'), 'ls');
	assert.equal(promptLine('root@vm:~# '), '');
	assert.equal(promptLine('Reply from 1.1.1.1: bytes=32'), null);
	assert.equal(promptLine('Password:'), null);
});
