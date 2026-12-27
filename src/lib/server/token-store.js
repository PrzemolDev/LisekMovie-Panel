// Saving a token (GitHub, TMDB) from the browser. It goes to .env, where the panel's other secrets already are (the panel
// keeps other accounts of the computer out of that file), and works at once, without a restart.
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import util from 'node:util';
import { keepOthersOut } from './backups.js';
import { looksLikeTmdb } from './tmdb.js';
import { setEnvValue } from '../../../scripts/env-file.mjs';

/** @typedef {'read'|'write'|'tmdb'} Which */
export const TOKEN_KEYS = /** @type {const} */ ({ read: 'GITHUB_TOKEN', write: 'GITHUB_WRITE_TOKEN', tmdb: 'TMDB_API_KEY' });

/** What GitHub's tokens look like (github_pat_…, ghp_…). Nothing else is ever written to .env from here. */
export const looksLikeToken = (/** @type {string} */ t) => /^[A-Za-z0-9_]{20,255}$/.test(t);

/** @param {{ env?: NodeJS.ProcessEnv, envFile?: string }} [o] */
export function createTokenStore({ env = process.env, envFile = '.env' } = {}) {
	const read = () => (existsSync(envFile) ? readFileSync(envFile, 'utf8') : '');
	return {
		/** Why a token cannot be saved from the browser here, or null. @param {Which} which */
		blocked(which) {
			if (env.PANEL_DOCKER) return 'Panel działa w Dockerze i nie widzi swojego pliku .env. Wpisz token w tym pliku na serwerze i uruchom „docker compose up -d”.';
			const key = TOKEN_KEYS[which], now = env[key]?.trim() ?? '';
			// Set in the system itself, or changed in the file since the start: never write over a token the panel does not know.
			if ((util.parseEnv(read())[key]?.trim() ?? '') !== now) return `Token ${key} jest inny w pliku .env niż w działającym panelu. Uruchom panel ponownie. Jeśli to nie pomoże, token jest ustawiony w systemie i tam trzeba go zmienić.`;
			return null;
		},
		/** The old token is not kept in the file. @param {Which} which @param {string} token */
		save(which, token) {
			const why = this.blocked(which);
			if (why) throw new Error(why);
			// The key of TMDB may be taken out again; a token of GitHub is only replaced.
			if (which === 'tmdb' ? token && !looksLikeTmdb(token) : !looksLikeToken(token)) throw new Error(which === 'tmdb' ? 'To nie wygląda jak klucz TMDB.' : 'To nie wygląda jak token GitHuba.');
			const tmp = envFile + '.tmp';
			try {
				writeFileSync(tmp, setEnvValue(read(), TOKEN_KEYS[which], token, ''), { mode: 0o600 });
				renameSync(tmp, envFile);
			} catch (e) {
				rmSync(tmp, { force: true });
				throw e;
			}
			keepOthersOut(envFile);
			env[TOKEN_KEYS[which]] = token;
		}
	};
}
