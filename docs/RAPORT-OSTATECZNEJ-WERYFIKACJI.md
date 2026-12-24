# Raport z ostatecznej weryfikacji panelu LisekMovie

> Bezpieczeństwo, konto i Ustawienia opisuje osobno [RAPORT-BEZPIECZENSTWA-I-KONTA.md](RAPORT-BEZPIECZENSTWA-I-KONTA.md).
>
> **Stan na 24 grudnia 2026:** raport opisuje panel z 23 grudnia. Od tego czasu są już: codzienne kopie panelu z przywracaniem i przenoszeniem (W8), przypomnienie o wygasaniu tokena, równe karty w Przeglądzie i wydanie v1.2.0 (W9). Klasyczny widok usunięto. Token GitHuba wkleja się w kreatorze albo w Ustawieniach (część W7). Nadal otwarty: serwer w Dockerze (W6).

| | |
|---|---|
| Sprawdzony commit | `94ebb78` (najnowszy `main`), potem poprawki z tej weryfikacji na gałęzi `claude/project-thread-g355k1` |
| Wersja panelu | 1.2.0 |
| Data | 23 grudnia 2026 |
| Środowisko | (1) laptop z Windows i Node.js 24, osobny folder testowy; (2) Linux w chmurze; (3) kontener Ubuntu 24.04 z prawdziwym serwerem LisekMovie 1.1.0-beta zbudowanym ze źródeł, udający nową maszynę; (4) czysty kontener Ubuntu 24.04 bez Node.js i Gita; (5) wersja na serwer: Docker Compose i Caddy z HTTPS. GitHub: odczyt prawdziwy, zapisy tylko na atrapie |

**Jak czytać statusy.** *Działa*, *działa częściowo*, *nie działa*, *nie przetestowano*. Rodzaj dowodu:

- **Z** (zweryfikowane): wykonane i zobaczone w działającym panelu albo w programie.
- **T** (test automatyczny): sprawdza to test z repozytorium, uruchomiony podczas tej weryfikacji.
- **W** (wnioskowane): tylko z czytania kodu.
- **N** (niezweryfikowane).

## 1. Werdykty

| Obszar | Werdykt | Dlaczego |
|---|---|---|
| Codzienne korzystanie z panelu | **gotowy** (po scaleniu tych poprawek) | Wszystkie strony, logowanie, role i ustawienia działają. Najgorszy błąd, Diagnostyka odświeżająca się bez końca, jest naprawiony. |
| Instalacja na nowej maszynie | **gotowy po poprawkach** | Instalacja działa od zera, ale to nadal 10 ręcznych kroków, w tym komenda `git clone` i wklejanie tokena do pliku `.env`. |
| Wydania na GitHubie | **gotowy po poprawkach** | Zwykłe wydanie (lista kontrolna, tag, budowanie przez GitHuba) działa i jest dobrze zabezpieczone. Brakuje szkiców, edycji notatek, wersji próbnych (prerelease), wycofania i samego panelu na liście. |
| Zarządzanie maszyną | **gotowy po poprawkach** | Przy serwerze zainstalowanym ze źródeł działa wszystko, co dało się bezpiecznie sprawdzić. Przy instalacji w Dockerze, którą instalator serwera poleca domyślnie, działa tylko część. |
| Zastąpienie `/admin` serwera | **niegotowy** | Zakładki Administrator nie ma. Panel czyta z serwera tylko stan, wersję, listę funkcji i statystyki. |

## 2. Wszystkie funkcje

Role: **P** podgląd, **O** operator, **A** administrator. Uprawnienie sprawdza **serwer panelu**, nie tylko wygląd strony: 91 prób wykonania akcji z za niską rolą skończyło się odmową i wpisem w dzienniku. Akcja, której nie ma na liście ról, wymaga administratora. „Podgląd” widzi wszystkie strony, także dziennik zdarzeń.

### Logowanie i konta

