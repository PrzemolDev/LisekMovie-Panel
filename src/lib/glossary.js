// Plain-language explanations used across the panel: glossary, FAQ, and what workflows and jobs do.

export const GLOSSARY = [
	['Repozytorium (repo)', 'Folder z kodem jednego programu na GitHubie, razem z całą historią zmian.', 'LisekMovie-Desktop to repo programu na komputer, a LisekMovie-plugin-tmdb to repo pluginu TMDB.'],
	['GitHub', 'Strona internetowa, na której trzymamy kod, testy i gotowe wersje do pobrania.', 'Organizacja LisekMovieApp na GitHubie ma 14 repozytoriów.'],
	['Commit (zmiana)', 'Jedna zapisana zmiana w kodzie, z krótkim opisem i autorem. Ma skrót z 7 znaków.', '„Less copying for artwork and video frames” (aefa0e1) w Desktop.'],
	['Branch (gałąź)', 'Osobna linia zmian w kodzie. Główna gałąź nazywa się main: tam trafia to, co gotowe.', 'Wszystkie zmiany w LisekMovie idą prosto na main.'],
	['main', 'Główna gałąź kodu, czyli aktualna wersja robocza.', 'Panel ocenia testy właśnie na main.'],
	['Tag', 'Etykieta z numerem wersji przypięta do konkretnej zmiany. Wysłanie tagu zwykle uruchamia budowanie wydania.', 'Tag v0.4.4 w Desktop zbudował 13 plików do pobrania.'],
	['Release (wydanie)', 'Strona na GitHubie z opisem wersji i plikami do pobrania dla ludzi.', 'Desktop v0.4.4: instalatory na Windows, Linux i macOS.'],
	['Pre-release (wersja testowa)', 'Wydanie oznaczone jako testowe. Może mieć błędy; służy do sprawdzenia przed pełnym wydaniem.', 'Wersje z „-beta” w nazwie, np. serwer 1.0.0-beta.'],
	['Draft (szkic wydania)', 'Wydanie przygotowane, ale jeszcze nieopublikowane. Ludzie go nie widzą.', 'Szkic powstaje np. gdy ktoś zacznie pisać notatki i nie kliknie „Publish”.'],
	['Semver (numer wersji)', 'Numer w formie GŁÓWNA.ŚREDNIA.POPRAWKA. Poprawki podnoszą ostatnią cyfrę, nowe funkcje środkową, zmiany psujące zgodność pierwszą.', 'Z 0.4.4 na 0.4.5 to poprawki, na 0.5.0 to nowe funkcje.'],
	['CI (testy automatyczne)', 'Automat GitHuba (GitHub Actions), który po każdej zmianie sam buduje program i sprawdza kod. Zielone znaczy, że wszystko przeszło.', 'Po każdej zmianie w Desktop CI buduje go na Windows, Linux i macOS.'],
	['Workflow', 'Jeden przepis na automatyczne zadania, np. „CI” (testy) albo „Release” (wydanie).', 'Android ma workflow CI, Release i Sync release notes.'],
	['Run (uruchomienie)', 'Jedno wykonanie workflow, np. po konkretnej zmianie.', '„CI” uruchomione po zmianie aefa0e1.'],
	['Job', 'Część uruchomienia, wykonywana na osobnej maszynie. Joby lecą równolegle.', 'W Desktop osobne joby budują wersję na Windows, Linux i macOS.'],
	['Krok (step)', 'Pojedyncza czynność w jobie.', '„Run cargo clippy” to krok sprawdzania kodu Rust.'],
	['Runner (maszyna)', 'Komputer GitHuba, na którym wykonuje się job. Czasem brakuje wolnych, szczególnie macOS ARM.', 'Job macOS ARM czeka w kolejce, bo GitHub nie ma wolnej maszyny.'],
	['Anulowanie przez GitHuba', 'Job zatrzymany, bo GitHub nie dał maszyny albo przyszła nowsza zmiana. To nie jest błąd w programie.', 'Anulowane joby macOS ARM w Desktop.'],
	['Artefakt', 'Plik zbudowany przez CI i przechowywany przez kilka dni, np. wersja do testów. Nie jest jeszcze wydaniem.', 'Plik APK zbudowany przez CI Androida do sprawdzenia przed wydaniem.'],
	['Re-run (ponów)', 'Uruchomienie tych samych testów jeszcze raz, na tym samym kodzie. Niczego nie psuje.', 'Gdy job padł przez chwilowy problem sieci, ponowienie zwykle pomaga.'],
	['Pull request (PR)', 'Propozycja zmian, która czeka na sprawdzenie przed dodaniem do main.', 'U nas zwykle zero, bo zmiany idą prosto na main.'],
	['Issue (zgłoszenie)', 'Zapisany problem albo pomysł na GitHubie.', '„Napisy nie działają w MKV” jako zgłoszenie w repo Desktop.'],
	['Token', 'Hasło dla programów, z ograniczonymi uprawnieniami. Panel używa go do czytania danych z GitHuba.', 'Token panelu leży tylko w pliku .env na serwerze panelu.'],
	['Limit zapytań (rate limit)', 'GitHub pozwala zadać tylko określoną liczbę pytań na godzinę. Panel pyta tylko o zmiany, więc zużywa mało.', 'Z tokenem: 5000 pytań na godzinę.'],
	['Clippy / lint / fmt', 'Automatyczni „recenzenci” kodu. Gdy są czerwoni, program zwykle działa, ale kod trzeba poprawić.', 'Clippy znalazł ostrzeżenie w Desktop.'],
	['Plugin', 'Dodatek do serwera LisekMovie, który pobiera opisy i plakaty z jednego serwisu.', 'LisekMovie-plugin-anilist pobiera dane o anime z AniList.'],
	['Dependabot', 'Automat GitHuba, który ostrzega o znanych dziurach w bibliotekach używanych przez program.', 'Alert o starej wersji biblioteki w serwerze.']
];

