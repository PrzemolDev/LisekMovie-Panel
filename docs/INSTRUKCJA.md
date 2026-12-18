# LisekMovie Panel: jak uruchomić (krok po kroku)

Ta instrukcja jest dla osoby, która nie programuje. Zajmie ok. 15 minut za pierwszym razem, potem wystarczy dwuklik.

Panel na twoim komputerze działa **tylko dla ciebie**: otwiera się pod adresem `http://localhost:3000` i nie jest widoczny dla innych komputerów w sieci.

## 1. Zainstaluj Node.js (raz)

Node.js to program, który uruchamia panel.

1. Wejdź na https://nodejs.org.
2. Kliknij duży przycisk z napisem **LTS** (wersja zalecana) i pobierz instalator dla Windows.
3. Uruchom pobrany plik i klikaj **Next** aż do **Finish**. Niczego nie zmieniaj.

## 2. Pobierz panel (raz)

Najlepiej przez Git, bo wtedy panel aktualizuje się sam (patrz „Aktualizacja” niżej). Git jest na https://git-scm.com (instalator: klikaj **Next**).

1. Otwórz PowerShell w folderze, gdzie ma być panel, np. `D:\Claude\LisekMovie`.
2. Wpisz: `git clone https://github.com/PrzemolDev/LisekMovie-Panel.git` i naciśnij Enter. Jeśli Git zapyta o logowanie, zaloguj się na GitHuba w okienku, które się pojawi.
3. Powstanie folder `LisekMovie-Panel`.

Bez Gita: na stronie repo kliknij **Code → Download ZIP** i rozpakuj. Działa tak samo, tylko aktualizacje trzeba wtedy pobierać ręcznie.

## 3. Zrób token GitHuba (raz, ok. 2 minuty)

Token to „hasło dla programów”. Panel używa go tylko do **czytania** danych z GitHuba. Bez tokena panel też działa, ale GitHub pozwala wtedy tylko na 60 pytań na godzinę.

1. Otwórz https://github.com/settings/personal-access-tokens/new.
2. **Token name**: `LisekMovie Panel`.
3. **Expiration**: krótko, np. **90 dni**. Gdy wygaśnie, zrobisz nowy tak samo.
4. **Resource owner**: `LisekMovieApp`.
5. **Repository access**: *Only select repositories* i zaznacz repozytoria LisekMovie (albo *Public repositories*).
6. **Permissions**: kliknij **Add permissions** i w wyszukiwarce wpisuj po kolei nazwy (nie słowo „Repository”): `Actions`, `Contents`, `Issues`, `Pull requests`, `Dependabot alerts`. Zaznacz każde z nich. Potem zamknij listę i w tabelce przy każdym ustaw **Read-only**. (*Metadata* pojawi się sama.) Nic więcej, nigdy „Read and write”.
7. Kliknij **Generate token** i skopiuj go (zaczyna się od `github_pat_`).

Tokena nikomu nie pokazuj i nie wklejaj do czatu.

## 4. Pierwsze uruchomienie

1. W folderze panelu kliknij dwa razy **`start-panel.bat`**.
2. Otworzy się czarne okno. Za pierwszym razem panel pobierze biblioteki i się zbuduje (1–2 minuty).
3. W folderze pojawi się plik **`.env`**. Otwórz go Notatnikiem, w linii `GITHUB_TOKEN=` wklej token za znakiem `=` (bez spacji), zapisz.
4. Zamknij czarne okno i jeszcze raz kliknij dwa razy `start-panel.bat`.
5. Przeglądarka otworzy panel sama. Jeśli nie, wpisz w niej `http://localhost:3000`.

## 5. Załóż konto (raz)

Panel nie ma domyślnego hasła. Kreator poprowadzi cię przez 3 kroki:

1. **Kod pierwszego uruchomienia**: znajdziesz go w czarnym oknie (ramka z `=====`) albo w pliku `data\KOD-PIERWSZEGO-URUCHOMIENIA.txt`. Dzięki niemu nikt inny nie założy konta przed tobą. Potem wpisz nazwę i hasło (min. 12 znaków; najłatwiej 3–4 przypadkowe słowa).
2. **Telefon (2FA)**: zainstaluj na telefonie aplikację z kodami (Google Authenticator, Microsoft Authenticator albo Aegis), zeskanuj kod QR i wpisz 6 cyfr.
3. **Kody odzyskiwania**: zapisz je (wydrukuj albo w menedżerze haseł). Każdy działa raz, gdy zgubisz telefon.

## 6. Na co dzień

