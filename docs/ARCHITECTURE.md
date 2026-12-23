# Architecture

LisekMovie Panel is one SvelteKit application (Svelte 5, adapter-node): the same Node.js process serves the pages, runs the background loop that talks to GitHub and keeps its state in one SQLite file. There is no separate backend, queue or database server.

```
browser ──HTTPS/HTTP──▶ SvelteKit (pages + form actions + /api/*)
   ▲                         │
   └──── SSE /api/events ◀── collector (background loop) ──▶ GitHub REST API (ETag cache)
                             │                          └──▶ LisekMovie server (/api/health, /api/client/hello, stats)
                             ▼
                        SQLite (data/panel.db): users, sessions, settings, repo list, HTTP cache, audit log
```

## Data flow

1. `src/lib/server/app.js` creates one shared instance of everything on first use: database, GitHub client, collector, login limiter, updater, notifier, server probe.
2. The **collector** (`collector.js`) asks GitHub about every repository on the list, every `pollSeconds` (faster while runs are in progress). Slow data (releases, tags, version files, README, commits, PRs, issues, health, `compat.json`, release notes) is refreshed only after a push or every 10 minutes; CI runs every cycle.
3. Raw answers are turned into plain-language verdicts by **pure functions** in `analyze.js` (no network, no database, unit-tested). The result is one in-memory **snapshot**.
4. Pages read the snapshot in their `load` functions. Open pages get a new snapshot over **SSE** (`/api/events`) and re-run `load`.
5. Write actions are SvelteKit form actions. They re-check permissions and state on the server, call GitHub with the write token and write an audit entry.

