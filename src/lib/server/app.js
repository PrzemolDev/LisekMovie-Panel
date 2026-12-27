// One shared instance of the database, GitHub client and collector for the whole server.
import { randomBytes } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { getSetting, openDb, prune, setSetting } from './db.js';
import { createDelayed } from './delayed.js';
import { createGitHub } from './github.js';
import { createCollector } from './collector.js';
import { createLimiter } from './auth.js';
import { DEFAULT_REPOS } from './defaults.js';
import { applyPending, createBackups, keepOthersOut } from './backups.js';
import { createUpdater } from './update.js';
import { watchTokens } from './own-alerts.js';
import { createTokenStore } from './token-store.js';
import { createMailer, createNotifier, notifySettings } from './notify.js';
import { createInbox } from './inbox.js';
import { createHeartbeat } from './heartbeat.js';
import { createWeekly, weeklyReport } from './weekly.js';
import { createServerProbe } from './lisekserver.js';
import { createHostMonitor, hostReport, useDiskLimits } from './host.js';
import { createTerminals } from './terminal.js';
import { createPcs } from './pc.js';
import { createPcAccess } from './pc-access.js';
import { createRemotes } from './pc-remote.js';
import { startShell } from './pc-shell.js';
import { createPcFiles, linuxTrash } from './pc-files.js';
import { noteState, recordUptime, serverUp } from './uptime.js';
import { audit } from './db.js';
import { track } from './incidents.js';

/** Why the panel only shows and changes nothing on the machine, GitHub and the computers, or null. @param {import('node:sqlite').DatabaseSync} db */
const offText = (db) => (process.env.PANEL_ACTIONS !== '1' ? 'Akcje są wyłączone. Włącza je administrator (PANEL_ACTIONS=1 w pliku .env).' : getSetting(db, 'actions_locked', false) === true ? 'Wszystkie akcje są zablokowane. Odblokuje je administrator w Ustawieniach.' : null);

/** Another one after every start: the page that waits for a restart sees by it that the panel is back. */
export const RUN = randomBytes(8).toString('hex');

