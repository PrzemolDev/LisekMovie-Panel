// Scheduled machine tasks: names, plain words and the "when" format the root helper accepts
// ("daily@04:00" or "mon+thu@03:30"). Shared by the page and the server.

export const TASKS = /** @type {const} */ ([
	{ name: 'db-backup', label: 'Kopia bazy danych', text: 'Kopia filmów, kont i postępów oglądania (bez samych plików filmów). Skrypt trzyma 5 najnowszych.', interrupts: false, suggest: 'daily@04:00' },
	{ name: 'machine-backup', label: 'Kopia ustawień maszyny', text: 'Ustawienia serwera, kopia bazy i ustawienia systemu w jednym pliku, w folderze wybranym ostatnio w Maszyna → System (np. dysk USB). Zostaje 10 najnowszych.', interrupts: false, suggest: 'sun@04:15' },
	{ name: 'apt-security', label: 'Łatki bezpieczeństwa systemu', text: 'Instaluje tylko aktualizacje bezpieczeństwa. Serwer zwykle działa dalej bez przerwy.', interrupts: false, suggest: 'daily@05:00' },
	{ name: 'cleanup', label: 'Sprzątanie', text: 'Czyści stare logi systemu (zostaje 200 MB) i pobrane paczki instalacyjne. Nie rusza filmów ani danych.', interrupts: false, suggest: 'sun@05:30' },
	{ name: 'server-restart', label: 'Ponowne uruchomienie serwera', text: 'Serwer LisekMovie uruchamia się od nowa (kilka sekund). Czeka, aż nikt nie ogląda, najdłużej 2 godziny.', interrupts: true, suggest: 'mon@04:30' },
	{ name: 'server-update', label: 'Aktualizacja serwera', text: 'Jeśli jest nowa wersja serwera, instaluje ją tym sposobem, jakim serwer jest postawiony (najpierw kopia bazy). Czeka, aż nikt nie ogląda, najdłużej 2 godziny.', interrupts: true, suggest: 'wed@03:00' }
]);

export const DAYS = /** @type {const} */ ([['mon', 'pon'], ['tue', 'wt'], ['wed', 'śr'], ['thu', 'czw'], ['fri', 'pt'], ['sat', 'sob'], ['sun', 'ndz']]);

/** @param {string} spec */
export const specOk = (spec) => /^(daily|(mon|tue|wed|thu|fri|sat|sun)(\+(mon|tue|wed|thu|fri|sat|sun)){0,6})@([01][0-9]|2[0-3]):[0-5][0-9]$/.test(spec);

/** "mon+thu@03:30" -> "pon, czw o 03:30". @param {string} spec */
export function specText(spec) {
	if (!spec) return '';
	const [d, t] = spec.split('@');
	if (d === 'daily') return `codziennie o ${t}`;
	const names = Object.fromEntries(DAYS);
	return `${d.split('+').map((x) => names[/** @type {keyof typeof names} */ (x)] ?? x).join(', ')} o ${t}`;
}

/** days (array of mon..sun, empty = daily) + "HH:MM" -> spec. @param {string[]} days @param {string} time */
export function makeSpec(days, time) {
	const order = DAYS.map(([d]) => d);
	const ds = [...new Set(days)].filter((d) => order.includes(/** @type {any} */ (d))).sort((a, b) => order.indexOf(/** @type {any} */ (a)) - order.indexOf(/** @type {any} */ (b)));
	return `${ds.length === 0 || ds.length === 7 ? 'daily' : ds.join('+')}@${time}`;
}