export const FAQ = [
	['Na górze jest czerwono. Co robić?', 'Przeczytaj listę „Wymaga uwagi”: przy każdej rzeczy jest opis prostymi słowami i podpowiedź. Jeśli to błąd w kodzie, pokaż go Claude’owi albo programiście. Jeśli to problem z siecią GitHuba, wystarczy ponowić testy.'],
	['Job macOS ARM jest anulowany. Czy program jest zepsuty?', 'Nie. GitHub czasem nie ma wolnych maszyn macOS ARM i anuluje takie joby. Panel oznacza to jako „uwaga, ale to nie błąd w programie”. Wystarczy uruchomić ponownie nieudane joby.'],
	['Co znaczy „5 zmian czeka na wydanie”?', 'Od ostatniego wydania do kodu trafiło 5 zmian. Ludzie dostaną je dopiero w następnej wersji.'],
	['Kiedy wydać nową wersję?', 'Gdy testy są zielone i jest kilka zmian albo ważna poprawka. Panel podpowiada, kiedy może być pora, i jaki numer powinna mieć nowa wersja.'],
	['Repo pokazuje „uśpione”. Czy to problem?', 'Nie. To tylko przypomnienie, że dawno nic tam się nie zmieniło. Pluginy często tak mają, bo po prostu działają.'],
	['Co to jest „Limit GitHuba”?', 'GitHub pozwala panelowi zadać tylko określoną liczbę pytań na godzinę. Panel zapamiętuje odpowiedzi, więc zwykle zużywa bardzo mało. Gdy limit się skończy, panel pokazuje ostatnie znane dane.'],
	['Czy coś tu może zepsuć program?', 'Nie. Panel tylko czyta dane z GitHuba. Przyciski akcji (ponów, anuluj) są wyłączone, dopóki administrator ich nie włączy, i zawsze pytają o potwierdzenie.'],
	['Jak otworzyć terminal albo pliki mojego laptopa?', 'Laptopa z panelem nie trzeba podłączać. Wejdź w Komputer → twój komputer → Bezpieczeństwo i kliknij „Włącz sterowanie”. Panel poprosi o klucz dostępu albo kod 2FA. Dostęp zamyka się sam po 15 minutach bez używania.'],
	['Jak dodać drugi komputer?', 'Wejdź w Komputer → Podłącz komputer, skopiuj komendę i wklej ją na tamtym komputerze w PowerShell uruchomionym jako administrator. Potem wklej w panelu kod, który się pojawi. W zakładce Bezpieczeństwo jest też komenda, która wszystko odinstaluje.'],
	['Czy mogę otwierać panel spoza domu?', 'Tak, przez VPN (WireGuard). Nie przekierowuj portu na routerze i nie używaj tuneli typu ngrok. Gdy panel zauważy wejście z internetu, zablokuje terminal, pliki i wyłączanie komputera.'],
	['Zgubiłem telefon z kodami 2FA', 'Zaloguj się jednym z kodów odzyskiwania, które zapisałeś przy zakładaniu konta. Każdy działa raz. Potem w Ustawieniach ustaw 2FA na nowym telefonie.']
];

