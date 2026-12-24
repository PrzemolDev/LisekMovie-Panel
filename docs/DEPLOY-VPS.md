# LisekMovie Panel on a server (VPS), HTTPS only

On a server the panel runs in Docker behind Caddy, which gets the HTTPS certificate by itself. The panel's own port is never exposed to the internet; only ports 80 (redirect to HTTPS) and 443 are open.

For a panel that only you and people in your WireGuard network open, without a domain, use the installer in [PANEL-NA-SERWERZE.md](PANEL-NA-SERWERZE.md) (Polish) instead.

## What you need

- A Linux server with Docker (including `docker compose`).
- A domain or subdomain (e.g. `panel.example.com`) with an **A** record pointing at the server's IP address.
- A read-only GitHub token (see [USER-GUIDE.md](USER-GUIDE.md), step 3).

## Steps

```sh
git clone https://github.com/PrzemolDev/LisekMovie-Panel.git
cd LisekMovie-Panel
cp .env.example .env
nano .env        # set GITHUB_TOKEN=... and PANEL_DOMAIN=panel.example.com
docker compose up -d --build
docker compose logs panel | grep -A2 "Kod pierwszego"   # first-run code for the setup wizard
```

Then open `https://panel.example.com` and create the account (first-run code, password, 2FA, recovery codes).

For optional features (actions, notifications, LisekMovie server, GitHub sign-in) set the matching lines in `.env` as described in [USER-GUIDE.md](USER-GUIDE.md) and run `docker compose up -d` again. For GitHub sign-in the callback URL is `https://panel.example.com/login/github/callback`.

## Backups

The `backup` service copies the database once a day into the `panel-backups` volume and keeps the last 14 days. To copy the backups to your computer:

```sh
docker compose cp backup:/backups ./panel-backups
```

Restore: stop the panel (`docker compose stop panel`), copy the chosen file as `/data/panel.db` into the `panel-data` volume, start it again (`docker compose start panel`).

The panel also makes its own daily copy in `/data/backups` and can bring one back from **Ustawienia → Kopie**. When you load a `.lmpanel` file from another computer there, the settings from its `.env` are only listed: set them in `.env` next to `docker-compose.yml` yourself.

## Nobody can sign in

```sh
docker compose exec panel node --disable-warning=ExperimentalWarning scripts/rescue.mjs
```

It prints a link that works once, for an hour, to make a new administrator account. Remove the old one afterwards in **Ustawienia → Osoby i role**.

## Updating

```sh
git pull
docker compose up -d --build
```

The "update and restart" button in Settings is only for Git installs on a desktop; in Docker the page shows these commands instead.

## Security

- The session cookie is `HttpOnly`, `SameSite=Strict` and `Secure` (over HTTPS).
- The panel sends CSP, `X-Frame-Options: DENY` and HSTS headers.
- The GitHub token lives only in `.env` on the server; the browser never gets it.
- Sign-in: password (argon2id) + 2FA code, at most 5 failed attempts per 15 minutes.
