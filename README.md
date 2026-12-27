<p align="center">
  <img src="docs/assets/github/banner.webp" alt="LisekMovie Panel" width="100%" />
</p>

<h1 align="center">LisekMovie Panel</h1>

<p align="center">
  <strong>Every LisekMovie app, build and release on one page.</strong><br />
  Status and management panel for the LisekMovie project · SvelteKit · SQLite · GitHub API
</p>

<p align="center">
  <a href="https://github.com/PrzemolDev/LisekMovie-Panel/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/PrzemolDev/LisekMovie-Panel/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-22.13%2B-5fa04e?logo=nodedotjs&logoColor=white" />
  <img alt="SvelteKit" src="https://img.shields.io/badge/SvelteKit-Svelte%205-ff3e00?logo=svelte&logoColor=white" />
  <img alt="SQLite" src="https://img.shields.io/badge/storage-SQLite-555" />
  <img alt="Login" src="https://img.shields.io/badge/login-password%20%2B%202FA-bda24d" />
  <img alt="UI language" src="https://img.shields.io/badge/UI-Polish%20%C2%B7%20English-555" />
</p>

<p align="center">
  <a href="docs/USER-GUIDE.md">User guide</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="docs/DEPLOY-VPS.md">VPS</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a>
</p>

---

One page that shows whether every LisekMovie app is OK, what every GitHub Actions run did, which version each app is on, and what needs attention. It is written for someone who does not code: the interface is in plain Polish or English (it follows the system language), every status has a verdict (✅ / ⚠️ / ❌), a "what next" hint and a **?** tooltip, and a glossary with LisekMovie examples is built in.

## Features