function init() {
	const dataDir = resolve(process.env.DATA_DIR || 'data');
	if (applyPending(dataDir)) console.log('Panel działa teraz na przywróconych danych.');
	const db = openDb(join(dataDir, 'panel.db'));
	// Not when the data stands in a folder that also holds the program: those rights are not the panel's to change.
	const way = relative(dataDir, process.cwd());
	if (way.startsWith('..') || isAbsolute(way)) keepOthersOut(dataDir);
	keepOthersOut('.env');

	const count = /** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM repos').get()).n;
	if (!count) {
		const ins = db.prepare('INSERT INTO repos (full_name, label, kind, pinned, sort, version_file) VALUES (?, ?, ?, ?, ?, ?)');
		for (const r of DEFAULT_REPOS) ins.run(r.full_name, r.label, r.kind, r.pinned, r.sort, r.version_file);
	}

	const tidy = () => {
		try {
			prune(db);
		} catch (e) {
			console.error('[db]', /** @type {Error} */ (e).message);
		}
	};
	tidy();
	setInterval(tidy, 864e5).unref?.();

	const token = process.env.GITHUB_TOKEN?.trim() || undefined;
	const gh = createGitHub({ token, apiUrl: process.env.GITHUB_API_URL || undefined, db });
	const collector = createCollector({ db, gh });
	if (process.env.PANEL_NO_COLLECTOR !== '1') collector.start();
	const mailer = createMailer();
	const notifier = createNotifier({ db, collector, mailer });
	notifier.start();
	const lisek = createServerProbe();
	if (process.env.PANEL_NO_COLLECTOR !== '1') lisek.start();
	const host = createHostMonitor({ db, dataDir, notify: (ev) => notifier.push(ev), onCheck: (m) => track(db, m) });
	const remotes = createRemotes(db, dataDir);
	const pcs = createPcs({ db, remotes, notify: (ev) => notifier.push(ev) });
	if (process.env.PANEL_NO_COLLECTOR !== '1') pcs.start();
	const terminals = createTerminals({ dataDir, config: host.config, audit: (who, action, target, result) => audit(db, who, action, target, result) });
	// The server or its whole machine went up or down: ask the API again now, not at the next look in a few minutes, so the pages agree.
	/** @type {boolean|null} */
	let running = null;
	/** @type {boolean|null} */
	let reachable = null;
	host.subscribe((h) => {
		if (h.ok !== reachable && reachable != null) lisek.check().catch(() => {});
		reachable = h.ok;
		const now = h.ok ? !!h.status?.service?.running : null;
		if (now != null && running != null && now !== running) setTimeout(() => lisek.check().then(() => host.check()).catch(() => {}), now ? 5000 : 0).unref?.();
		running = now ?? running;
	});
	if (process.env.PANEL_NO_COLLECTOR !== '1') host.start();
	// One "is the server up?" sample a minute for the public status page.
	if (process.env.PANEL_NO_COLLECTOR !== '1')
		setInterval(() => {
			const up = serverUp(lisek.get(), host.get());
			if (up != null) {
				recordUptime(db, up);
				noteState(db, up);
			}
		}, 60e3).unref?.();
	const pcAccess = createPcAccess({
		db,
		off: () => offText(db),
		onPublic: (why) => {
			// Who came is not known here: the page and the message say only that the door is open.
			notifier.push([{ kind: 'pc_warn', repo: '', label: 'Panel', title: '🌐 Panel widać z internetu', text: `${why} Terminal, pliki i wyłączanie komputera są zablokowane, dopóki tego nie zamkniesz.`, url: '', level: 'bad' }]);
			pcTerminals.closeAll('panel widać z internetu');
		}
	});
	const pcFiles = createPcFiles({
		dataDir,
		recycle: async (paths) => (pcs.windows ? pcs.find('local')?.run(['recycle'], 300000, Buffer.from(paths.join('\n')).toString('base64')) : linuxTrash(paths))
	});
	const pcTerminals = createTerminals({ dataDir, config: host.config, audit: (who, action, target, result) => audit(db, who, action, target, result), local: { folder: 'terminal-pc', minutes: 120, idleMinutes: 10, start: startShell } });
	const backups = createBackups({ db, dataDir, hostKey: host.config.key });
	if (process.env.PANEL_NO_COLLECTOR !== '1') backups.start();
	let writeToken = process.env.GITHUB_WRITE_TOKEN?.trim() || undefined;
	const tokens = watchTokens({ db, gh, writeToken: () => writeToken, collector, notify: (ev) => notifier.push(ev) });
	const tokenStore = createTokenStore();
	const updater = createUpdater({ dataDir });
	const delayed = createDelayed({ audit: (who, action, target, result) => audit(db, who, action, target, result) });
	if (process.env.PANEL_NO_COLLECTOR !== '1') updater.start();

	useDiskLimits(getSetting(db, 'diskLimits', null));
	const inbox = createInbox({ db, host, off: () => offText(db), notify: (ev) => notifier.push(ev) });
	if (process.env.PANEL_NO_COLLECTOR !== '1') inbox.start();
	const heartbeat = createHeartbeat({ db });
	const weekly = createWeekly({
		db,
		notify: (ev) => notifier.push(ev),
		async build() {
			const h = host.get();
			const files = h.ok && h.status?.rootHelper ? await host.call('db-backups').then((r) => (Array.isArray(r?.files) ? r.files : undefined), () => undefined) : undefined;
			const week = Date.now() - 7 * 864e5;
			return weeklyReport({
				db,
				disks: !h.configured || h.off ? undefined : h.ok ? hostReport(h.status, h).disks : null,
				dbBackup: files && (Math.max(0, ...files.map((/** @type {any} */ f) => (f.mtime || 0) * 1000)) || null),
				panelCopy: backups.list()[0]?.at ?? null,
				releases: (collector.get()?.repos ?? []).flatMap((/** @type {any} */ r) => (r.releases ?? []).filter((/** @type {any} */ x) => !x.draft && !x.helper && Date.parse(x.date) > week).map((/** @type {any} */ x) => ({ label: r.label, tag: x.tag, url: x.url }))),
				tz: notifySettings(db).tz
			});
		}
	});
	if (process.env.PANEL_NO_COLLECTOR !== '1') {
		heartbeat.start();
		weekly.start();
	}

	// First run: no account yet. A one-time code printed in the console protects the
	// account wizard, so nobody else on the network can create the first account.
	/** @type {string|null} */
	let setupCode = null;
	const codeFile = join(dataDir, 'KOD-PIERWSZEGO-URUCHOMIENIA.txt');
	if (!hasUsers(db)) {
		setupCode = process.env.PANEL_SETUP_CODE || randomBytes(5).toString('hex').toUpperCase();
		const msg = `Kod pierwszego uruchomienia panelu: ${setupCode}\nWpisz go na stronie panelu, żeby założyć konto. Ten plik zniknie po założeniu konta.\n`;
		try {
			writeFileSync(codeFile, msg, { mode: 0o600 });
		} catch {}
		console.log('\n' + '='.repeat(60) + '\n  ' + msg.replace(/\n/g, '\n  ') + '='.repeat(60) + '\n');
	}
	if (!token) console.log('Uwaga: brak tokena GitHuba. Panel działa, ale GitHub pozwoli tylko na 60 zapytań na godzinę. Token wkleisz w Ustawienia → GitHub i repozytoria.');

	return {
		db,
		gh,
		collector,
		updater,
		backups,
		tokens,
		notifier,
		heartbeat,
		inbox,
		weekly,
		lisek,
		host,
		pcs,
		remotes,
		pcAccess,
		pcTerminals,
		pcFiles,
		terminals,
		hasMailer: !!mailer,
		dataDir,
		limiter: createLimiter(),
		/** True when the panel may change things: switched on in .env and not locked in Settings. */
		get actionsEnabled() { return !offText(db); },
		delayed,
		/** Read-only from now on, or changes allowed again. @param {boolean} on */
		lockActions(on) {
			setSetting(db, 'actions_locked', on);
			if (!on) return;
			delayed.cancelAll('zablokowano akcje');
			terminals.closeAll('zablokowano akcje');
			pcTerminals.closeAll('zablokowano akcje');
			pcAccess.stop();
		},
		/** Optional separate token with write access (Actions: Read and write). Falls back to GITHUB_TOKEN. */
		get writeToken() { return writeToken; },
		tokenStore,
		/** Save a token in .env and use it at once. Throws with a plain reason. @param {'read'|'write'} which @param {string} value */
		setToken(which, value) {
			tokenStore.save(which, value);
			if (which === 'write') {
				writeToken = value;
				tokens.forget();
			} else gh.setToken(value);
			if (process.env.PANEL_NO_COLLECTOR !== '1') collector.refresh(true).catch(() => {});
		},
		getSetupCode: () => setupCode,
		setupDone() {
			setupCode = null;
			try {
				rmSync(codeFile, { force: true });
			} catch {}
		}
	};
}

/** @param {import('node:sqlite').DatabaseSync} db */
export function hasUsers(db) {
	return /** @type {any} */ (db.prepare('SELECT COUNT(*) AS n FROM users').get()).n > 0;
}

/** What to say when an action is refused because actions are off. */
export const actionsOff = () => offText(app().db) ?? '';

const KEY = Symbol.for('lisekmovie-panel');
/** @returns {ReturnType<typeof init>} */
export function app() {
	const g = /** @type {any} */ (globalThis);
	return (g[KEY] ??= init());
}