| Funkcja | Kto | Co zmienia | Status | Dowód |
|---|---|---|---|---|
| Kreator pierwszego uruchomienia (kod z konsoli, hasło, telefon, kody odzyskiwania) | pierwsza osoba | baza panelu | działa | Z: Linux i Docker z HTTPS |
| Logowanie hasłem i kodem z telefonu (2FA) | każdy | sesja | działa | Z, T |
| Klucz dostępu (passkey: logowanie odciskiem palca, twarzą albo telefonem) | każdy | baza panelu | działa | Z, T w przeglądarce z wirtualnym kluczem; prawdziwe Windows Hello: N |
| Kody odzyskiwania, nowe kody | każdy | baza panelu | działa | Z: kod działa jeden raz |
| Zaproszenie linkiem i kodem QR | A | baza panelu | działa | Z, T |
| Zapamiętanie komputera na 30 dni, „Zapomnij” | każdy | baza panelu | działa | Z, T; upływ 30 dni: T |
| Wylogowanie, wygaśnięcie sesji | każdy | sesja | działa | Z: przeterminowana sesja wraca do logowania |
| Limit prób | - | - | działa | Z: po 5 złych próbach blokada na 15 minut |
| Role: nadanie, zmiana, usunięcie osoby | A + 2FA | baza panelu | działa | Z: usunięta osoba traci dostęp od razu |
| Zmiana hasła | każdy | baza panelu | działa | Z; hasło ze spacją na końcu psuło logowanie, naprawione |
| Logowanie przez GitHub | każdy | baza panelu | nie przetestowano | N: wymaga aplikacji OAuth |

### Aplikacje i GitHub

| Funkcja | Kto | Co zmienia | Status | Dowód |
|---|---|---|---|---|
| Przegląd, lista „Do zrobienia”, wykresy | P | - | działa | Z: 14 z 14 repozytoriów organizacji na liście |
| Testy (CI: automatyczne sprawdzanie kodu na GitHubie): lista, filtry, statystyki, przyczyny błędów | P | - | działa | Z, T |
| Strona uruchomienia, „Skopiuj dla Claude'a” | P | - | działa | Z, T |
| Powtórz nieudane, powtórz wszystko | O | GitHub | działa | Z na atrapie GitHuba |
| Przerwij trwające testy | O | GitHub | nie przetestowano | W: brak trwającego uruchomienia w danych testowych |
| Uruchom workflow ręcznie | O | GitHub | działa | Z na atrapie |
| Wersje: kod, README, tag, wydanie i wykrywanie rozjazdu | P | - | działa | Z, T |
| Lista kontrolna „Gotowe do wydania?” | P | - | działa | Z, T |
| Wydanie wersji (utworzenie tagu) | A | GitHub | działa | Z na atrapie: właściwy tag i commit, potwierdzenie, wpis w dzienniku |
| Porównanie dwóch wersji, pliki, sumy SHA-256, liczba pobrań | P | - | działa | Z |
| Aktywność: commity, otwarte PR-y i zgłoszenia | P | - | działa | Z |
| Lista gałęzi | - | - | **nie ma** | panel pokazuje gałąź tylko przy uruchomieniach testów |
| Zdrowie repozytoriów, alerty Dependabot | P | - | działa | Z |

### Serwer LisekMovie

| Funkcja | Kto | Co zmienia | Status | Dowód |
|---|---|---|---|---|
| Stan, wersja, zgodność aplikacji | P | - | działa | Z na prawdziwym serwerze |
| Statystyki oglądania | P | - | działa | Z; wymaga klucza `stats` |
| Kto teraz ogląda | P | - | działa częściowo | Z: tylko ostrożny szacunek z otwartych połączeń |
| Publiczna strona stanu `/status` | każdy, domyślnie wyłączona | - | działa | Z |

### Maszyna

Wszystko przez SSH (szyfrowane połączenie z maszyną), kluczem, który może uruchomić tylko listę dozwolonych poleceń.

