# Panel na maszynie z serwerem, przez całą dobę

Panel działa wtedy na maszynie z serwerem LisekMovie, a nie na laptopie. Uruchamia się sam po jej restarcie, sam się aktualizuje i widać go tylko przez WireGuard. Instalator działa na Ubuntu, Xubuntu i Debianie.

W przykładach `10.8.0.1` to adres maszyny w WireGuardzie, a `lisek` to login. Wpisz swoje.

## Zanim zaczniesz

- **Zgoda właściciela maszyny.** Administrator maszyny może odczytać pliki panelu, także tokeny GitHuba. Zrób dla panelu osobne tokeny z małymi uprawnieniami.
- **Hasło i kod 2FA na Twoim koncie.** Klucze dostępu (Windows Hello, telefon) działają tylko pod `http://localhost` albo HTTPS, więc pod adresem z WireGuarda ich nie użyjesz. Jeśli Twoje konto ma tylko klucz, zaproś najpierw samego siebie jako drugiego administratora (**Ustawienia → Osoby i role**) i załóż konto z hasłem.

## 1. Zapisz panel z laptopa do pliku

**Ustawienia → Kopie i aktualizacja → Przenieś na inny komputer**. Wymyśl hasło do pliku i zapisz plik `.lmpanel`. Są w nim konta, ustawienia, historia, tokeny i klucze do maszyny.

## 2. Zainstaluj panel na maszynie

Na laptopie otwórz PowerShell i połącz się z maszyną:

```sh
ssh lisek@10.8.0.1
```

Pobierz instalator i sprawdź maszynę. To niczego nie zmienia:

```sh
curl -fsSLo panel-install.sh https://raw.githubusercontent.com/PrzemolDev/LisekMovie-Panel/main/deploy/linux/install.sh
sudo bash panel-install.sh --check
```

Gdy na końcu jest „Można instalować”, uruchom:

```sh
sudo bash panel-install.sh
```

Trwa to kilka minut. Na końcu zobaczysz adres panelu i **kod pierwszego uruchomienia**.

Panel używa portu 3131. Inny port: `--port 3200`. Gdy instalator nie znajdzie WireGuarda albo znajdzie kilka adresów, dopisz `--address 10.8.0.1`.

## 3. Wczytaj plik

1. Na laptopie z włączonym WireGuardem otwórz `http://10.8.0.1:3131`.
2. Rozwiń **Mam plik z panelu na innym komputerze**, wpisz kod, wybierz plik i podaj jego hasło.
3. Zaloguj się tą samą nazwą, hasłem i kodem 2FA. **Maszyna** działa od razu.

## 4. Wyłącz panel na laptopie

Zrób to dopiero, gdy nowy panel działa. Inaczej powiadomienia będą przychodzić podwójnie.

1. W folderze panelu na laptopie uruchom `npm run autostart -- off`.
2. Prawy przycisk na ikonie lisa przy zegarze → **Zakończ**.
3. Skasuj plik `.lmpanel`.

## 5. Zaproś drugą osobę

**Ustawienia → Osoby i role**: wybierz rolę i utwórz zaproszenie. Zrób to w panelu otwartym pod nowym adresem, bo ten adres trafia do linku. Link działa raz, przez 48 godzin, a druga osoba też musi mieć WireGuard.

## Co się zmienia

- **Komputer** pokazuje maszynę z serwerem zamiast laptopa. Terminala i plików laptopa tam nie ma.
- Gdy maszyna albo jej internet padnie, panel też nie działa i nie wyśle powiadomienia.
- Panel ma mniejszy priorytet niż serwer, więc przy dużym obciążeniu ustępuje filmom.

## Przydatne komendy na maszynie

| Co | Komenda |
| --- | --- |
| Czy działa | `systemctl status lisekmovie-panel` |
| Uruchom ponownie (i pobierz nową wersję) | `sudo systemctl restart lisekmovie-panel` |
| Odnów agenta (gdy panel o to prosi po aktualizacji) | `cd /opt && sudo runuser -u lisekpanel -- env HOME=/opt/lisekmovie-panel/home /opt/lisekmovie-panel/node/bin/node /opt/lisekmovie-panel/app/scripts/host-setup.mjs` |
| Odnów pomocnika administratora | to samo z `--root` na końcu |
| Dziennik | `sudo journalctl -u lisekmovie-panel -n 50` |
| Napraw instalację | `sudo bash panel-install.sh` (konta i ustawienia zostają) |
| Usuń panel z maszyny | `sudo bash panel-install.sh --remove` |
| Nikt nie może się zalogować | `cd /opt && sudo runuser -u lisekpanel -- /opt/lisekmovie-panel/node/bin/node /opt/lisekmovie-panel/app/scripts/rescue.mjs` |

## Co instalator robi na maszynie

- Zakłada użytkownika `lisekpanel` bez praw administratora i folder `/opt/lisekmovie-panel`. Panel może pisać tylko w nim.
- Pobiera tam własną kopię Node.js z nodejs.org i sprawdza jej sumę kontrolną. Node.js serwera LisekMovie zostaje nietknięty.
- Doinstalowuje `git`, `curl` i klienta SSH, jeśli ich nie ma.
- Dodaje usługę `lisekmovie-panel`. Gdy zapora `ufw` jest włączona, otwiera port tylko dla sieci WireGuard.
- Nie zmienia ustawień WireGuarda ani serwera LisekMovie i ich nie restartuje.
