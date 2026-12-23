# Raport: bezpieczeństwo, konto i Ustawienia panelu

Uzupełnienie [raportu z ostatecznej weryfikacji](RAPORT-OSTATECZNEJ-WERYFIKACJI.md). Data: 23 grudnia 2026, wersja 1.2.0, gałąź `claude/project-thread-g355k1` (PR 11).

**Założenie.** Panel działa na jednym laptopie z Windows, używa go jedna osoba, a z serwerem łączy się przez WireGuard (VPN: prywatny, szyfrowany tunel). Wystawienie do internetu (VPS: wynajęty serwer) oceniam osobno jako możliwy przypadek.

**Rodzaj dowodu:** **T** test automatyczny z repozytorium, uruchomiony teraz; **W** odczytane z kodu; **N** niesprawdzone.

> **Stan po PR 12 (23 grudnia 2026, wieczorem).** Właściciel zaakceptował makietę i jest już w panelu: lista urządzeń z wylogowaniem, powiadomienie o nowym urządzeniu i zmianach na koncie, przeniesienie 2FA na inny telefon, wylogowanie po bezczynności, nowa strona główna Ustawień z listą kontrolną i wyszukiwarką, „Zablokuj wszystkie akcje”, kod przy zatrzymaniu serwera i wydaniu wersji, 30 sekund na anulowanie, zgoda, gdy ktoś ogląda (w oknie akcji), oznaczenia ryzyka, wyłączanie konta, wylogowanie osoby i tabela ról. Zostały Dependabot i `npm audit` w testach. Reszta raportu opisuje stan sprzed tych zmian.

## Odpowiedzi wprost

- **Czy panel jest dziś bezpieczny w sieci domowej?** Tak. Domyślnie słucha tylko na komputerze, na którym działa, więc nawet inne urządzenia w domu go nie widzą.
- **Czy byłby bezpieczny w internecie?** Podstawy ma dobre (HTTPS, 2FA, limit prób), ale nie polecam. Panel trzyma klucze do maszyny z serwerem, więc jego przejęcie to przejęcie serwera. Do dostępu spoza domu lepszy jest WireGuard, który już masz. Jeśli kiedyś VPS, to najpierw punkty 1–3 z kolejności wdrożenia.
- **Co jest największą luką?** Panel nie pokazuje, gdzie jest otwarte twoje konto, i nie daje znać o logowaniu z nowego urządzenia. Obcego logowania można więc nie zauważyć.
- **Co zrobić jako pierwsze?** Ekran „Konto i bezpieczeństwo” z listą sesji i powiadomieniem o nowym urządzeniu (makieta jest gotowa).

## 1. Stan obecny

### Działa

| Zabezpieczenie | Jak działa | Dowód |
|---|---|---|
| Tylko ten komputer | panel słucha na `127.0.0.1`; otwarcie na sieć wymaga wpisania `PANEL_HOST` w `.env` | W |
| Hasła | argon2id (celowo wolne liczenie skrótu hasła, utrudnia zgadywanie), min. 12 znaków | T |
| Drugie zabezpieczenie | klucz dostępu (passkey: Windows Hello, telefon) albo kod z telefonu (2FA); kod działa raz | T |
| Limit prób | 5 błędnych logowań na 15 minut, dla adresu i dla nazwy | T, poprawione dziś |
| Sesja (to, że przeglądarka pamięta zalogowanie) | ciasteczko niedostępne dla skryptów i innych stron, w bazie tylko jego skrót, koniec po 7 dniach | T |
| Role sprawdzane na serwerze | 72 akcje: bez logowania, z wygasłą sesją i ze zbyt niską rolą panel odmawia i mówi dlaczego | T, nowy test |
| Potwierdzenie groźnych akcji | klucz albo kod przy każdej takiej akcji, nie „raz na kilka minut”, więc mocniej, niż prosiłeś | T, nowy test |
| Akcje wyłączone domyślnie | bez `PANEL_ACTIONS=1` panel niczego nie zmienia na maszynie ani na GitHubie | T, nowy test |
| Obce strony | nie wyślą formularza w twoim imieniu (CSRF), nie osadzą panelu, skrypty tylko z panelu (CSP); przy HTTPS także HSTS | T |
| Wstrzyknięcia i pliki | zapytania do bazy z parametrami, polecenia do maszyny tylko z listy, ścieżki sprawdza panel i maszyna, kawałki plików do 32 MB | T |
| Agent na maszynie | osobny klucz SSH, który uruchamia tylko agenta z listą czynności; pomocnik root też ma listę | T |
| Podmiana maszyny | gdy maszyna przedstawi się innym kluczem SSH, panel przerywa i ostrzega | W |
| Terminal | domyślnie wyłączony, tylko administrator, hasło i kod, limit czasu, zapis sesji; wpisywane hasła nie są zapisywane | T |
| Kopia przed ryzykiem | baza serwera przed przywróceniem, panel przed aktualizacją i przywróceniem; nieudana aktualizacja panelu wraca do poprzedniej wersji | T |
| Jedna praca naraz | w trakcie kopii, przywracania albo aktualizacji maszyna odrzuca drugą taką pracę | W |
| Ostatni administrator | nie da się go usunąć ani obniżyć mu roli | W |
| Sekrety | tokeny i klucze zostają na komputerze z panelem i nie są pokazywane; osobny token do zapisu | W |
| Biblioteki | wersje przypięte, `npm audit`: 0 znanych luk | sprawdzone dziś |

