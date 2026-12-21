// "Napraw" in Diagnostyka: each repair is a fixed list of actions the panel already has. plan() says in plain
// words what will happen; run() does it after consent and then looks again whether it helped.
import { app } from './app.js';
import { audit } from './db.js';
import { cleanItems, knownItems, needsCode, scanCleanup } from './cleanup.js';
import { HOST_ACTIONS, LIMITS, cleanupInfo, explainAgent, unitInfo } from './host.js';
import { forgetReads, machineRead } from './machine.js';

/** @typedef {'server-start'|'server-restart'|'db-restart'|'units'|'disk'|'boot'|'update'|'update-lowmem'|'update-stash'} Fix */

const NO_ROOT = 'Wymaga pomocnika administratora. Zainstaluj go raz w folderze panelu: npm run host-setup -- --root';

/** @type {Record<Fix, { label: string, icon: string, time: string, steps: string[], interrupts?: string }>} */
export const FIXES = {
	'server-start': { label: 'Uruchom serwer', icon: 'play', time: 'ok. pół minuty', steps: ['Włączy serwer LisekMovie.', 'Poczeka, aż serwer zacznie odpowiadać.'] },
	'server-restart': { label: 'Uruchom serwer ponownie', icon: 'restart', time: 'ok. pół minuty', steps: ['Wyłączy serwer LisekMovie i włączy go od nowa.', 'Poczeka, aż serwer zacznie odpowiadać.'], interrupts: 'Kto teraz ogląda, zobaczy kilkusekundową przerwę; aplikacje same wznowią odtwarzanie.' },
	'db-restart': { label: 'Uruchom bazę ponownie', icon: 'database', time: 'ok. pół minuty', steps: ['Uruchomi ponownie bazę danych PostgreSQL. Dane zostają nietknięte.', 'Sprawdzi, czy baza przyjmuje połączenia.'], interrupts: 'Bez bazy serwer nie odpowiada na nowe pytania aplikacji. Po chwili wszystko wraca samo.' },
	units: { label: 'Napraw usługi', icon: 'wrench', time: 'do minuty', steps: ['Uruchomi ponownie każdą z tych usług.', 'Sprawdzi, które działają. Jeśli przyczyna błędu dalej istnieje, usługa znowu się wyłączy, ale nic się nie zepsuje.'] },
	disk: { label: 'Zwolnij miejsce', icon: 'trash', time: 'od kilku sekund do kilku minut', steps: ['Usunie tylko zaznaczone rzeczy. Filmów, seriali i muzyki nigdy nie rusza.', 'Zmierzy dysk jeszcze raz.'] },
	boot: { label: 'Usuń stare jądra systemu', icon: 'trash', time: 'ok. minuty', steps: ['Usunie paczki, których system już nie używa, w tym stare jądra. Bieżące i jedno zapasowe zostają.', 'Zmierzy partycję jeszcze raz.'] },
	update: { label: 'Spróbuj zaktualizować jeszcze raz', icon: 'download', time: 'kilkanaście minut, w tle', steps: ['Uruchomi aktualizację serwera od początku. Skrypt sam robi kopię bazy przed zmianami.'], interrupts: HOST_ACTIONS.update.interrupts },
	'update-lowmem': { label: 'Zaktualizuj oszczędnie', icon: 'download', time: 'nawet godzinę, w tle', steps: ['Uruchomi aktualizację na jednym rdzeniu, żeby nie zabrakło pamięci. Skrypt sam robi kopię bazy przed zmianami.'], interrupts: HOST_ACTIONS.update.interrupts },
	'update-stash': { label: 'Odłóż zmiany i zaktualizuj', icon: 'undo', time: 'kilkanaście minut, w tle', steps: ['Odłoży na bok zmiany zrobione ręcznie w kodzie serwera (git stash). Nic nie ginie, da się je przywrócić.', 'Uruchomi aktualizację serwera od początku.'], interrupts: HOST_ACTIONS.update.interrupts }
};

/** @param {string} f @returns {f is Fix} */
export const isFix = (f) => Object.hasOwn(FIXES, f);

/** Why a repair cannot run now, or null. @param {Fix} fix @param {any} s agent status */
export function blocked(fix, s) {
	if (!s) return 'Brak połączenia z maszyną.';
	const root = !!s.rootHelper;
	if (s.update?.state === 'running') return 'Trwa aktualizacja serwera. Poczekaj, aż się skończy.';
	if (fix === 'server-start' || fix === 'server-restart') return root || (fix === 'server-restart' && s.service?.canRestart) ? null : NO_ROOT;
	if (['db-restart', 'units', 'boot'].includes(fix) && !root) return NO_ROOT;
	if (fix.startsWith('update')) {
		const full = Math.max(0, ...(s.disks ?? []).filter((/** @type {any} */ d) => !/^\/boot/.test(d.mount) && d.used + d.avail > 0).map((/** @type {any} */ d) => Math.round((d.used / (d.used + d.avail)) * 100)));
		if (full >= LIMITS.diskBad) return `Dysk jest zajęty w ${full}%: aktualizacja by się nie zbudowała. Najpierw zwolnij miejsce.`;
	}
	return null;
}

