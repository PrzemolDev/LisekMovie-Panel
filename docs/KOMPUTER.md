# Komputer: twoje maszyny w panelu

W menu po lewej wybierz **Komputer**. Na liście jest serwer i komputer, na którym działa panel. Kolejne komputery dodasz sam.

## Komputer z panelem (np. twój laptop)

Niczego nie instalujesz. Informacje widać od razu: procesor, pamięć, dyski, karta graficzna, bateria, sieć, programy i wykresy.

Terminal, pliki i zasilanie są na początku wyłączone. Włączasz je raz:

1. Otwórz **Komputer → twój komputer → Bezpieczeństwo**.
2. Kliknij **Włącz sterowanie** i potwierdź kluczem dostępu albo kodem 2FA.
3. Wejdź w **Terminal**, **Pliki** albo **Narzędzia**. Panel zapyta, czy to ty, i zamknie dostęp po 15 minutach bez używania.

Panel działa z twoimi prawami, bez praw administratora Windows. Gdy laptop jest wyłączony, panel też nie działa, więc nie obudzisz go z panelu.

## Drugi komputer z Windows 10 albo 11

1. W panelu kliknij **Komputer → Podłącz komputer** i skopiuj komendę.
2. Na drugim komputerze: menu Start, wpisz **PowerShell**, prawy przycisk, **Uruchom jako administrator**.
3. Wklej komendę i naciśnij Enter. Trwa to do kilku minut.
4. Skopiuj kod, który zaczyna się od `LISEK-`, i wklej go w panelu.

Zobaczysz stan tego komputera, wykresy i błędy Windows. Możesz go zrestartować, wyłączyć, uśpić i obudzić. Terminala, plików i zrzutu ekranu drugiego komputera panel nie pokazuje, bo jego konto nie ma do nich prawa.

**Budzenie** działa, gdy komputer jest podłączony kablem i ma w BIOS-ie włączone „Wake on LAN”.

### Co robi ta komenda

- Dodaje serwer SSH z Windows, jeśli go nie było. Połączenie jest szyfrowane.
- Zakłada konto `lisek-panel` bez praw administratora, z losowym hasłem, którego nikt nie zna. Może ono tylko czytać stan komputera w Windows (WMI) i uruchomić ten jeden program.
- Pozwala kluczowi panelu uruchomić jeden program (`C:\Program Files\LisekPanel\lisek-pc.ps1`), nic więcej.
- Otwiera port tylko dla sieci domowej i VPN. Jeśli SSH był już wcześniej, nie zmienia jego ustawień dla innych kont.

### Jak to odinstalować

Na drugim komputerze wklej w PowerShell (jako administrator) komendę z **Bezpieczeństwo → Jak odłączyć na stałe**. Usuwa konto, program, ustawienia i SSH, jeśli to ona go dodała. Potem kliknij w panelu **Usuń z panelu**.

## Jak używać bezpiecznie

- W domu otwieraj panel na tym komputerze albo z urządzeń w tej samej sieci.
- Poza domem połącz się najpierw przez VPN (WireGuard).
- Nie przekierowuj portu panelu na routerze i nie używaj tuneli typu ngrok. Kto wejdzie na twoje konto, miałby terminal i pliki komputera.
- Panel sam pilnuje adresów, z których ktoś go otwiera. Gdy zauważy wejście z internetu, blokuje terminal, pliki i zasilanie oraz pokazuje ostrzeżenie.
- Każda komenda i każda operacja na plikach trafia do **Dziennika**: kto, kiedy, na której maszynie i co zrobił.

## Gdy coś nie działa

| Co widzisz | Co zrobić |
| --- | --- |
| Komputer jest offline | Sprawdź, czy jest włączony i w tej samej sieci. Jeśli zmienił adres, popraw go w **Bezpieczeństwo → Adres w sieci**. |
| Pod tym adresem jest inny komputer | Podłącz komputer jeszcze raz. Po ponownej instalacji Windows to normalne. |
| Temperatura: — | Windows często nie podaje temperatury procesora. Karta graficzna NVIDIA zwykle ją pokazuje. |
| Terminal: brakuje części panelu | W folderze panelu uruchom `npm install` i włącz panel ponownie. |
| Zrzut ekranu się nie udał | Działa, gdy ktoś jest zalogowany i ekran nie jest zablokowany. |
| Zgubiłeś klucz dostępu i telefon | Kliknij dwa razy `odzyskaj-dostep.bat` w folderze panelu. |