| Funkcja | Kto | Status | Dowód |
|---|---|---|---|
| Procesor, pamięć, dyski, sieć, na żywo i historia do roku | P | działa | Z; temperatura, karta graficzna i SMART: T, kontener ich nie ma |
| Uruchom i uruchom ponownie serwer | O | działa | Z |
| Zatrzymaj serwer | A | działa | Z |
| Aktualizacja serwera | O | działa | Z: pełna aktualizacja, przerwana w połowie i ponowiona; naprawiony błąd W1 |
| Kopia bazy, przywrócenie bazy | O / A + 2FA | działa | Z; przed przywróceniem robi się kopia bezpieczeństwa |
| Ustawienia serwera z podglądem i cofnięciem | A | działa | Z |
| Usługi: stan, logi, ponowne uruchomienie, ukrycie błędu, wyłączenie | P / O / A | działa | Z, T |
| Kontenery Docker: lista, logi, aktualizacja, sprzątanie | P / O / A | nie przetestowano | T tylko listy poleceń |
| Dysk: co zajmuje miejsce, sprzątanie | P / A | działa | Z |
| Sieć: porty, test internetu, logowanie hasłem SSH włącz i wyłącz | P / O / A | działa | Z |
| Aktualizacje systemu, łatki bezpieczeństwa | O / A | działa częściowo | Z: sprawdzanie; instalacja: T, nie było nic do zainstalowania |
| Zaplanowanie i odwołanie restartu maszyny | A + 2FA | działa | Z |
| Natychmiastowy restart i wyłączenie maszyny | A + 2FA | nie przetestowano | T: polecenie i jego blokady |
| Kopia ustawień maszyny, sprawdzenie, przywrócenie | O / P / A | działa | Z |
| Harmonogram i strażnik (sam podnosi serwer po awarii) | A | działa | Z, T |
| Pliki: foldery, wgrywanie, wznowienie, zmiana nazwy, kosz | O / A | działa | Z, T; próby wyjścia poza dozwolone foldery odrzucone |
| Odtwarzanie filmów i podgląd plików | O | działa | Z, T: MKV i MP4 |
| Diagnostyka i naprawa jednym kliknięciem | P / O / A | działa | Z; naprawiony błąd K1 |
| Raport diagnostyczny do pobrania | O | działa | Z, T: sekrety wycięte |
| Terminal w przeglądarce | A + hasło + 2FA | działa | Z, T; hasła nie trafiają do dziennika |

### Ustawienia i reszta

| Funkcja | Kto | Status | Dowód |
|---|---|---|---|
| Lista repozytoriów: dodaj, zmień, usuń | A | działa | Z |
| Powiadomienia: Discord, webhook, e-mail, cisza nocna | A | działa częściowo | T: treść i kolejność; wysyłka na prawdziwy Discord i pocztę: N |
| Aktualizacja panelu i powrót do poprzedniej wersji | A | działa | Z: `94ebb78` do nowszej w 12 s; celowo zepsuta wersja została sama cofnięta |
| Naprawa zablokowanej aktualizacji | A | działa | T |
| Dziennik zdarzeń, filtry, CSV | P | działa | Z |
| Dzwonek, wyszukiwarka, motyw, język, tryb prosty | P | działa | Z, T |

**Stuby i atrapy:** nie znalazłem przycisku, który udaje działanie. Dwa miejsca mówiły nieprawdę i są naprawione: wiadomość testowa mówiła „wysłano”, gdy nie było dokąd wysłać, a przygotowanie maszyny pisało „Gotowe.” po nieudanej instalacji.

## 3. Błędy i braki

### Krytyczne

| Nr | Co | Jak odtworzyć | Stan |
|---|---|---|---|
| K1 | Diagnostyka odświeżała się sama bez końca | Maszyna → Diagnostyka przy podłączonej maszynie | **naprawione**, test |
| K2 | Przerwana pierwsza instalacja panelu blokowała go na stałe („vite: not found”) | Zamknąć okno podczas „Instaluję potrzebne biblioteki”, uruchomić jeszcze raz | **naprawione**, test |

### Ważne

