# LisekMovie Panel na serwerze (VPS), tylko przez HTTPS

Na serwerze panel działa w Dockerze, za Caddy, który sam zdobywa certyfikat HTTPS. Port panelu nie jest wystawiony do internetu; z zewnątrz dostępne są tylko porty 80 (przekierowanie na HTTPS) i 443.

## Czego potrzebujesz

- Serwer z Linuksem i zainstalowanym Dockerem (z `docker compose`).
- Domenę albo subdomenę (np. `panel.twojadomena.pl`) z rekordem **A** wskazującym na adres IP serwera.
- Token GitHuba tylko do odczytu (jak w [INSTRUKCJA.md](INSTRUKCJA.md), punkt 3).

## Kroki

```sh
git clone https://github.com/PrzemolDev/LisekMovie-Panel.git
cd LisekMovie-Panel
cp .env.example .env
nano .env        # wpisz GITHUB_TOKEN=... oraz PANEL_DOMAIN=panel.twojadomena.pl
docker compose up -d --build
docker compose logs panel | grep -A2 "Kod pierwszego"   # kod do kreatora pierwszego uruchomienia
```

Potem otwórz `https://panel.twojadomena.pl` i załóż konto (kod pierwszego uruchomienia, hasło, 2FA, kody odzyskiwania).

## Kopie zapasowe

Usługa `backup` raz dziennie kopiuje bazę do wolumenu `panel-backups` i trzyma ostatnie 14 dni. Żeby skopiować kopie na swój komputer:

```sh
docker compose cp backup:/backups ./kopie-panelu
```

Przywracanie: zatrzymaj panel (`docker compose stop panel`), skopiuj wybrany plik jako `/data/panel.db` w wolumenie `panel-data`, uruchom (`docker compose start panel`).

## Aktualizacja

```sh
git pull
docker compose up -d --build
```

## Bezpieczeństwo

- Ciasteczko sesji ma flagi `HttpOnly`, `SameSite=Strict` i `Secure` (przez HTTPS).
- Panel wysyła nagłówki CSP, `X-Frame-Options: DENY` i HSTS.
- Token GitHuba jest tylko w pliku `.env` na serwerze; przeglądarka nigdy go nie dostaje.
- Logowanie: hasło (argon2id) + kod 2FA, limit 5 nieudanych prób na 15 minut.