/** What a workflow is for, by its name. @param {string} n */
export function WORKFLOW_HELP(n) {
	if (/^ci$|test|check|build$/i.test(n)) return 'Główne testy: po każdej zmianie budują program i sprawdzają kod. To od nich zależy, czy aplikacja jest „zielona”.';
	if (/release|publish|deploy/i.test(n) && !/notes/i.test(n)) return 'Budowanie i publikacja wydania. Uruchamia się po wysłaniu tagu z numerem wersji.';
	if (/notes/i.test(n)) return 'Kopiuje opisy wydań z kodu na stronę wydań na GitHubie.';
	if (/libmpv/i.test(n)) return 'Buduje odtwarzacz wideo (libmpv) dla Linuxa i macOS. Uruchamiany rzadko, ręcznie.';
	if (/mirror|deps|dependenc/i.test(n)) return 'Kopia zapasowa bibliotek, uruchamiana ręcznie.';
	if (/codeql|security|audit/i.test(n)) return 'Sprawdzanie bezpieczeństwa kodu.';
	if (/pages|docs/i.test(n)) return 'Publikowanie dokumentacji.';
	return `Workflow „${n}”: zestaw automatycznych zadań w tym repozytorium.`;
}

/** What a job does, by its name (e.g. "package (windows-x64)"). @param {string} n */
export function JOB_HELP(n) {
	const os = /windows|win/i.test(n) ? 'Windows' : /mac|darwin/i.test(n) ? 'macOS' : /linux|ubuntu/i.test(n) ? 'Linux' : /android/i.test(n) ? 'Android' : /ios|iphone/i.test(n) ? 'iPhone' : '';
	const arm = /arm|aarch64/i.test(n) ? ' ARM' : /x86_64|x64|amd64/i.test(n) ? ' x64' : '';
	const where = os ? ` na ${os}${arm}` : '';
	if (/fmt|clippy|lint/i.test(n)) return 'Sprawdza, czy kod jest porządnie napisany (automatyczny recenzent).';
	if (/test/i.test(n)) return `Uruchamia automatyczne testy${where}.`;
	if (/package|bundle|dmg|msi|appimage|deb/i.test(n)) return `Pakuje program w plik do instalacji${where}.`;
	if (/release|publish|upload/i.test(n)) return 'Publikuje gotowe pliki jako wydanie na GitHubie.';
	if (/build|compile|assemble/i.test(n)) return `Buduje (kompiluje) program${where}.`;
	return where ? `Zadanie${where}.` : 'Część tego uruchomienia.';
}
