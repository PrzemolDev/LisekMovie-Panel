// Starting repo list and settings. Everything here can be changed later in Ustawienia
// (stored in the database), so nothing about the repos is hard-coded in the panel itself.

const PLUGINS = ['tmdb', 'thetvdb', 'imdb', 'anidb', 'imvdb', 'audiodb', 'vgmdb', 'omdb', 'anilist', 'anisearch'];

export const DEFAULT_REPOS = [
	{ full_name: 'LisekMovieApp/LisekMovie-app', label: 'Serwer', kind: 'server', pinned: 1 },
	{ full_name: 'LisekMovieApp/LisekMovie-Desktop', label: 'Desktop', kind: 'desktop', pinned: 1 },
	{ full_name: 'LisekMovieApp/LisekMovie-Android', label: 'Android / TV', kind: 'android', pinned: 1 },
	{ full_name: 'LisekMovieApp/LisekMovie-iOS', label: 'iOS', kind: 'ios', pinned: 1 },
	...PLUGINS.map((p) => ({
		full_name: `LisekMovieApp/LisekMovie-plugin-${p}`,
		label: `Plugin ${p}`,
		kind: 'plugin',
		pinned: 0
	}))
].map((r, i) => ({ version_file: null, sort: i, ...r }));

export const DEFAULT_SETTINGS = {
	/** Seconds between GitHub checks when nothing is running. */
	pollSeconds: 60,
	/** Seconds between checks while some CI run is in progress. */
	pollBusySeconds: 20,
	/** A repo with no new commits for this many days is shown as "uśpione" (a gentle note). */
	dormantDays: 30,
	/** This many unreleased commits, or this many days since the last release with any, suggests a release. */
	releaseHintCommits: 10,
	releaseHintDays: 14,
	/** A job waiting this long for a GitHub machine counts as "stuck in the queue". */
	queueStuckMinutes: 15
};

export const KINDS = {
	server: { name: 'serwer', icon: 'server', what: 'Serwer LisekMovie: trzyma filmy, muzykę i konta, a klienci się z nim łączą.' },
	desktop: { name: 'program na komputer', icon: 'desktop', what: 'Program na Windows, Linux i macOS do oglądania z serwera LisekMovie.' },
	android: { name: 'aplikacja Android', icon: 'phone', what: 'Aplikacja na telefony z Androidem i na Android TV.' },
	ios: { name: 'aplikacja iPhone', icon: 'apple', what: 'Aplikacja na iPhone i iPad.' },
	plugin: { name: 'plugin', icon: 'puzzle', what: 'Dodatek do serwera, który pobiera opisy, plakaty i oceny z jednego serwisu (np. TMDB).' },
	other: { name: 'repozytorium', icon: 'box', what: 'Inne repozytorium.' }
};