- Uruchom: dwuklik na `start-panel.bat`. Wyłącz: zamknij czarne okno.
- Logowanie: nazwa, hasło i 6 cyfr z telefonu. Sesja trwa 7 dni.
- Na górze strony jest jedno zdanie: **„Stan projektu: wszystko działa”** albo **„… rzeczy wymaga uwagi”** z listą prostymi słowami.
- ✅ = wszystko OK, ⚠️ = uwaga, ale to nie błąd w programie, ❌ = coś się zepsuło. Przy każdej rzeczy jest podpowiedź „co dalej”.
- Znaczek **?** przy każdym pojęciu: najedź myszką albo dotknij, żeby zobaczyć wyjaśnienie. Pełny słowniczek jest w zakładce **Pomoc**.
- **Prosty / Zaawansowany** (prawy górny róg): prosty pokazuje najważniejsze rzeczy, zaawansowany także szczegóły techniczne.
- Strona odświeża się sama. Czas ostatniej aktualizacji widać pod menu.

## Gdy coś nie działa

| Co widzisz | Co zrobić |
| --- | --- |
| „Potrzebny jest Node.js 22.13 albo nowszy” | Zainstaluj Node.js LTS (punkt 1) i uruchom ponownie. |
| Czarne okno od razu się zamyka | Uruchom PowerShell w folderze panelu i wpisz `node scripts\panel.mjs`, zobaczysz komunikat. |
| „Brak tokena GitHuba” na górze strony | Uzupełnij `GITHUB_TOKEN` w pliku `.env` (punkt 3–4). |
| „Panel nie widzi tego repozytorium” | Token nie ma dostępu do tego repo albo nazwa jest zła (Ustawienia → Repozytoria). |
| Zapomniałem hasła | Zamknij panel, usuń plik `data\panel.db` i uruchom ponownie: kreator założy nowe konto (lista repo i ustawienia wrócą do domyślnych). |
| Zgubiłem telefon | Zaloguj się kodem odzyskiwania zamiast 6 cyfr. |

## Akcje: ponawianie i anulowanie testów (opcjonalnie)

Domyślnie panel tylko czyta. Możesz pozwolić mu ponawiać testy, anulować je i uruchamiać workflow ręcznie (np. „Sync release notes”).

1. Zrób drugi token tak jak w punkcie 3, nazwij go `LisekMovie Panel – akcje`, ale przy **Actions** ustaw **Read and write** (reszta Read-only).
2. W pliku `.env` dopisz dwie linie: `PANEL_ACTIONS=1` oraz `GITHUB_WRITE_TOKEN=` i wklej token za znakiem `=`.
3. Uruchom panel ponownie.

Jeśli po kliknięciu przycisku panel napisze „GitHub odmówił”, sprawdź w ustawieniach tokena:
- **Resource owner** to `LisekMovieApp`, a nie Twoje konto. Token z Twoim kontem jako właścicielem może czytać publiczne repo, ale nie może w nich nic zmieniać.
- Repozytoria, w których chcesz klikać, są na liście **Only select repositories** (albo wybrane **All repositories**).
- Organizacja może wymagać zatwierdzenia tokena. Wtedy jego właściciel zatwierdza go w ustawieniach organizacji (**Personal access tokens → Pending requests**).

Jeśli w **Resource owner** widzisz tylko swoje konto, organizacja ma wyłączone tokeny fine-grained. Wtedy albo właściciel organizacji je włącza (ustawienia organizacji → **Personal access tokens** → **Allow access via fine-grained personal access tokens**), albo robisz token klasyczny: https://github.com/settings/tokens/new?scopes=repo,workflow (zaznaczone tylko **repo** i **workflow**, krótki termin ważności). Token klasyczny ma zapis do wszystkich Twoich repo, więc trzymaj go tylko w `.env`.

Panel pokazuje też dokładną odpowiedź GitHuba w nawiasie, co ułatwia znalezienie przyczyny.

Przyciski pojawią się na stronie każdego uruchomienia testów (Testy → kliknij nazwę) i na stronie aplikacji („Uruchom ręcznie”). Każdy przycisk najpierw pyta „na pewno?”, a wszystko trafia do **Ustawienia → Dziennik zdarzeń**. Żeby wyłączyć akcje, ustaw `PANEL_ACTIONS=0`.

### Wydawanie nowej wersji z panelu

W zakładce **Wersje i wydania** każda aplikacja ma listę **Gotowe do wydania?**: czy są nowe zmiany, czy numer wersji w kodzie jest podbity, czy testy przeszły i czy jest plik z opisem zmian (`docs/releases/vX.Y.Z.md`). Gdy wszystko jest zielone i akcje są włączone, pojawia się przycisk **Wydaj vX.Y.Z**. Panel tworzy wtedy tag na najnowszej zmianie, a GitHub sam buduje i publikuje wydanie, tak samo jak przy tagu wysłanym z komputera.

