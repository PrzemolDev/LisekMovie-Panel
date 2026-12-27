import { app } from '#lib/server/app.js';
import { LIMITS, hostReport } from '#lib/server/host.js';
import { ownAlerts } from '#lib/server/own-alerts.js';
import { summary } from '#lib/server/analyze.js';
import { collectRuns, dailyRuns, windowStats } from '#lib/server/runs.js';
import { bytes } from '#lib/format.js';

const mins = (/** @type {number|null} */ m) => (m == null ? '—' : m >= 1 ? `${Math.floor(m)} min ${Math.round((m % 1) * 60)} s` : `${Math.round(m * 60)} s`);

/** The four numbers at the top of the overview, each with a trend and a plain-language note.
 * `chart` is the same history with dates, for the big chart. */
function cards(/** @type {any} */ snap, /** @type {any} */ lisek, /** @type {any} */ host) {
	const daily = dailyRuns(collectRuns(snap), 14);
	const w = windowStats(daily, 7);
	const out = [];
	const dr = w.now.rate != null && w.before.rate != null ? w.now.rate - w.before.rate : null;
	out.push({
		id: 'rate', icon: 'ci', chart: { unit: 'pct', points: daily.map((d) => ({ t: d.t, v: d.rate })) },
		label: 'Udane testy (7 dni)', value: w.now.rate == null ? '—' : `${w.now.rate}%`, href: '/ci',
		help: 'Jaka część automatycznych testów z ostatnich 7 dni przeszła. Anulowane nie są liczone.',
		spark: daily.map((d) => d.rate), tone: 'ok',
		delta: dr == null ? null : { text: `${dr > 0 ? '+' : dr < 0 ? '−' : '±'}${Math.abs(dr)} pkt`, good: dr >= 0 }, note: dr == null ? `${w.now.runs} uruchomień` : 'od poprzednich 7 dni'
	});
	const da = w.now.avg != null && w.before.avg != null ? w.now.avg - w.before.avg : null;
	out.push({
		id: 'time', icon: 'clock', chart: { unit: 'min', points: daily.map((d) => ({ t: d.t, v: d.avg })) },
		label: 'Średni czas testów', value: mins(w.now.avg), href: '/ci',
		help: 'Ile średnio trwa jedno udane uruchomienie testów w ostatnich 7 dniach.',
		spark: daily.map((d) => d.avg), tone: 'gold',
		delta: da == null || Math.abs(da) < 0.1 ? null : { text: `${da > 0 ? '+' : '−'}${mins(Math.abs(da))}`, good: da < 0 }, note: da == null ? '' : da < 0 ? 'szybciej niż tydzień wcześniej' : 'wolniej niż tydzień wcześniej'
	});
	if (lisek.configured) {
		out.push({
			id: 'server', icon: 'server',
			label: 'Serwer LisekMovie', value: lisek.ok ? 'Działa' : 'Brak połączenia', href: '/zgodnosc', tone: lisek.ok ? 'ok' : 'bad', level: lisek.ok ? 'ok' : 'bad',
			help: 'Czy serwer LisekMovie odpowiada. Panel pyta go co kilka minut.',
			note: lisek.ok ? (lisek.version ? `wersja ${lisek.version}` : 'odpowiada') : lisek.error ?? ''
		});
	}
	const h = host.get();
	if (h.configured && h.status) {
		const r = hostReport(h.status, h);
		const full = [...r.disks].sort((a, b) => b.pct - a.pct)[0];
		if (full) {
			const hist = host.history().filter((/** @type {any} */ p) => p.diskMount === full.mount && p.diskUsed != null);
			const day = hist.find((/** @type {any} */ p) => p.t >= Date.now() - 86400000);
			const diff = day ? full.used - day.diskUsed : null;
			out.push({
				id: 'disk', icon: 'disk',
				chart: { unit: 'bytes', points: hist.filter((/** @type {any} */ _, /** @type {number} */ i) => i % 10 === 0).map((/** @type {any} */ p) => ({ t: p.t, v: full.used + full.avail - p.diskUsed })) },
				label: 'Wolne miejsce na maszynie', value: bytes(full.avail), href: '/maszyna/dysk', tone: full.pct >= LIMITS.diskBad ? 'bad' : full.pct >= LIMITS.disk ? 'warn' : 'ok', level: full.pct >= LIMITS.diskBad ? 'bad' : full.pct >= LIMITS.disk ? 'warn' : 'ok',
				help: 'Ile miejsca zostało na najbardziej zajętym dysku maszyny serwera.',
				spark: hist.filter((/** @type {any} */ _, /** @type {number} */ i) => i % 10 === 0).map((/** @type {any} */ p) => -(p.diskUsed)),
				delta: diff == null || Math.abs(diff) < 1e8 ? null : { text: `${diff > 0 ? '−' : '+'}${bytes(Math.abs(diff))}`, good: diff < 0 }, note: diff == null ? `zajęte ${full.pct}%` : 'od wczoraj'
			});
		}
	}
	return out;
}

const rank = (/** @type {any} */ a) => (a.level === 'bad' ? 0 : a.level === 'warn' ? 1 : 2);

export function load({ depends }) {
	depends('app:host');
	const { collector, lisek, host } = app();
	const s = collector.get();
	// The machine's problems belong to the same list, so this page and the bell say the same.
	const h = host.get();
	const machine = !h.configured || (!h.checkedAt && !h.error) ? [] : hostReport(h.status, h).items.filter((i) => i.level === 'bad' || i.level === 'warn').map((i) => ({ kind: 'machine', repo: '', label: 'Maszyna', next: '', level: i.level, title: i.title, text: i.text, href: i.href ?? '/maszyna' }));
	const own = s.ready ? ownAlerts(app()) : [];
	const attention = [...(s.attention ?? []), ...machine, ...own].sort((a, b) => rank(a) - rank(b));
	return {
		cards: s.ready ? cards(s, lisek.get(), host) : [],
		ready: s.ready,
		summary: s.summary && machine.length + own.length ? summary(attention, s.tests) : s.summary,
		attention,
		repos: s.repos.map((/** @type {any} */ r) => ({
			full_name: r.full_name, label: r.label, kind: r.kind, kindName: r.kindName, icon: r.icon, what: r.what, pinned: r.pinned,
			error: r.error ?? null, ci: r.ci, url: r.info?.url, pushed: r.info?.pushed, branch: r.info?.branch,
			release: r.release ? { tag: r.release.tag, date: r.release.date, url: r.release.url, pre: r.release.pre, files: r.release.assets.length } : null,
			versions: r.versions, ahead: r.ahead ?? 0,
			workflows: (r.workflows ?? []).filter((/** @type {any} */ w) => w.counted).map((/** @type {any} */ w) => ({ name: w.name, history: w.history.map((/** @type {any} */ x) => ({ id: x.id, status: x.status, conclusion: x.conclusion, url: x.url, title: x.title, created: x.created, sha: x.sha })) }))
		})),
		events: s.events.slice(0, 200)
	};
}