### Działa częściowo

| Co | Czego brakuje |
|---|---|
| Zarządzanie sesjami | listy sesji i wylogowania jednej z nich; dziś inne sesje kończy zmiana hasła |
| Zmiana telefonu z kodami 2FA | przycisku; dziś trzeba dodać klucz dostępu albo założyć nowe konto |
| Historia logowań | jest w dzienniku, ale nie na koncie i bez powiadomień |
| Ostrzeżenie, że ktoś ogląda | panel pokazuje je w oknie i na stronie, ale nie wymaga osobnej zgody |
| Zarządzanie osobami | jest rola, zaproszenie i usunięcie; nie ma wyłączenia konta ani wylogowania osoby |
| Aktualizacje bibliotek | robione ręcznie, bez automatycznego powiadomienia o luce |
| Otwarcie z telefonu w domu (`PANEL_HOST=0.0.0.0`) | połączenie po Wi-Fi nie jest szyfrowane (zwykłe HTTP); przez WireGuard jest, bo szyfruje je tunel |

## 2. Co już zrobione

Poprawki 1–5 i 8 mają testy automatyczne. Punktu 7 nie da się wywołać na żądanie, więc sprawdza go tylko zwykły test aktualizacji. Wszystko jest w PR 11.

1. **Droga powrotna, gdy nie możesz się zalogować.** Dwa razy kliknij `odzyskaj-dostep.bat` na komputerze z panelem. Dostaniesz link ważny godzinę, który działa raz i zakłada nowe konto administratora. Wcześniej instrukcja kazała skasować całą bazę. Kto ma dostęp do plików panelu, i tak mógł to zrobić, więc nie jest to nowe wejście dla obcych.
2. **Usunięcie klucza dostępu i połączenie konta GitHub** wymaga teraz klucza albo kodu.
3. **Nieudane logowania są w dzienniku.** Nieznanej nazwy panel nie zapisuje, bo ludzie wpisują tam przez pomyłkę hasło.
4. **Limit prób** działa też wtedy, gdy ktoś wyśle wiele prób w jednej chwili.
5. **Polecenia z terminala** widzi w dzienniku tylko administrator.
6. **Test `test:security`**, uruchamiany przy każdej zmianie kodu. Sam znajduje wszystkie akcje, więc nowej nie da się pominąć.
7. **Zapis udanej aktualizacji na Windows.** Gdy inny program trzymał przez chwilę plik stanu, zapis mógł przepaść. Panel ponawia go teraz przez sekundę. Powód to wniosek z jednego testu, który raz stanął na Windows, a nie zaobserwowany błąd w panelu.
8. Z poprzedniego zadania: codzienne kopie panelu, przywracanie, plik do przeniesienia zaszyfrowany hasłem i przypomnienie o wygasającym tokenie.

**Odzyskiwanie dostępu po zmianach w logowaniu:** kod odzyskiwania zamiast telefonu (przetestowane), zaproszenie od innego administratora (przetestowane), `odzyskaj-dostep.bat` (przetestowane).

## 3. Propozycje

Trudność: **mała** to godziny pracy, **średnia** około dnia, **duża** kilka dni pracy człowieka.

### Konieczne

Do codziennego użycia w domu: **nic więcej**. Jedyna rzecz konieczna, droga powrotna po zgubieniu telefonu i kluczy, jest zrobiona.

### Warto dodać

