import test from 'node:test';
import assert from 'node:assert/strict';
import { setEnvValue } from '../scripts/env-file.mjs';

test('.env: a value is replaced, the old one stays as a comment, the rest is untouched', () => {
	const t = 'GITHUB_TOKEN=x\r\n# LISEK_HOST_SSH=example@host\r\nLISEK_HOST_SSH=old@10.1.1.1\r\nPANEL_ACTIONS=1\r\n';
	assert.equal(setEnvValue(t, 'LISEK_HOST_SSH', 'new@10.1.1.2'), 'GITHUB_TOKEN=x\r\n# LISEK_HOST_SSH=example@host\r\n# previous machine: LISEK_HOST_SSH=old@10.1.1.1\r\nLISEK_HOST_SSH=new@10.1.1.2\r\nPANEL_ACTIONS=1\r\n');
	assert.equal(setEnvValue('A=1', 'B', '2'), 'A=1\nB=2\n');
	assert.equal(setEnvValue('', 'B', '2'), 'B=2\n');
	assert.equal(setEnvValue('B=2\n', 'B', '2'), 'B=2\n');
	assert.equal(setEnvValue('LISEK_HOST_SSH_PORT=22\n', 'LISEK_HOST_SSH', 'a@b'), 'LISEK_HOST_SSH_PORT=22\nLISEK_HOST_SSH=a@b\n');
});