| Nr | Co | Jak odtworzyć | Stan |
|---|---|---|---|
| W1 | Aktualizacja serwera z panelu kończyła się „Node.js jest za stary”, gdy Node.js był zainstalowany ręcznie w `/usr/local/bin` | Zaktualizuj serwer na takiej maszynie. Przy Node.js z instalatora serwera błąd raczej nie wystąpi (W) | **naprawione**, test i pełna aktualizacja |
| W2 | Za stary Node.js dawał techniczny błąd zamiast obiecanego zdania | `node scripts/panel.mjs` na Node.js 18 | **naprawione**, test |
| W3 | Zły token wyglądał jak brak dostępu do repozytorium, z mylną radą | Wpisać zły `GITHUB_TOKEN` | **naprawione**, test |
| W4 | Hasło ze spacją na końcu: po zmianie nie dało się zalogować | Ustawienia → Konto → zmiana hasła | **naprawione** |
| W5 | Po awarii maszyny strony przeczyły sobie („odpowiada” obok „brak połączenia”) | Odłączyć maszynę | **naprawione** |
| W6 | Serwer w Dockerze: nie działają start, stop, restart, logi, kopie bazy, ustawienia i strażnik | Zainstalować serwer sposobem domyślnym (Docker) | **otwarte**, decyzja 1 |
| W7 | Token i większość ustawień tylko przez plik `.env` i ponowne uruchomienie | Pierwsza instalacja | **otwarte**, plan niżej |
| W8 | Brak „Przywróć kopię” i codziennych kopii panelu na Windows | Ustawienia | **naprawione** po raporcie |
| W9 | Kod ma wersję 1.2.0, a najnowsze wydanie i tag to v1.1.0 | Lista wydań panelu | **naprawione** 24 grudnia: wydanie v1.2.0 |

### Drobne

Naprawione: surowa data w harmonogramie, dwa przyciski „Anuluj” w jednym oknie, „Pobieram…” bez końca przy wyłączonym serwerze, zła odmiana „3 porty dostępne”, nierówny ostatni kafelek na telefonie, techniczne nazwy funkcji serwera, fałszywe „zainstaluj pomocnika” tuż po starcie, brak zdania o pełnym dysku przy kopii bazy, brakujące teksty angielskie, brak podpowiedzi o Node.js w `start-panel.bat`.

Otwarte:

- Maszyna, która się zawiesi (nie: wyłączy), jest pokazywana jako działająca do około 2 minut.
- Przy angielskim języku liczby mają przecinek („55,68 GB”), a harmonogram na kilka dni ma polskie skróty.
- Terminal podaje dwa różne czasy (15 i 60 minut) bez wyjaśnienia, że to bezczynność i cała sesja.
- Wyszukiwarka w Pomocy nie zna słowa „passkey”.
- Jedno z trzech uruchomień testu plików nie przeszło, gdy równolegle szedł test wyglądu; dwa inne przeszły. Przyczyny nie ustaliłem.

## 4. Nowa maszyna, test od zera

**Werdykt: działa, z listą braków.** Prawdziwej nowej maszyny nie było. Zastępczo: czyste kontenery Ubuntu 24.04 i osobny folder na Windows.

**Na komputerze domowym zostaje 10 ręcznych kroków:**

1. zainstalować Node.js,
2. zainstalować Git,
3. pobrać panel komendą `git clone` *(wymaga PowerShella)*,
4. uruchomić `start-panel.bat`,
5. zrobić token na GitHubie,
6. wkleić go do `.env` *(wymaga edycji pliku)*,
7. uruchomić panel ponownie,
8. przejść kreator konta (3 ekrany),
9. uruchomić `podlacz-serwer.bat` i podać adres, login oraz dwa razy hasło *(adres i login daje właściciel maszyny)*,
10. włączyć autostart komendą albo z ikony obok zegara.

**Na serwerze (VPS) jest ich 8:** Docker, domena, pobranie, kopia `.env`, dwa wpisy, `docker compose up -d`, odczytanie kodu z logu, kreator.