/** Failed services this repair may restart: not the server itself (it has its own repair). @param {any} units @param {any} s */
const failedUnits = (units, s) => /** @type {any[]} */ (units?.failed ?? []).filter((u) => u.unit !== s?.service?.name);

/** @param {string} unit */
const unitName = (unit) => {
	const i = unitInfo(unit);
	return i ? `${i} (${unit})` : unit;
};

/** What the repair will do, before consent. @param {Fix} fix */
export async function plan(fix) {
	const { host, actionsEnabled } = app();
	const f = FIXES[fix];
	const s = host.get().status;
	const out = { fix, label: f.label, steps: [...f.steps], time: f.time, interrupts: f.interrupts ?? null, code: false, items: /** @type {any[]} */ ([]), names: /** @type {string[]} */ ([]), blocked: actionsEnabled ? blocked(fix, s) : 'Akcje są wyłączone. Włącza je administrator (PANEL_ACTIONS=1 w pliku .env).' };
	if (out.blocked) return out;
	if (fix === 'units') {
		const u = await machineRead('units');
		if (u.error) return { ...out, blocked: u.error };
		out.names = failedUnits(u, s).map((x) => unitName(x.unit));
		if (!out.names.length) out.blocked = 'Żadna usługa nie ma już błędu.';
	}
	if (fix === 'disk' || fix === 'boot') {
		try {
			const items = await scanCleanup();
			out.items = items
				.map((i) => ({ id: i.id, bytes: i.bytes, code: needsCode([i.id]), ...cleanupInfo(i.id) }))
				.filter((i) => (fix === 'boot' ? i.id === 'autoremove' : i.safe))
				// Docker also removes stopped containers, so it is offered but not ticked.
				.map((i) => ({ ...i, on: i.id !== 'docker' }))
				.sort((a, b) => b.bytes - a.bytes);
		} catch (e) {
			return { ...out, blocked: /** @type {Error} */ (e).message };
		}
		if (!out.items.length) out.blocked = 'Nie ma nic, co można bezpiecznie usunąć jednym kliknięciem. Zobacz Maszyna → Dysk: większe rzeczy wybiera się tam ręcznie.';
	}
	return out;
}

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/** Ask the machine until the answer is good or the time is up. @param {(d: any) => boolean} good */
async function waitDiag(good, ms = 45000) {
	const end = Date.now() + ms;
	for (;;) {
		const d = await machineRead('diag', { timeoutMs: 45000 });
		if (!d.error && good(d)) return true;
		if (Date.now() > end) return false;
		await sleep(3000);
	}
}

const pctOf = (/** @type {any} */ s, /** @type {boolean} */ boot) => {
	const all = (s?.disks ?? []).filter((/** @type {any} */ d) => /^\/boot/.test(d.mount) === boot && d.used + d.avail > 0).map((/** @type {any} */ d) => Math.round((d.used / (d.used + d.avail)) * 100));
	return all.length ? Math.max(...all) : 0;
};

/** @typedef {{ level: 'ok'|'warn'|'bad'|'info', title: string, text: string }} Outcome */

let busy = false;

/**
 * Do the repair and check it. Each action gets its own audit entry, under the same name as when it is
 * started from its own page.
 * @param {Fix} fix @param {string} who @param {{ items?: string[] }} [o]
 * @returns {Promise<Outcome>}
 */
export async function run(fix, who, { items = [] } = {}) {
	if (busy) return { level: 'warn', title: 'Inna naprawa jeszcze trwa', text: 'Poczekaj, aż się skończy, i sprawdź maszynę jeszcze raz.' };
	busy = true;
	try {
		return await steps(fix, who, items);
	} catch (e) {
		return { level: 'bad', title: 'Naprawa się nie udała', text: /** @type {Error} */ (e).message };
	} finally {
		busy = false;
		forgetReads();
		await app().host.check().catch(() => {});
	}
}

/** One agent command with its audit entry; throws with a plain reason. @param {string} who @param {string} cmd @param {string} label @param {string} [target] */
async function act(who, cmd, label, target) {
	const { host, db } = app();
	const t = target ?? (host.config.name || host.config.target);
	/** @type {any} */
	let r;
	try {
		r = await host.call(cmd, 90000);
	} catch (e) {
		audit(db, who, label, t, 'błąd: ' + /** @type {Error} */ (e).message);
		throw e;
	}
	audit(db, who, label, t, r?.ok ? 'ok' : 'odmowa: ' + r?.message);
	if (!r?.ok) throw new Error(explainAgent(r?.message));
}