The GitHub client (`github.js`) caches responses with ETags in SQLite (a `304` does not count against the rate limit), limits concurrency, tracks the rate limit and turns errors into plain words (`explainWriteError` for refused actions, using GitHub's own message).

## Source layout

| Path | What it is |
| --- | --- |
| `src/hooks.server.js` | Session check on every request, security headers (CSP, frame, HSTS), redirect to `/setup` or `/login`. |
| `src/lib/server/app.js` | Wires the shared services together from environment variables. |
| `src/lib/server/db.js` | SQLite schema, migrations, settings, audit log. |
| `src/lib/server/auth.js` | argon2id passwords, TOTP, recovery codes, sessions, login rate limit. |
| `scripts/rescue.mjs` | Way back in when nobody can sign in: a one-time administrator invitation made at the panel's own computer. |
| `src/lib/server/oauth.js` | Optional GitHub sign-in for one linked account. |
| `src/lib/server/github.js` | REST client: ETag cache, rate limit, concurrency, errors in plain words. |
| `src/lib/server/collector.js` | Background loop that builds the snapshot. |
| `src/lib/server/analyze.js` | Pure logic: run state, cancel causes, failure explanations, versions and semver, CI verdicts, attention list, CI statistics, release readiness, compatibility matrix. |
| `src/lib/server/actions.js`, `dispatch.js` | Re-run / cancel, `workflow_dispatch` inputs read from the workflow YAML. |
| `src/lib/server/health.js` | Dependabot alerts and updates, community profile, docs checklist. |
| `src/lib/server/lisekserver.js` | Probe of the LisekMovie server: version, feature flags, watch statistics. |
| `src/lib/server/host.js` | Server machine monitor over SSH (key restricted to the agent), 24 h history, restart/update, alerts. Agent: `deploy/host-agent/lisek-host-agent.sh`; setup: `scripts/host-setup.mjs`. See [HOST-MONITOR.md](HOST-MONITOR.md). |
| `src/lib/server/pc.js`, `deploy/pc-agent/lisek-pc.ps1` | The owner's computers: state, live numbers, history, warnings. The agent is one PowerShell script, started directly on the panel's own computer and over SSH on others. |
| `src/lib/server/pc-access.js`, `pc-gate.js` | Three locks before terminal, files and power: the switch (off by default), a passkey or 2FA code valid for 15 minutes without use, and a refusal when the panel can be reached from the internet. Every route goes through `openPc`. |
| `src/lib/server/pc-shell.js`, `pc-files.js`, `zip.js`, `send-file.js` | PowerShell/cmd through `node-pty` (sessions, recording and audit in `terminal.js`), files with the Recycle Bin, folders as a zip, downloads that can be resumed. |
| `src/lib/server/pc-remote.js`, `deploy/pc-agent/podlacz.ps1` | Other Windows computers: the connect code, the panel's own SSH key (`data/pc_key`), pinned host keys, Wake-on-LAN. The script makes a standard account whose key can start only the agent (`ForceCommand`); there the agent answers only `status`, `live`, `errors` and `power`. |
| `src/lib/server/diagnose.js`, `repair.js`, `cleanup.js` | Diagnostics checks, the repairs behind their buttons (plan, consent, run, check again), disk cleanup shared with the Dysk page. |
| `src/lib/server/incidents.js` | History of failures on the machine, fed by every look of the monitor. |
| `src/lib/server/watching.js` | "Is anyone watching now?" from the server's sessions, or estimated from connections and upload. |
| `src/lib/server/notify.js` | Event detection, Discord / webhook (HMAC) / e-mail, quiet hours with a queue. |
| `src/lib/server/update.js` | "Is there a newer panel?" for Git installs; exit code 75 asks the launcher to update. Also what blocks an update and the copy made before clearing it. |
| `src/lib/server/backups.js` | Copies of the panel's own database (daily, by hand, before a restore), bringing one back, and the encrypted `.lmpanel` file for another computer. A new database is staged in `data/restore/` and put in place before the next start opens it. |
| `src/lib/server/own-alerts.js` | Alerts about the panel itself: a GitHub token that is about to expire, a daily copy that failed. |
| `src/lib/server/defaults.js` | Starting repository list and settings (both editable in the panel). |
| `src/lib/glossary.js`, `format.js`, `notes.js` | Shared by server and browser: glossary and help texts, Polish formatting, release notes to safe blocks. |
| `src/lib/components/` | UI pieces: `Help` (the **?** tooltip), `Verdict`, `Status`, `Confirm`, `CiChart`, `CopyText`, cards, timeline. |
| `src/lib/components/look/`, `src/look.css` | The modern look of every page outside Maszyna: header card, facts, metrics, charts, settings sub-tabs. |
| `scripts/panel.mjs` | Launcher for desktops: Node version check, `.env` from the example, `git pull`, install, build when needed, start, restart on exit code 75. |
| `scripts/panel-update.mjs` | Safe updates for the launcher: keeps the working build and libraries, copies the database, goes back when a new version does not build or start. State in `data/update-state.json`. |
| `scripts/backup.mjs` | Consistent copy of the SQLite database. |
| `tools/mock-github.mjs` | Fake GitHub API from fixtures (with ETags and rate-limit headers); `--gh --record` fills missing fixtures through `gh api`. |
| `tests/` | Unit tests (`node:test`), smoke test against the built panel and the mock, browser tests (`visual`, `passkey`, `repair` with a stand-in machine), GitHub fixtures. |
| `Dockerfile`, `docker-compose.yml`, `deploy/Caddyfile` | VPS deployment: panel + Caddy (HTTPS) + daily backup. |

## Routes

URLs are Polish because they are part of the interface.

| Route | Page |
| --- | --- |
| `/` | Overview (Przegląd) |
| `/ci` | Tests (CI): all runs, chart, statistics |
| `/run/[owner]/[repo]/[id]` | One run: jobs, failed steps, annotations, artifacts, actions, copy for Claude |
| `/app/[owner]/[repo]` | One app: CI, versions, unreleased changes, manual workflows |
| `/wydania` | Versions and releases: notes, files, compare, ready to release, release action |
| `/aktywnosc` | Activity: commits, pull requests, issues, quiet repositories |
| `/zgodnosc` | Server and compatibility (menu label "Serwer") |
| `/maszyna` | Server machine: CPU, RAM, disk, temperature, service, 24 h charts, restart/update (menu label "Maszyna") |
| `/komputer`, `/komputer/[pc]/…`, `/komputer/dodaj` | The owner's computers: list, state, terminal, files, tools, security, connecting another one |
| `/zdrowie` | Repository health |
| `/pomoc` | Help and glossary |
| `/ustawienia` | Settings: front page with the security checklist, account, people, repositories, machine, notifications, look, copies and update, log and thresholds |
| `/setup`, `/login`, `/logout` | First-run wizard and sign-in |
| `/api/events`, `/api/refresh`, `/api/compare`, `/api/mode`, `/api/watching`, `/api/active`, `/api/waiting` | SSE stream, manual refresh, version compare, simple/advanced mode, who is watching, "somebody is here", the action that waits its 30 seconds |

## Conventions

- Code, comments, commits and docs are in English. Text shown in the interface is written in Polish, for non-programmers: every status says what happened and what to do next.
- Two looks: every page outside Maszyna has a modern look (default) and the classic one, chosen with the button at the top right. The cookie `lmp_look` (`modern` / `classic`, set through `/api/mode`) is read on the server, so the page never flashes the other look. A page keeps both in one file: shared parts are snippets, `data.look` picks the layout. The classic layout stays as it was; add new things to both, or say why not. Maszyna has its own switch, kept in the browser.
- Settings in the modern look have a front page (`src/lib/server/settings-home.js`: the security checklist and the state of each section) and one section at a time (`/ustawienia?zakladka=…`). `src/lib/settings-map.js` holds the sections, what the search finds and the old addresses, which still work. Account and people (`src/lib/components/settings/`) are the same in both looks.
- Every way of signing in ends in `signIn` (`src/lib/server/sessions.js`): it notes the device and tells the owner about a new one. `/api/active` says that somebody is using the page, for signing out after a while without use.
- `app().actionsEnabled` is false when `PANEL_ACTIONS` is off or an administrator locked all actions; answer with `actionsOff()`, which says which of the two it is. The most dangerous actions pass `wait` to `machineAct`: they run after 30 seconds (`src/lib/server/delayed.js`, in memory, one at a time) unless somebody calls them off (`/api/waiting`).
- Interface languages: Polish and English. `src/lib/i18n.js` picks the language (cookie `lmp_lang` set in Settings, otherwise the browser's `Accept-Language`, which follows the system, otherwise English) and translates. English lives in `src/lib/i18n/en.js`, keyed by the Polish text; text built at run time uses templates with numbered gaps (`{0} min temu` → `{0} min ago`). Components call `const tr = useTr()` and wrap shown text and `{expressions}` in `tr(...)`; a text without an entry is shown in Polish. After adding or changing interface text, run `npm run i18n` to list texts with no English and add them to the dictionary (`--unused` lists entries no longer used). Another language = one more dictionary file plus its code in `pickLang`.
- Logic that can be pure goes into `analyze.js` and gets a unit test.
- Nothing about the LisekMovie repositories is hard-coded beyond the editable defaults.
- Secrets come only from environment variables and never reach the browser.
