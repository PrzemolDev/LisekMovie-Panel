import { invalidateAll } from '$app/navigation';

/**
 * Save a view preference (mode, theme, density, language, look) in a cookie and apply it at once, without a reload.
 * @param {{ mode?: string, theme?: string, density?: string, lang?: string, look?: string }} pref
 * @param {{ mode: string, density: string }} now the current values, for the ones not being changed
 */
export async function setPref(pref, now) {
	await fetch('/api/mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pref) });
	if (pref.theme) document.documentElement.dataset.theme = pref.theme;
	await invalidateAll();
	if (pref.density || pref.mode) document.documentElement.dataset.density = (pref.mode ?? now.mode) === 'advanced' ? (pref.density ?? now.density) : 'comfortable';
}

/** What advanced mode adds over simple mode, page by page. Shown in Settings and Help. */
export const ADVANCED_ADDS = [
	['Wszędzie', 'przełącznik gęstości (zwarta: więcej wierszy na ekranie) i limit zapytań do GitHuba na górnym pasku.'],
	['Przegląd', 'na kartach aplikacji paski ostatnich uruchomień każdego testu (kliknij pasek, żeby zobaczyć szczegóły).'],
	['Testy (CI)', 'kolumny gałąź / tag, kto lub co uruchomiło testy i czas czekania w kolejce, skrót zmiany (SHA), statystyki rozwinięte od razu.'],
	['Szczegóły uruchomienia', 'pominięte zadania, skrót zmiany i nazwa maszyny GitHuba przy każdym zadaniu.'],
	['Aplikacja', 'kroki każdego testu, ścieżki plików workflow, błędy odczytu z GitHuba.'],
	['Wersje i wydania', 'liczba zmienionych plików w porównaniu wersji i początek sumy kontrolnej (SHA-256) przy każdym pliku.'],
	['Serwer', 'wersja API serwera i aplikacji, techniczne nazwy funkcji serwera.'],
	['Zdrowie', 'ocena „Community profile” liczona przez GitHuba.'],
	['Maszyna', 'obciążenie procesora (1/5/15 min), szczegóły usługi serwera (systemd, PID), wersja kodu z SHA, „Zaktualizuj oszczędnie”, wszystkie karty sieciowe, BIOS, tryb procesora, PID programów, pełny log błędnej aktualizacji i usług, identyfikatory pozycji sprzątania; zakładka Terminal (tylko administrator, jeśli włączony).'],
	['Ustawienia', 'webhook dla innych programów z podpisem HMAC.']
];

/** Sub-tabs of Settings in the modern look: [id, label, icon]. */
export const SETTINGS_TABS = [
	['wyglad', 'Wygląd', 'eye'],
	['repozytoria', 'Repozytoria', 'folder'],
	['powiadomienia', 'Powiadomienia', 'bell'],
	['osoby', 'Osoby i role', 'user'],
	['konto', 'Konto', 'key'],
	['kopie', 'Kopie', 'database'],
	['aktualizacja', 'Aktualizacja', 'refresh'],
	['dziennik', 'Dziennik', 'log']
];
