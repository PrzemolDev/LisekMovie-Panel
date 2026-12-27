# Zadania na przyszłość

Uwagi z audytu wersji 1.3.0, których wersja 1.3.1 świadomie nie zmienia, i ograniczenia znalezione przy pracy nad nią. Żadna z tych rzeczy nie psuje dziś panelu.

## Z audytu

### 07. Nietypowe numery wersji

- **Dziś:** `1.0.0+build.8` wypada niżej niż `1.0.0`, a `1.0.0-1` jest równe `1.0.0` (`parseVersion` i `compareVersions` w `src/lib/server/analyze.js`). Zwykłe numery, takie jak `1.3.1`, działają dobrze i tylko takich używają aplikacje LisekMovie.
- **Do zrobienia:** oddzielić odczyt numerów z różnych typów aplikacji od porównywania według SemVer.
- **Gotowe, gdy:** testy obejmują metadane po `+`, liczbowe wersje wstępne oraz `rc.2` i `rc.10`.

### 09. Wznawianie wysyłki tego samego pliku do dwóch miejsc

- **Dziś:** `src/lib/uploads.svelte.js` rozpoznaje plik po nazwie, rozmiarze i dacie. Przerwana wysyłka tego samego pliku do dwóch folderów może zapomnieć o pierwszym z nich. Plik na serwerze się nie psuje, trzeba tylko zacząć wysyłkę od nowa.
- **Do zrobienia:** każde zadanie ma własny numer, urządzenie i pełny folder docelowy.
- **Gotowe, gdy:** po przerwaniu wysyłki do A i B oraz odświeżeniu strony można wznowić obie.

### 10. Szukanie powtórzonych numerów w dużej bibliotece

- **Dziś:** każdy film jest porównywany z każdym (`checkLibrary`, `checkShows`). Według pomiaru z audytu dla 3000 filmów trwa to około pół sekundy.
- **Do zrobienia:** spis według serwisu i numeru zamiast porównywania każdego z każdym.
- **Gotowe, gdy:** wynik dla 0, 2 i 3 kopii jest taki sam jak dziś, a czas dla 3000 filmów wyraźnie krótszy.

### 11. Odświeżanie stron i testy wyglądu

- **Dziś:** każda nowość z GitHuba odświeża wszystkie dane otwartej strony (`src/routes/+layout.svelte`). Test wyglądu (`tests/visual.mjs`) pomija wszystkie błędy z „503” i „Failed to load resource”.
- **Do zrobienia:** najpierw zmierzyć liczbę zapytań w 10 minut z jedną i trzema kartami, potem odświeżać tylko dane z GitHuba. W teście pomijać tylko znane adresy.
- **Gotowe, gdy:** jest pomiar przed i po, a otwarty formularz nie traci wpisanych danych.

## Ograniczenia wersji 1.3.1

- **Folder z ponad 3000 pozycji** panel w „Sprawdź filmy” i „Sprawdź seriale” czyta do 3000 i mówi o tym. Sprawdzanie dalej wymaga zmiany agenta na maszynie (`deploy/host-agent/lisek-host-agent.sh`) i ponownego `npm run host-setup`.
- **Powiadomienie może przyjść dwa razy**, gdy połączenie zerwie się po przyjęciu wiadomości, a przed potwierdzeniem. Discord i poczta nie pozwalają tego sprawdzić. Webhook dostaje numer w nagłówku `X-LisekMovie-Delivery`, po którym może odrzucić powtórkę.
- **„Dostarczona” znaczy: przyjęta przez usługę.** Panel nie wie, czy ktoś ją przeczytał ani czy e-mail nie trafił do spamu.
- **Docker** aktualizuje się poza panelem (`docker compose up -d --build`), więc automatyczny powrót go nie obejmuje.

## Po wersji 1.4.0

- **Zmiana nazw filmów, które serwer już zna.** Panel ich nie robi, bo postęp oglądania zostałby przy starej nazwie. Potrzebna jest zmiana na serwerze.
- **HTTPS dla panelu w domowej sieci** to osobny etap.
- **Zgodność z urządzeniami** opiera się na liście w `src/lib/library.js` (`PLAYERS`), spisanej z kodu aplikacji. Gdy aplikacja nauczy się nowego formatu, listę trzeba poprawić, dopóki serwer nie udostępni jej sam.
- **Folder „Do dodania” z ponad 5000 plików** panel czyta do 5000 i mówi o tym.
- **Dwa pliki, które różnią się tylko w miejscach poza próbkami**, „Porównaj zawartość” uzna za takie same. Strona pisze wtedy „Sprawdzone próbki”, a nie „cały plik”.
