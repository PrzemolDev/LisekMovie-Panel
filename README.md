<p align="center">
  <img src="docs/assets/github/banner.webp" alt="LisekMovie Panel" width="100%" />
</p>

<h1 align="center">LisekMovie Panel</h1>

<p align="center">
  <strong>Every LisekMovie app, build and release on one page.</strong><br />
  Internal status panel for the LisekMovie project: SvelteKit · SQLite · GitHub API, in plain Polish
</p>

<p align="center">
  <a href="https://github.com/PrzemolDev/LisekMovie-Panel/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/PrzemolDev/LisekMovie-Panel/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-22.13%2B-5fa04e?logo=nodedotjs&logoColor=white" />
  <img alt="SvelteKit" src="https://img.shields.io/badge/SvelteKit-Svelte%205-ff3e00?logo=svelte&logoColor=white" />
  <img alt="SQLite" src="https://img.shields.io/badge/storage-SQLite-555" />
  <img alt="Login" src="https://img.shields.io/badge/login-password%20%2B%202FA-bda24d" />
  <img alt="Language" src="https://img.shields.io/badge/UI-Polski-555" />
</p>

<p align="center">
  <a href="docs/INSTRUKCJA.md">Jak uruchomić (PL)</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/WDROZENIE-VPS.md">VPS</a> ·
  <a href="#development">Development</a>
</p>

---

Internal status and management panel for the LisekMovie project: one page that shows, in plain Polish, whether every LisekMovie app is OK, what every GitHub Actions run did, which version each app is on, and what needs attention.

- **Who it is for:** someone who does not code. Every status has a plain-language verdict (✅ / ⚠️ / ❌), a "what next" hint, and a **?** tooltip. A glossary with LisekMovie examples is built in.
- **What it shows:** project summary and "needs attention" list, app cards, versions (code, README, tag, release) with mismatch warnings, CI per workflow with a 14-day chart, a page per run (failed step explained, GitHub error annotations, jobs per machine, queue time, artifacts), releases with notes, files, SHA-256 and downloads, version comparison, timeline, PRs and issues, repo health (Dependabot alerts and updates, licence, docs), and app/server compatibility (live server version and feature flags vs. each app's `compat.json`).
- **Actions (optional, off by default):** re-run failed / all, cancel, start `workflow_dispatch` workflows with their inputs; each one confirmed in the page and written to the audit log.
- **Notifications:** Discord, HTTPS webhook (HMAC-signed) or e-mail (SMTP) when tests break or recover and when a version is released; quiet hours.
- **Updates itself** when installed with `git clone` (on start, or from Settings).
- **Security:** login required (argon2id password + TOTP 2FA + one-time recovery codes, first-run wizard with a console code, no default password; optional sign in with a linked GitHub account). GitHub token only on the server. Read-only by default.

Start here: **[docs/INSTRUKCJA.md](docs/INSTRUKCJA.md)** (Polish, step by step). Server setup: [docs/WDROZENIE-VPS.md](docs/WDROZENIE-VPS.md).

## Screenshots

<p align="center">
  <img src="docs/assets/screens/overview.jpg" alt="Overview: one sentence with the project state, app cards, recent events" width="72%" />
  <img src="docs/assets/screens/phone.jpg" alt="Overview on a phone" width="24%" />
</p>
<p align="center">
  <img src="docs/assets/screens/app.jpg" alt="App page: CI, versions, what is waiting for a release" width="32%" />
  <img src="docs/assets/screens/ci.jpg" alt="Tests (CI): every run explained, GitHub cancellations told apart from real errors" width="32%" />
  <img src="docs/assets/screens/releases.jpg" alt="Versions and releases: notes, files, SHA-256, compare" width="32%" />
</p>

## Quick start

```sh
npm run panel          # installs, builds and starts on http://localhost:3000 (localhost only)
```

On Windows you can double-click `start-panel.bat`. Needs Node.js 22.13+ (LTS recommended).

## Development

```sh
npm run mock           # fake GitHub API on :5181 from tests/fixtures/github
GITHUB_API_URL=http://127.0.0.1:5181 npm run dev
npm test               # unit tests
npm run build && npm run test:smoke
```

Stack: SvelteKit 5 (adapter-node) + SQLite (built-in `node:sqlite`). No native modules, so it installs the same on Windows, macOS and Linux.