| Punkt | Wynik |
|---|---|
| Instalacja jedną komendą | **nie ma**. Po Node.js i Gicie jedna komenda pobiera biblioteki, buduje i uruchamia panel: 21 s na szybkim łączu |
| Wykrywanie braków | Node.js: tak, z prostą podpowiedzią (doinstalować trzeba samemu). Git i Docker: nie |
| Kreator | konto: tak. Token z testem i adres serwera: nie |
| Podłączenie maszyny | działa: 6 z 6 punktów i „DZIAŁA”. Proste komunikaty przy braku SSH, sudo, serwera, internetu, złym haśle i adresie. WireGuard: podpowiedź, nie wykrycie |
| Autostart | Windows: tak. Docker: tak (`restart: unless-stopped`, W). Linux bez Dockera: nie ma |
| Kopie od pierwszego dnia | Docker: tak, pierwsza po starcie. Windows: tylko przed aktualizacją |
| HTTPS | działa: przekierowanie, bezpieczne ciasteczko, kreator (certyfikat lokalny; prawdziwa domena: N) |
| Aktualizacja i cofnięcie | działa |
| Przeniesienie | kopia folderu `data` i pliku `.env` wystarcza: konto i połączenie z maszyną działały od razu. Eksportu w panelu nie ma |
| Odzyskiwanie po błędach | zły token, GitHub niedostępny, serwer wyłączony, przerwana instalacja: panel mówi, co jest nie tak, i da się dokończyć |

**Do potwierdzenia na prawdziwej maszynie:**

1. Zaktualizuj panel i uruchom go.
2. Na komputerze z panelem włącz WireGuard, jeśli maszyna jest w innej sieci.
3. Kliknij dwa razy `podlacz-serwer.bat`, podaj adres, login i hasło.
4. Na końcu ma być „DZIAŁA”. Przy „BRAKUJE” program pisze, co zrobić.
5. Maszyna → Diagnostyka → „Sprawdź wszystko”.
6. Maszyna → Serwer → „Zrób kopię teraz”.
7. Gdy nikt nie ogląda: „Uruchom serwer ponownie”.

**Dokumentacja.** Przewodnik zgadza się teraz z panelem; poprawiłem opis menu, przełącznika wyglądu i trybu prostego oraz dodałem przywracanie kopii i przenoszenie. Nadal: jest tylko po angielsku, każe używać PowerShella i edytować `.env`. Po polsku jest tylko `docs/PODLACZENIE-SERWERA.md`.

## 5. Brakujące funkcje

### Wydania na GitHubie

| Funkcja | Po co | Trudność |
|---|---|---|
| **Konieczne:** panel na liście repozytoriów | dziś nie widać jego testów i zaległego wydania | mała |
| **Konieczne:** przypomnienie o wygasaniu tokena | bez niego panel nagle przestaje widzieć GitHuba | mała |
| **Warto:** podbicie wersji i szkic notatek jako PR | dziś trzeba o to prosić programistę | średnia |
| **Warto:** szkic i wersja próbna (prerelease) | sprawdzenie wydania przed ludźmi | średnia |
| **Warto:** oznaczenie wydania jako wycofane | szybka reakcja na zepsutą wersję | średnia, ryzyko: aplikacje aktualizują się same |
| **Miły dodatek:** sprawdzanie sum kontrolnych | rzadko potrzebne, pliki buduje GitHub | mała |

### Maszyna

| Funkcja | Po co | Trudność |
|---|---|---|
| **Konieczne:** obsługa serwera w Dockerze, jeśli taki będzie na nowej maszynie | inaczej połowa przycisków nie działa | duża |
| **Warto:** codzienna kopia bazy włączana przy podłączaniu | dziś trzeba ją włączyć samemu | mała |
| **Warto:** powiadomienie „maszyna nie odpowiada” włączone od razu | awaria bez otwierania panelu | mała |
| **Miły dodatek:** kilka maszyn | jest jedna | duża |

Już są: historia obciążenia do roku, ostrzeżenia o dysku, sprawdzanie certyfikatu, raport diagnostyczny, historia awarii.

### Cały panel

| Funkcja | Dla kogo | Trudność | Ryzyko | Kiedy |
|---|---|---|---|---|
| Token i adres serwera w kreatorze i Ustawieniach, z testem | nowa instalacja | średnia | token w bazie zamiast w pliku, trzeba go szyfrować | konieczne |
| Kopie panelu: codzienne, „Przywróć”, eksport i import | każdy | średnia | plik eksportu zawiera sekrety, więc hasło obowiązkowe | konieczne |
| Instalator: jeden program na Windows, jedna komenda na Linux | nowa instalacja | średnia | program bez podpisu wywoła ostrzeżenie Windows | warto |
| Polski przewodnik | osoba nietechniczna | mała | - | warto |
| Zakładka Administrator | właściciel serwera | duża | pełny dostęp do serwera | decyzja 2 |

