// What is where in Settings: the sections, the old addresses and what the search finds.
/** Sections of Settings: [id, label, icon, what is there]. */
export const SETTINGS_TABS = [
	['konto', 'Konto i bezpieczeństwo', 'shield', 'Hasło, klucze, urządzenia'],
	['osoby', 'Osoby i role', 'user', 'Kto ma dostęp i co może'],
	['repozytoria', 'GitHub i repozytoria', 'tag', 'Token, lista aplikacji'],
	['filmy', 'Filmy i seriale', 'film', 'Klucz TMDB: plakaty i opisy'],
	['maszyna', 'Maszyna', 'server', 'Połączenie, akcje, terminal'],
	['powiadomienia', 'Powiadomienia', 'bell', 'Kanały, zdarzenia, ciche godziny'],
	['wyglad', 'Wygląd i język', 'eye', 'Tryb, motyw, układ, język'],
	['kopie', 'Kopie i aktualizacja', 'database', 'Kopie panelu, przenoszenie, nowa wersja'],
	['zaawansowane', 'Dziennik i zaawansowane', 'log', 'Zdarzenia, progi, odświeżanie']
];
/** Addresses from before, so old links keep working. @type {Record<string, string>} */
const OLD_TABS = { aktualizacja: 'kopie', dziennik: 'zaawansowane', github: 'repozytoria' };
/** Which section an address or a # means, or null. @param {string|null|undefined} t */
export const settingsTab = (t) => (t && OLD_TABS[t]) || (SETTINGS_TABS.some(([id]) => id === t) ? String(t) : null);
/** @param {string} id */
export const settingsHref = (id) => `/ustawienia?zakladka=${id}`;

/** What the search in Settings finds: [name, address, more words]. @type {[string, string, string][]} */
export const SETTINGS_FIND = [
	['Zmiana hasła', settingsHref('konto'), 'password zmień hasło'],
	['Klucze dostępu (passkey)', settingsHref('konto'), 'windows hello odcisk palca logowanie login'],
	['Kody 2FA z telefonu', settingsHref('konto'), 'authenticator aplikacja totp przenieś nowy telefon phone'],
	['Kody odzyskiwania', settingsHref('konto'), 'recovery kod zgubiony telefon'],
	['Gdzie jesteś zalogowany', settingsHref('konto'), 'sesje wyloguj sessions sign out urządzenia'],
	['Zapamiętane komputery', settingsHref('konto'), 'devices zapomnij'],
	['Wylogowanie po bezczynności', settingsHref('konto'), 'idle czas automatyczne'],
	['Logowanie przez GitHub', settingsHref('konto'), 'oauth'],
	['Osoby i role', settingsHref('osoby'), 'zaproszenie zaproś kolega operator administrator podgląd invite people'],
	['Token GitHuba', settingsHref('repozytoria') + '#github', 'github klucz api limit zapytań'],
	['Obserwowane repozytoria', settingsHref('repozytoria'), 'aplikacje dodaj repo apps'],
	['Klucz TMDB', settingsHref('filmy'), 'plakaty opisy filmy seriale posters themoviedb api key'],
	['Połączenie z maszyną', settingsHref('maszyna'), 'serwer ssh machine server'],
	['Akcje i terminal', settingsHref('maszyna'), 'restart PANEL_ACTIONS actions'],
	['Zablokuj wszystkie akcje', '/ustawienia#blokada', 'tylko odczyt lock read-only'],
	['Discord, e-mail i webhook', settingsHref('powiadomienia'), 'powiadomienia kanał notifications mail'],
	['Historia wiadomości', settingsHref('powiadomienia') + '#historia', 'czy doszło niedostarczone ponów wysyłkę delivery history retry'],
	['Ciche godziny', settingsHref('powiadomienia'), 'noc cisza quiet hours'],
	['Język', settingsHref('wyglad'), 'polski angielski english language'],
	['Motyw: jasny albo ciemny', settingsHref('wyglad'), 'dark light theme kolory'],
	['Tryb prosty albo zaawansowany', settingsHref('wyglad'), 'mode simple advanced'],
	['Gęstość widoku', settingsHref('wyglad'), 'układ wygląd gęstość density'],
	['Kopie panelu', settingsHref('kopie'), 'backup przywróć przenieś na inny komputer eksport restore move'],
	['Aktualizacja panelu', settingsHref('kopie') + '#aktualizacja', 'nowa wersja update version'],
	['Jak często panel sprawdza GitHuba', settingsHref('zaawansowane'), 'odświeżanie progi sekundy refresh'],
	['Dziennik zdarzeń', '/dziennik', 'audyt kto co kiedy log historia audit']
];
