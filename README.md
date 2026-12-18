# LisekMovie Panel

Internal status and management panel for the LisekMovie project: one page that shows, in plain Polish, whether every LisekMovie app is OK, what every GitHub Actions run did, which version each app is on, and what needs attention.

- **Who it is for:** someone who does not code. Every status has a plain-language verdict (✅ / ⚠️ / ❌), a "what next" hint, and a **?** tooltip. A glossary with LisekMovie examples is built in.
- **What it shows (stage 1):** project summary, "needs attention" list, app cards, versions (code, README, tag, release) with mismatch warnings, CI status per workflow, releases with notes, files, SHA-256 checksums and downloads, version comparison, timeline, open PRs and issues, dormant repos.
- **Security:** login required (argon2id password + TOTP 2FA + one-time recovery codes, first-run wizard with a console code, no default password). GitHub token only on the server. Read-only by default.

Start here: **[docs/INSTRUKCJA.md](docs/INSTRUKCJA.md)** (Polish, step by step). Server setup: [docs/WDROZENIE-VPS.md](docs/WDROZENIE-VPS.md).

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