**Odrzucone, bo już są:** „Co wymaga uwagi” (Przegląd i dzwonek), wyszukiwarka (Ctrl K), oś czasu, zarządzanie kontami. **Odrzucone, bo dokładają złożoności:** centrum powiadomień jako osobna strona (dzwonek wystarcza), przypinanie repozytoriów (jest ich 14 i można je układać), przypomnienie o domenie (panel domowy jej nie ma).

### Administrator: etapy

Serwer ma już 227 funkcji dla administratora, więc panel nie musi budować niczego od nowa. **Warunek:** klucze API serwera mają dziś tylko zakresy `stats` i `iptv`. Potrzebny jest nowy zakres po stronie serwera, z możliwością odebrania. Zapisywanie hasła administratora w panelu odradzam.

| Etap | Co | Gotowe funkcje serwera |
|---|---|---|
| 1 | Problemy z filmami: brakujące pliki, ponowne wgranie, bezpieczne usuwanie z podglądem | `admin/files/missing`, `reuploads`, `plan`, `remove`, `relink`, `check` |
| 2 | Kto ogląda, zgłoszenia, skanowanie bibliotek | `admin/dashboard/sessions`, `admin/reports`, `admin/libraries/{id}/scan` |
| 3 | Osoby, urządzenia, logi | `admin/users`, `admin/devices`, `admin/logs` |
| 4 | Pluginy, ustawienia odtwarzania, statystyki | `admin/providers`, `admin/playback`, `admin/analytics` |
| Zostaje w `/admin` | Kanały TV, gry, edycja książek | rzadko używane, duże ekrany |

## 6. Interfejs i wygląd

Obejrzane: wszystkie strony na komputerze i telefonie, nowy i klasyczny widok, jasny i ciemny motyw, po polsku i angielsku, tryb prosty i zaawansowany. Test wyglądu i dostępności: 23 strony × 2 widoki × 2 tryby × 2 motywy, bez błędów, bez wychodzenia poza ekran telefonu, każdy przycisk ma nazwę dla czytnika ekranu.

**Ocena:** wygląd jest spójny, odpowiedź „czy wszystko działa” jest zawsze na górze, a tryb prosty naprawdę upraszcza. Propozycje od najważniejszej:

1. **Przegląd: równe karty.** Cztery wąskie kafelki łamią tekst, obok zostaje puste pole. Kafelki na całą szerokość, wykres i zdarzenia po połowie. *Makieta.*
2. **Token w kreatorze** z „Przetestuj połączenie”. *Makieta.*
3. **Kopie i przenoszenie** w Ustawieniach. *Makieta.*
4. **Administrator, etap 1.** *Makieta.*
5. **Dwa miejsca o nazwie „Serwer”** (menu i Maszyna) mylą. Zmienić nazwę pierwszego na „Oglądanie i zgodność”.
6. **Funkcje serwera** (30 wierszy) zwinąć w trybie prostym do „Wszystko, czego aplikacje potrzebują, jest”.

Makiety są w wątku projektu, nie w repozytorium.

**Klasyczny widok.** Osobny układ istnieje w około 20 plikach, w tym cały plik `pliki/Classic.svelte` (311 linii). Każda nowa strona wymaga dwóch układów i dwóch przebiegów testu. Rekomendacja: przestać go rozwijać i usunąć w wersji 1.3, jeśli nikt go nie używa. Nic nie usunąłem.

## 7. Audyt z 22 grudnia

