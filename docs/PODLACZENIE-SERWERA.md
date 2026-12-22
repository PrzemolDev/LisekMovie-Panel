# Podłączenie panelu do maszyny z serwerem

Jeden program na Twoim komputerze łączy panel z maszyną i instaluje na niej wszystko, czego panel potrzebuje.
Trwa to kilka minut.

## Co musisz dostać od kolegi

Możesz mu wysłać tę wiadomość:

> Cześć, podłączam swój panel do maszyny z serwerem LisekMovie. Potrzebuję:
> 1. adresu maszyny, najlepiej stałego (np. 192.168.1.20),
> 2. loginu i hasła. Login musi mieć prawo do sudo,
> 3. pliku WireGuard, jeśli mam się łączyć spoza Twojej sieci,
> 4. włączonego zdalnego logowania: `sudo apt install openssh-server`,
> 5. dodatkowo, jeśli możesz: klucza API z uprawnieniem „stats” z panelu admina serwera.

## Co robisz Ty

1. Jeśli dostałeś plik WireGuard, dodaj go w programie WireGuard i kliknij **Aktywuj**.
2. Uruchom panel, żeby pobrał najnowszą wersję (ikona lisa przy zegarze → **Uruchom ponownie**).
3. Otwórz folder panelu i kliknij dwa razy **podlacz-serwer**.
4. Wpisz adres i login. Na kolejne pytania wystarczy Enter.
5. Wpisz hasło dwa razy: raz do połączenia, raz do instalacji. Podczas pisania nic nie widać, to normalne.
6. Poczekaj na ostatnie zdanie: **DZIAŁA** albo **BRAKUJE** z listą, co zrobić.
7. Otwórz panel i wejdź w **Maszyna → Diagnostyka → Sprawdź wszystko**.

Program można uruchomić ponownie w każdej chwili. Naprawia i uzupełnia to, czego brakuje, i niczego nie kasuje.

## Co program robi na maszynie

- Dodaje klucz panelu, który pozwala tylko na czynności z listy.
- Dodaje osobny klucz terminala, jeśli się zgodzisz. Terminal działa jako zwykły użytkownik.
- Instaluje brakujące programy: python3, curl, ffmpeg, lm-sensors, smartmontools, acl, postgresql-client, pciutils.
- Instaluje pomocnika do restartu, aktualizacji, kopii bazy i sprzątania.
- Włącza odczyt stanu dysków i, jeśli się zgodzisz, wyłącza usypianie.

Nie instaluje samego serwera LisekMovie i nie zmienia filmów, kont ani ustawień serwera. Hasła nie widzi i nie zapisuje.

## Gdy coś nie działa

| Co widzisz | Co zrobić |
| --- | --- |
| Maszyna nie odpowiada | Sprawdź, czy jest włączona, czy adres jest dobry i czy WireGuard na Twoim komputerze jest aktywny. |
| Nie ma na niej zdalnego logowania | Kolega wpisuje na maszynie `sudo apt install openssh-server`. |
| Nie udało się zalogować | Sprawdź login i hasło. Wielkie i małe litery mają znaczenie. |
| Login nie ma praw administratora | Kolega wpisuje na maszynie `sudo usermod -aG sudo LOGIN`. Potem uruchom program jeszcze raz. |
| Pod tym adresem jest inny system | Normalne po wymianie albo przeinstalowaniu maszyny. Jeśli nic takiego nie było, zapytaj kolegę, zanim wpiszesz hasło. |
| Brakuje: serwer LisekMovie | Kolega musi go najpierw zainstalować. Potem uruchom program jeszcze raz. |
| Brak programu ssh | Windows: Ustawienia → System → Funkcje opcjonalne → dodaj „Klient OpenSSH”. |

Cofnięcie wszystkiego: w folderze panelu wpisz `npm run host-setup -- --remove`.