/** @param {Fix} fix @param {string} who @param {string[]} items @returns {Promise<Outcome>} */
async function steps(fix, who, items) {
	const { host } = app();
	await host.check();
	const before = host.get().status;
	const no = host.get().ok ? blocked(fix, before) : host.get().error;
	if (no) return { level: 'warn', title: 'Teraz nie da się tego naprawić', text: no };

	if (fix === 'server-start' || fix === 'server-restart') {
		await act(who, fix === 'server-start' ? 'server-start' : 'restart', FIXES[fix].label);
		if (await waitDiag((d) => d.http >= 200 && d.http < 300)) return { level: 'ok', title: 'Pomogło: serwer znowu odpowiada', text: 'Aplikacje połączą się same.' };
		return { level: 'bad', title: 'Nie pomogło: serwer dalej nie odpowiada', text: 'Panel uruchomił serwer, ale ten nie odpowiedział w 45 sekund. Zobacz dziennik serwera w Maszyna → Przegląd albo pobierz raport i pokaż go Claude’owi.' };
	}
	if (fix === 'db-restart') {
		await act(who, 'unit-restart postgresql.service', 'Uruchom usługę ponownie', 'postgresql.service');
		if (await waitDiag((d) => d.db === 0, 30000)) return { level: 'ok', title: 'Pomogło: baza danych znowu działa', text: 'Serwer połączy się z nią sam.' };
		return { level: 'bad', title: 'Nie pomogło: baza danych dalej nie odpowiada', text: 'Pobierz raport diagnostyczny i pokaż go Claude’owi albo koledze. Nie przywracaj kopii bazy, dopóki nie wiadomo, co się stało.' };
	}
	if (fix === 'units') {
		const failed = failedUnits(await machineRead('units'), before);
		if (!failed.length) return { level: 'ok', title: 'Żadna usługa nie ma już błędu', text: 'Nie trzeba było nic robić.' };
		for (const u of failed) await act(who, `unit-restart ${u.unit}`, 'Uruchom usługę ponownie', u.unit).catch(() => {});
		await sleep(4000);
		const after = await machineRead('units');
		if (after.error) return { level: 'warn', title: 'Usługi uruchomione, ale wyniku nie udało się sprawdzić', text: after.error };
		const left = failedUnits(after, before).filter((u) => failed.some((x) => x.unit === u.unit));
		if (!left.length) return { level: 'ok', title: `Pomogło: naprawione usługi: ${failed.length}`, text: failed.map((u) => unitName(u.unit)).join(', ') };
		return { level: left.length < failed.length ? 'warn' : 'bad', title: `Dalej z błędem: ${left.length} z ${failed.length}`, text: `${left.map((u) => unitName(u.unit)).join(', ')}. Przyczynę zobaczysz w Maszyna → Usługi.` };
	}
	if (fix === 'disk' || fix === 'boot') {
		const known = knownItems();
		const ids = items.filter((id) => known.has(id) && cleanupInfo(id).safe && (fix === 'disk' || id === 'autoremove'));
		if (!ids.length) return { level: 'warn', title: 'Nic nie zaznaczono', text: 'Nic nie zostało usunięte.' };
		const results = await cleanItems(who, ids);
		await host.check();
		const was = pctOf(before, fix === 'boot'), is = pctOf(host.get().status, fix === 'boot');
		const failed = results.filter((r) => !r.ok);
		const err = failed.length ? ` Nie udało się: ${failed.map((r) => `${r.label} (${r.msg})`).join(', ')}` : '';
		const limit = fix === 'boot' ? LIMITS.disk : LIMITS.diskBad;
		if (failed.length === results.length) return { level: 'bad', title: 'Nie udało się posprzątać', text: err.trim() };
		if (is < limit) return { level: is >= LIMITS.disk ? 'warn' : 'ok', title: `Pomogło: dysk był zajęty w ${was}%, teraz w ${is}%`, text: (is >= LIMITS.disk ? 'Miejsca nadal jest niedużo. Większe rzeczy wybierzesz ręcznie w Maszyna → Dysk.' : 'Miejsca wystarczy.') + err };
		return { level: 'bad', title: `Nie wystarczyło: dysk był zajęty w ${was}%, teraz w ${is}%`, text: 'Resztę trzeba wybrać ręcznie w Maszyna → Dysk: tam widać, co zajmuje najwięcej miejsca.' + err };
	}
	if (fix === 'update-stash') await act(who, 'git-stash', 'Odłóż lokalne zmiany w kodzie serwera (git stash)');
	await act(who, fix === 'update-lowmem' ? 'update-lowmem' : 'update', fix === 'update-lowmem' ? HOST_ACTIONS['update-lowmem'].label : HOST_ACTIONS.update.label);
	return { level: 'info', title: 'Aktualizacja ruszyła', text: 'Trwa w tle i nie trzeba na nią czekać. Czy się udała, zobaczysz w Maszyna → Przegląd i w historii awarii niżej.' };
}