| Propozycja | Przed czym chroni | Realne u ciebie? | Trudność | Wygoda |
|---|---|---|---|---|
| Lista sesji, „Wyloguj”, „Wyloguj wszystkie inne” | cudze lub zapomniane zalogowanie | rzadko w domu, ważne na VPS | średnia | bez zmian |
| Powiadomienie o logowaniu z nowego urządzenia, zmianie hasła, klucza lub roli i serii nieudanych prób | ciche przejęcie konta | rzadko, ale koszt jest mały | mała | jedna wiadomość przy nowym urządzeniu |
| „Przenieś 2FA na inny telefon” | utrata dostępu przy zmianie telefonu | tak, każdy zmienia telefon | mała | łatwiej |
| „Zablokuj wszystkie akcje” | przejęte konto, zgubiony laptop, obawa przed pomyłką | rzadko, ale wtedy liczą się sekundy | mała | bez zmian |
| 30 sekund na anulowanie wyłączenia i restartu maszyny oraz przywracania bazy | pomyłka | tak, to najczęstsze zagrożenie | średnia | 30 sekund czekania przy trzech akcjach |
| Osobna zgoda, gdy ktoś ogląda, sprawdzana na serwerze panelu | przerwanie komuś filmu | tak | mała | jedno kliknięcie, tylko gdy ktoś ogląda |
| Kod przy zatrzymaniu serwera i wydaniu wersji | pomyłka, przejęta sesja | tak, oba skutki widzą inni | mała | jeden kod |
| Lista kontrolna bezpieczeństwa w Ustawieniach | przeoczenie, np. brak drugiego klucza | tak | mała | łatwiej |
| Dependabot (GitHub sam proponuje nowe bezpieczne wersje bibliotek), raz w tygodniu | znane luki w bibliotekach | umiarkowanie | mała | czasem jeden pull request |
| Sprawdzanie luk w bibliotekach przy każdej zmianie kodu (`npm audit` w testach) | wydanie z dziurawą biblioteką | umiarkowanie | mała | bez zmian |
| Lista dozwolonych adresów IP | zgadywanie haseł z internetu | tylko na VPS | mała | na VPS trzeba dopisać adres |

### Miły dodatek

| Propozycja | Dlaczego nie wyżej |
|---|---|
| Oznaczenia ryzyka przy akcjach (zwykła, ważna, groźna, bardzo ważna) | czytelniejsze, ale okna już opisują skutki |
| Wyłączenie konta bez usuwania, wylogowanie osoby, „ostatnio aktywny” | potrzebne dopiero, gdy ktoś poza tobą dostanie konto |
| Tabela „kto co może” | jak wyżej |
| Krótszy czas do wylogowania jako opcja | na prywatnym laptopie chroni blokada ekranu Windows |
| Ograniczenie praw do plików panelu w Windows | na laptopie jednej osoby niewiele zmienia |
| Ochrona gałęzi `main` na GitHubie | jedna osoba scala zmiany; chroni głównie przed przypadkowym nadpisaniem historii |
| Zaproszenie ważne krócej niż 48 godzin | działa raz i da się je anulować |

### Nie warto

| Pomysł | Dlaczego |
|---|---|
| Szyfrowanie tokenów i bazy na dysku przez panel | klucz musiałby leżeć obok, więc nic by nie dało; przed kradzieżą laptopa chroni BitLocker (szyfrowanie dysku w Windows) |
| Osobne uprawnienia do każdej akcji | trzy role wystarczają; kilkanaście przełączników łatwo ustawić źle |
| Czasowe podniesienie roli (operator na godzinę) | jedna osoba używa panelu; można zmienić rolę i cofnąć |
| Wpisywanie nazwy usługi przed akcją | kod albo klucz robi to samo i jest szybszy |
| Wyłączenie 2FA na życzenie | osłabia konto, a klucz dostępu jest i tak wygodniejszy |
| Potwierdzenie ważne przez kilka minut | dziś potwierdzasz każdą groźną akcję, a to mocniejsze |
| Automatyczna wymiana kluczy SSH | mogłaby odciąć panel od maszyny; ręczna to jedno polecenie `npm run host-setup` |
| Ręczne blokowanie adresów w domu | panel nie jest widoczny z sieci |

### Poziomy ryzyka akcji

| Poziom | Przykłady | Dziś | Propozycja |
|---|---|---|---|
| Zwykła | sprawdź teraz, odśwież, podgląd logów | kliknięcie | bez zmian |
| Ważna | restart i aktualizacja serwera, kopia bazy, zmiana nazwy pliku | okno z opisem | plus zgoda, gdy ktoś ogląda |
| Groźna | usunięcie z biblioteki, wyłączenie usługi, zmiana roli, zatrzymanie serwera, wydanie wersji | okno i kod; dwie ostatnie tylko okno | kod także przy dwóch ostatnich |
| Bardzo ważna | wyłączenie i restart maszyny, przywrócenie bazy | okno i kod | plus 30 sekund na anulowanie |