Do tego token akcji potrzebuje zapisu do kodu: token klasyczny ze scope **repo** (ten z instrukcji powyżej już go ma) albo fine-grained z **Contents: Read and write**.

### Skopiuj dla Claude'a

Na stronie nieudanego uruchomienia testów jest przycisk **📋 Skopiuj dla Claude'a**. Kopiuje gotowy opis błędu (repo, commit, które zadanie i krok padły, komunikaty błędów, linki). Wystarczy wkleić go Claude'owi.

## Powiadomienia (opcjonalnie)

Panel może sam napisać, gdy testy przestaną przechodzić, znowu zaczną działać albo wyjdzie nowa wersja. Ustawiasz to w **Ustawienia → Powiadomienia**.

- **Discord** (najprościej): na swoim serwerze Discord wejdź w **Ustawienia serwera → Integracje → Webhooki → Nowy webhook**, wybierz kanał, kliknij **Kopiuj URL webhooka** i wklej go w panelu. Kliknij **Zapisz**, potem **Wyślij wiadomość testową**.
- **E-mail**: w pliku `.env` ustaw `SMTP_URL` (serwer poczty; dla Gmaila potrzebne jest „hasło do aplikacji”), uruchom panel ponownie i wpisz swój adres w panelu.
- **Ciche godziny**: np. od 22 do 8. W tym czasie nic nie przychodzi, a rano dostaniesz jedno podsumowanie.

Adresy webhooków działają jak hasła: kto je zna, może pisać na Twój kanał. Panel trzyma je tylko u siebie i nigdy nie pokazuje ich w całości.

## Logowanie przez GitHub (opcjonalnie)

Zamiast hasła i kodu z telefonu możesz logować się przyciskiem „Zaloguj przez GitHub”. GitHub ma własne zabezpieczenie 2FA. Hasło do panelu dalej działa.

1. Wejdź na https://github.com/settings/developers → **OAuth Apps** → **New OAuth App**.
2. **Application name**: `LisekMovie Panel`. **Homepage URL**: `http://localhost:3000` (albo adres panelu na serwerze). **Authorization callback URL**: `http://localhost:3000/login/github/callback` (na serwerze `https://twoja-domena/login/github/callback`).
3. Kliknij **Register application**, potem **Generate a new client secret**.
4. W pliku `.env` dopisz `GITHUB_OAUTH_CLIENT_ID=` (Client ID) i `GITHUB_OAUTH_CLIENT_SECRET=` (sekret). Uruchom panel ponownie.
5. Zaloguj się jak zwykle, wejdź w **Ustawienia → Konto → Połącz z GitHubem** i zatwierdź na GitHubie.

Od tej pory na ekranie logowania jest przycisk „Zaloguj przez GitHub”. Wejdzie tylko konto GitHub, które połączyłeś; każde inne zostanie odrzucone i zapisane w dzienniku.

## Aktualizacja

- **Panel z Gita** (punkt 2): przy każdym uruchomieniu `start-panel.bat` panel sam sprawdza, czy jest nowsza wersja, pobiera ją i buduje. W trakcie pracy co kilka godzin też sprawdza; gdy coś znajdzie, na górze strony pojawi się „Nowa wersja panelu”. Wtedy wejdź w **Ustawienia → Aktualizacja panelu** i kliknij **Zaktualizuj i uruchom ponownie**. Strona odświeży się sama po 1–2 minutach. Konto, ustawienia i dziennik zostają.
- **Panel z ZIP-a**: zamknij panel, pobierz nowy ZIP i rozpakuj go w to samo miejsce, zastępując pliki. Folder `data` i plik `.env` zostaw. Potem uruchom `start-panel.bat`.
- **Na serwerze VPS (Docker)**: w folderze panelu `git pull && docker compose up -d --build`.

Jeśli przy sprawdzaniu aktualizacji wyskakuje okienko GitHub „Select an account” (masz w Windows zapisane kilka kont GitHub), wpisz raz w PowerShell w folderze panelu:
`git config credential.https://github.com.username TWOJA_NAZWA_NA_GITHUBIE`
Od tej pory panel używa tego konta i nie pyta.

Żeby wyłączyć automatyczne pobieranie przy starcie, dopisz w `.env` linię `PANEL_AUTO_UPDATE=0`.

## Kopia zapasowa

Wszystko, co panel pamięta (konto, ustawienia, dziennik), jest w pliku `data\panel.db`. Żeby zrobić kopię na komputerze, wpisz w PowerShell w folderze panelu: `node scripts\backup.mjs` (kopie trafią do folderu `backups`). Na serwerze VPS kopia robi się sama codziennie, zob. [WDROZENIE-VPS.md](WDROZENIE-VPS.md).