| Nr | Punkt | Stan |
|---|---|---|
| 1 | Zielone CI | **zrobione**: [6 z 6 zadań](https://github.com/PrzemolDev/LisekMovie-Panel/actions/runs/51103535460), z wyglądem i dostępnością |
| 2 | Bramka tłumaczeń | **zrobione teraz**: nowy tekst bez angielskiego zatrzymuje testy |
| 3 | README | **zrobione teraz**: przełącznik wyglądu był opisany po staremu |
| 4 | Tag i wydanie v1.2.0 | **niezrobione**: notatki są gotowe, publikuje właściciel |
| 5 | Instalator | **niezrobione** |
| 6 | Token w kreatorze | **niezrobione**, makieta gotowa |
| 7 | „Przywróć kopię” | **niezrobione**, makieta gotowa |
| 8 | Polska instrukcja | **częściowo**: tylko podłączanie serwera |
| 9 | Kreator podłączania | **częściowo**: wykrywa wszystko poza WireGuardem, który podpowiada |
| 10 | Administrator | **niezrobione**, plan i makieta |
| 11 | Klasyczny widok | **do decyzji**, koszt i rekomendacja wyżej |

## 8. Czego nie zweryfikowano

| Co | Dlaczego | Jak sprawdzić |
|---|---|---|
| Prawdziwa nowa maszyna | jeszcze niedostępna | lista w części 4 |
| Restart i wyłączenie maszyny | kontener nie zachowuje się jak komputer | gdy nikt nie ogląda: Maszyna → System → Uruchom maszynę ponownie |
| Prawdziwe wydanie | nie wolno bez zgody | przy następnej wersji dowolnej aplikacji |
| Uprawnienia prawdziwych tokenów | nie zaglądam do nich | ustawienia tokena na GitHubie: pierwszy tylko do odczytu, zapis tylko w drugim |
| Kontenery Docker w panelu, serwer w Dockerze | w teście serwer był ze źródeł | po decyzji 1 |
| Poprawione pliki `.bat` na Windows | poprawka powstała po teście na laptopie; sprawdzona na Linuksie jako skrypt | uruchomić `start-panel.bat` po aktualizacji |
| Windows Hello, prawdziwy telefon | brak urządzeń | dodać klucz w Ustawienia → Konto |
| Discord, e-mail | brak kanału testowego | Ustawienia → Powiadomienia → wiadomość testowa |
| Temperatura, SMART, karta graficzna | kontener ich nie ma | Maszyna → Przegląd |

Sekrety: przejrzałem 930 odpowiedzi serwera panelu do przeglądarki (24 adresy), logi i dziennik zdarzeń. Haseł, klucza SSH, klucza statystyk, sekretu 2FA ani tokenów w nich nie było. Zapis na GitHubie jest domyślnie wyłączony (`PANEL_ACTIONS`).

## 9. Decyzje właściciela

| Nr | Decyzja | Rekomendacja | Domyślnie, bez odpowiedzi |
|---|---|---|---|
| 1 | Jak zainstalować serwer na nowej maszynie | „ze źródeł” albo gotowe wydanie, **nie Docker** | panel zakłada instalację bez Dockera |
| 2 | Zakładka Administrator mimo osobnego panelu w `/admin` | tylko etap 1 (problemy z filmami), po dodaniu zakresu klucza na serwerze | nie buduję |
| 3 | Panel tylko na laptopie, nie na serwerze (ustalone 22 grudnia) | zostawić | zostaje |
| 4 | Wydanie v1.2.0 | opublikować po scaleniu poprawek | czeka |
| 5 | Klasyczny widok | zamrozić, usunąć w 1.3 | zostaje bez zmian |
| 6 | Instalator | po tokenie w kreatorze i kopiach | nie buduję |
| 7 | Równe karty w Przeglądzie | zrobić według makiety | nie zmieniam |

## 10. Kolejność następnych kroków

1. Scalić poprawki z tej weryfikacji i zaktualizować panel na laptopie.
2. Uzgodnić instalację serwera bez Dockera, zanim powstanie nowa maszyna.
3. Podłączyć nową maszynę według listy z części 4.
4. Opublikować v1.2.0 i dodać panel do listy repozytoriów.
5. Token w kreatorze i Ustawieniach, z testem i przypomnieniem o wygaśnięciu.
6. Kopie panelu: codzienne, przywracanie, eksport i import.
7. Równe karty w Przeglądzie i nazwa „Serwer”.
8. Polski przewodnik i instalator.
9. Administrator, etap 1.
10. Usunięcie klasycznego widoku.