- **Overview**: one sentence with the project state, a "needs attention" list, app cards, a timeline of releases, commits and CI results with filters.
- **CI (GitHub Actions)**: every run of every repository with status, branch or tag, trigger, duration and queue time; real failures told apart from runs cancelled by GitHub (e.g. no macOS ARM runner) or replaced by a newer push; a 14-day chart; statistics per workflow (pass rate, average time), the most common failure reasons in plain words, and machine time per app.
- **Run page**: jobs grouped by machine, the failed step explained, GitHub's error annotations, artifacts with expiry, and a **copy for Claude** button that puts a ready bug report on the clipboard.
- **Versions and releases**: version in the code, README, newest tag and newest release, with mismatch warnings; release notes, files, SHA-256 and download counts; changes since the last release with a semver suggestion; comparing two versions; a **ready to release?** checklist (new changes, bumped version, green tests on the newest commit, release notes file).
- **Activity**: commits (human or Claude), open pull requests and issues, quiet repositories.
- **Server and compatibility**: the live LisekMovie server version and feature flags against each app's `compat.json`, plus optional watch statistics.
- **Server machine (Maszyna)**: CPU, RAM, disks, temperature, battery, network and the server process of the machine that runs LisekMovie, live view and history up to a year, alerts; server start/stop/update with backup, settings form, database backup/restore, system updates, services, Docker, network and firewall, scheduled tasks, diagnostics, a file manager with trash (never deletes media by itself), library refresh, and an optional browser terminal. Over SSH with keys that can run only an allowlisted agent and root helper ([docs/HOST-MONITOR.md](docs/HOST-MONITOR.md)).
- **Films and series**: add films by dragging them in; the panel recognises the title and episode, reads quality, length and Polish voice-over, dubbing or subtitles from the file, compares it with the one you already have, sends it in checked pieces that resume after a break, and confirms that the server shows it. Files put on the machine in another way wait in a "Do dodania" list for one click. A library page shows problems, duplicates, space with a forecast and what plays on which device. Nothing is replaced, renamed or deleted without you.
- **Computer (Komputer)**: your own computers next to the server. The one the panel runs on needs no setup: processor, memory, disks, GPU, battery, network, programs and charts; and, off until an administrator turns them on and confirms with a passkey or 2FA, a PowerShell/cmd terminal, files (browse, preview, upload, download, Recycle Bin), restart/sleep/shutdown, a screenshot, cleaning, updates and system errors. Another Windows computer connects (and is removed) with one command and shows its state, errors and power switch, with Wake-on-LAN. Refused when the panel can be reached from the internet ([docs/KOMPUTER.md](docs/KOMPUTER.md), in Polish).
- **Panel backups**: a daily copy of the panel itself, restore with one button, one password-protected file to move it to another computer, and a reminder before the GitHub token expires.
- **People and roles**: invite others as viewer, operator or administrator; critical actions ask for 2FA.
- **Audit log** (`/dziennik`): every sign-in and change, with filters and CSV export.
- **Public status page** (`/status`, off by default): is the server up, uptime per day, a note for viewers, and `/status/json`.
- **Health**: Dependabot alerts and updates, licence, README, docs, with a plain "to do" list.
- **Actions** (off by default): re-run failed or all jobs, cancel, start `workflow_dispatch` workflows with their inputs, and **release a version** (creates the tag; the app's release workflow does the rest). Each action asks for confirmation, is checked again on the server and is written to the audit log.
- **Notifications**: Discord, HMAC-signed HTTPS webhook or e-mail when tests break or recover and when a version is released, with quiet hours.
- **Polish and English**: the interface follows the system (browser) language; change it in Settings → Wygląd / Appearance or in the phone's "More" menu.
- **Live**: polls GitHub with ETags (cheap on the rate limit) and pushes updates to the browser over SSE; shows the remaining API limit.
- **Self-update**: a Git install updates itself on start or from Settings.
- **Security**: login required (passkeys / WebAuthn, or argon2id password + TOTP 2FA with one-time recovery codes and an optional 30-day remembered computer; invites as a link or QR code; the list of signed-in devices, a message about a new one, sign-out after inactivity, "lock all actions" and 30 seconds to call off the most dangerous ones; first-run wizard with a console code, no default password; optional GitHub sign-in for one linked account). The GitHub token stays on the server. Read-only by default.

The repository list (by default the server, Desktop, Android, iOS and the 10 metadata plugins of `LisekMovieApp`) is edited in Settings; nothing about the repositories is hard-coded.

## Quick start

Needs Node.js 22.13 or newer (LTS recommended).

```sh
git clone https://github.com/PrzemolDev/LisekMovie-Panel.git
cd LisekMovie-Panel
npm run panel          # installs, builds and starts on http://localhost:3000 (localhost only)
```

On Windows, double-click `start-panel.bat` instead, or `npm run tray` for a tray icon without a console window (`npm run autostart -- on` starts it with Windows). The first start creates `.env` from `.env.example`; follow the setup wizard, which also asks for a read-only GitHub token. Step by step for non-programmers: **[docs/USER-GUIDE.md](docs/USER-GUIDE.md)**. On a server inside a WireGuard network: [docs/PANEL-NA-SERWERZE.md](docs/PANEL-NA-SERWERZE.md) (Polish); on a public VPS: [docs/DEPLOY-VPS.md](docs/DEPLOY-VPS.md).

## Configuration

All settings are environment variables in `.env` (see [.env.example](.env.example)). Everything else (repository list, thresholds, notifications, simple/advanced mode) is set in the panel.

| Variable | Purpose |
| --- | --- |
| `GITHUB_TOKEN` | Read-only GitHub token, also set in the wizard or in Settings. Without it GitHub allows 60 requests per hour. |
| `PORT`, `PANEL_HOST`, `DATA_DIR`, `ORIGIN` | Port (default 3000), listen address (default `127.0.0.1`), database folder (default `data`), public URL behind HTTPS. |
| `PANEL_ACTIONS`, `GITHUB_WRITE_TOKEN` | Turn on write actions (`1`) and the token used only for them. |
| `PANEL_AUTO_UPDATE` | Git install: pull a newer panel on start (`1`, default) or not (`0`). |
| `SMTP_URL`, `SMTP_FROM` | Mail server for e-mail notifications. |
| `LISEK_SERVER_URL`, `LISEK_STATS_KEY` | LisekMovie server for the compatibility page; optional `stats` API key. |
| `LISEK_HOST_SSH`, `LISEK_HOST_SSH_PORT`, `LISEK_HOST_NAME` | Server machine for the Maszyna page (`npm run host-setup`). |
| `PANEL_TERMINAL`, `PANEL_TERMINAL_MINUTES`, `PANEL_TERMINAL_IDLE_MINUTES` | Browser terminal on the server machine (`1`, needs `npm run host-setup -- --terminal`), session and idle limits. |
| `PANEL_PUBLIC_STATUS`, `PANEL_STATUS_TITLE` | Public `/status` page without sign-in (`1`) and its title. |
| `TMDB_API_KEY` | Optional free TMDB key: posters, descriptions and lengths when adding films. Easier to set in Settings → Filmy i seriale. |
| `DISCORD_AVATAR_URL` | Avatar of the Discord notifications. |
| `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` | Optional sign-in with a linked GitHub account. |
| `PANEL_DOMAIN` | Docker Compose only: the domain Caddy gets a certificate for. |

Development and test only: `GITHUB_API_URL` (e.g. the mock), `GITHUB_OAUTH_URL`, `PANEL_SETUP_CODE` (fixed first-run code), `PANEL_NO_COLLECTOR`, `PANEL_NO_BROWSER`.

## Development

```sh
npm install
npm run mock                                     # fake GitHub API on :5181 from tests/fixtures/github
GITHUB_API_URL=http://127.0.0.1:5181 npm run dev
npm test                                         # unit tests (node:test)
npm run check                                    # svelte-check (types)
npm run build && npm run test:smoke              # starts the built panel against the mock
npx playwright install chromium && npm run test:visual   # every page in a browser: phone + desktop, both modes and themes
npm run test:files && npm run test:library       # adding films and the library page against a stand-in machine
npm run test:pc                                  # the Komputer pages against a stand-in for a Windows laptop
npm run test:pc-windows                          # the same parts on a real Windows (never restarts or empties anything)
npm run record-fixtures                          # mock that fetches missing fixtures with `gh api` and saves them
npm run i18n                                     # interface texts that have no English yet
```

Look: one design system in `src/app.css` (tokens, dark and light theme, density) with the same palette as the LisekMovie apps (black, `#1a1a1a` cards, brand gold `#bda24d`; see [LisekMovie-Desktop `docs/DESIGN_TOKENS.md`](https://github.com/LisekMovieApp/LisekMovie-Desktop/blob/main/docs/DESIGN_TOKENS.md)), the system UI font with tabular numbers, Lucide icons, components in `src/lib/components/`.

Stack: SvelteKit (Svelte 5, adapter-node) and SQLite through the built-in `node:sqlite`. The only native module is optional (`node-pty`, for the terminal of your own computer), so the panel installs the same way on Windows, macOS and Linux. CI runs tests, type checks, the build and the smoke test on Ubuntu and Windows with Node 22 and 24, plus a Docker build and the visual check (no console errors, nothing wider than a phone screen, touch targets, readable names for every control; screenshots kept as a CI artifact).

How the code is organised: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Code, comments and docs are in English. The interface is written in Polish and translated to English through a dictionary (`src/lib/i18n/en.js`).

## Security

- Nothing is visible without signing in. Passwords are hashed with argon2id; sign-in needs a TOTP code; 5 failed attempts per 15 minutes at most.
- The session cookie is `HttpOnly` and `SameSite=Strict` (and `Secure` over HTTPS). Responses carry CSP, `X-Frame-Options: DENY` and, over HTTPS, HSTS.
- GitHub tokens and other secrets live only in `.env` on the machine running the panel. The browser never receives them, and secrets saved in Settings (webhook URLs) are shown masked.
- Locally the panel listens on `127.0.0.1` only. On a VPS it sits behind Caddy with HTTPS.
- Write actions are off by default, confirmed in the page, re-checked on the server and logged (who, what, when, result).

`.env` and `data/` are in `.gitignore`. Never commit them.

## License

[MIT](LICENSE).

Films are read in the browser with [mediainfo.js](https://github.com/buzz/mediainfo.js) and MediaInfoLib (BSD-2-Clause, Copyright (c) MediaArea.net SARL). With a TMDB key, posters and descriptions come from [TMDB](https://www.themoviedb.org/): this product uses the TMDB API but is not endorsed or certified by TMDB. Without one, numbers of films come from [Wikidata](https://www.wikidata.org/) (CC0).