## 4. Konto i nowe Ustawienia

[Makieta: 5 ekranów](https://claude.ai/artifact/Bdm3yDTVfzW5Hyg1UFZ1P5) (prywatna, widzi ją właściciel panelu). To projekt do akceptacji, w panelu nic z tego jeszcze nie ma.

- **Strona główna Ustawień:** wyszukiwarka, lista kontrolna bezpieczeństwa z przyciskami naprawy, osiem równych kart ze stanem, „Zablokuj wszystkie akcje”. Lista i blokada są widoczne w obu trybach.
- **Konto i bezpieczeństwo:** klucze, hasło, 2FA, kody odzyskiwania, sesje, zapamiętane komputery, ostatnie zdarzenia.
- **Osoby i role:** lista osób z akcjami i tabela, co wolno w każdej roli.
- **Groźna akcja:** co się stanie, kto ogląda, odliczanie z anulowaniem.
- **Telefon:** te same sekcje jako lista.

### Dodatkowe opcje

| Opcja | Po co | Domyślnie | Tryb | Ocena |
|---|---|---|---|---|
| Wylogowanie po bezczynności | wspólny komputer | 7 dni | prosty | miły dodatek |
| Powiadomienia o bezpieczeństwie | nowe urządzenie, zmiana hasła | włączone | prosty | warto |
| Progi alertów: dysk, procesor, pamięć | inna maszyna, inne normy | 85%, 90%, 90% | zaawansowany | miły dodatek |
| Kiedy aktualizować panel | przy starcie albo tylko powiadomienie | przy starcie, jak dziś (dziś zmienia się to w `.env`) | prosty | miły dodatek |
| Liczba trzymanych kopii panelu | mało miejsca na dysku | 14 | zaawansowany | nie warto, kopie są małe |
| Ciche godziny, język, motyw, gęstość, przypięte repozytoria | już są | bez zmian | bez zmian | zostają |
| Ostrzeżenie o niezapisanych zmianach | długie formularze | włączone | oba | warto |
| Ustawienia domyślne dla sekcji | cofnięcie eksperymentów | przycisk | zaawansowany | miły dodatek |
| Eksport i import ustawień | przeniesienie panelu | zrobione jako plik `.lmpanel` | prosty | gotowe |
| Strona startowa | wejście od razu na Maszynę | Przegląd | zaawansowany | nie warto, to jedno kliknięcie |

## 5. Decyzje

| Decyzja | Rekomendacja | Gdy nie odpowiesz |
|---|---|---|
| Czy zbudować nowe Ustawienia i konto według makiety? | tak | nic nie buduję |
| Czy dodać kod przy zatrzymaniu serwera i wydaniu wersji? | tak | zostaje samo okno |
| Czy dodać 30 sekund na anulowanie przy trzech najgroźniejszych akcjach? | tak | zostaje bez odliczania |
| Czy włączyć Dependabota raz w tygodniu? | tak | zostaje wyłączony |
| Czy wystawiać panel do internetu? | nie, używaj WireGuarda | zostaje tylko na laptopie |

## 6. Kolejność

1. **Konto i bezpieczeństwo:** sesje, powiadomienia, przeniesienie 2FA, historia na koncie.
2. **Blokada wszystkich akcji i lista kontrolna** na nowej stronie głównej Ustawień.
3. **Akcje:** kod przy zatrzymaniu serwera i wydaniu, zgoda, gdy ktoś ogląda, 30 sekund na anulowanie.
4. **Dependabot i `npm audit` w testach.**
5. **Osoby i role:** tabela, wyłączenie konta, wylogowanie osoby. Dopiero, gdy ktoś jeszcze dostanie konto.

## Czego nie sprawdzono

- Prawdziwego Windows Hello i prawdziwego telefonu.
- Logowania przez GitHub (wymaga aplikacji OAuth); sprawdzona jest tylko odmowa bez potwierdzenia.
- Panelu wystawionego do internetu. Zestaw Docker z HTTPS był sprawdzony lokalnie w poprzednim raporcie.
- Groźnych akcji na prawdziwej maszynie. Próby były na atrapie, która zapisuje, o co panel ją prosi.
