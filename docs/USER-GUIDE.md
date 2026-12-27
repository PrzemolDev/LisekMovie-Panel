# LisekMovie Panel: user guide

This guide is for someone who does not write code. The first setup takes about 15 minutes; after that, starting the panel is a double-click.

On your own computer the panel is **only for you**: it opens at `http://localhost:3000` and other devices on the network cannot reach it. To run it on a server, see [DEPLOY-VPS.md](DEPLOY-VPS.md).

The panel is in Polish or English: it follows your system language, and you can switch it in **Ustawienia → Wygląd i język → Język** (Settings → Look and language → Language). Names of buttons and pages below are given in Polish with the English name in brackets where it helps.

## Contents

1. [Install Node.js](#1-install-nodejs-once)
2. [Get the panel](#2-get-the-panel-once)
3. [Create a GitHub token](#3-create-a-github-token-once-about-2-minutes)
4. [First start](#4-first-start)
5. [Create your account](#5-create-your-account-once)
6. [Everyday use](#6-everyday-use)
- [Troubleshooting](#troubleshooting)
- [Actions: re-run, cancel, release](#actions-re-run-cancel-and-release-optional)
- [Notifications](#notifications-optional)
- [LisekMovie server](#lisekmovie-server-optional)
- [Server machine](#server-machine-optional)
- [Adding films and series](#adding-films-and-series)
- [Your own computers](#your-own-computers)
- [People and roles](#people-and-roles)
- [Opening the panel from a phone](#opening-the-panel-from-a-phone-or-another-computer)
- [A second panel on someone else's computer](#a-second-panel-on-someone-elses-computer)
- [Sign in with GitHub](#sign-in-with-github-optional)
- [Updating the panel](#updating-the-panel)
- [Backups](#backups)
- [Moving the panel to another computer](#moving-the-panel-to-another-computer)
- [When the GitHub token is about to expire](#when-the-github-token-is-about-to-expire)

## 1. Install Node.js (once)

Node.js is the program that runs the panel.

1. Go to https://nodejs.org.
2. Click the big **LTS** button and download the Windows installer.
3. Run it and click **Next** until **Finish**. Do not change anything.

## 2. Get the panel (once)

Use Git if you can: then the panel updates itself (see [Updating the panel](#updating-the-panel)). Git is at https://git-scm.com (installer: keep clicking **Next**).

1. Open PowerShell in the folder where the panel should live, e.g. `D:\Claude\LisekMovie`.
2. Type `git clone https://github.com/PrzemolDev/LisekMovie-Panel.git` and press Enter. If Git asks you to sign in, sign in to GitHub in the window that appears.
3. A folder `LisekMovie-Panel` appears.

Without Git: on the repository page click **Code → Download ZIP** and unpack it. It works the same, but updates have to be downloaded by hand.

## 3. Create a GitHub token (once, about 2 minutes)

A token is a "password for programs". The panel uses it only to **read** data from GitHub. Without a token the panel still works, but GitHub then allows only 60 requests per hour.

1. Open https://github.com/settings/personal-access-tokens/new.
2. **Token name**: `LisekMovie Panel`.
3. **Expiration**: short, e.g. **90 days**. When it expires, make a new one the same way.
4. **Resource owner**: `LisekMovieApp` (if only your own account is listed, your own account is fine for reading public repositories).
5. **Repository access**: *Public repositories*, or *Only select repositories* with the LisekMovie repositories ticked.
6. **Permissions**: click **Add permissions** and search for each name in turn (not the word "Repository"): `Actions`, `Contents`, `Issues`, `Pull requests`, `Dependabot alerts`. Tick each one, close the list and set every one to **Read-only** in the table. (*Metadata* is added by itself.) Nothing else, never "Read and write" for this token.
7. Click **Generate token** and copy it (it starts with `github_pat_`).

Never show the token to anyone and never paste it into a chat.

## 4. First start

1. In the panel folder, double-click **`start-panel.bat`**.
2. A black window opens. The first time, the panel downloads its libraries and builds itself (1–2 minutes).
3. The browser opens the panel by itself. If not, go to `http://localhost:3000`.

## 5. Create your account (once)

The panel has no default password. A three-step wizard guides you:

1. **First-run code** (*Kod pierwszego uruchomienia*): shown in the black window (inside a `=====` frame) and saved in `data\KOD-PIERWSZEGO-URUCHOMIENIA.txt`. It makes sure nobody else creates the account before you. Then pick a name and a password (at least 12 characters; 3–4 random words are easiest).
2. **Phone (2FA)**: install an authenticator app (Google Authenticator, Microsoft Authenticator or Aegis), scan the QR code and type the 6 digits.
3. **Recovery codes**: save them (print them or keep them in a password manager). Each one works once, if you lose your phone.

Then the panel asks for the GitHub token from step 3: paste it, click **Przetestuj** (Test) and **Zapisz token** (Save). You can skip this and do it later in **Ustawienia → GitHub i repozytoria**.

## 6. Everyday use

- **Dziennik zdarzeń** (audit log, `/dziennik`, also from Ustawienia): every sign-in and change, with filters by person, kind, result and date, and **Pobierz CSV** for Excel.
- **Public status page** (`/status`, off until `PANEL_PUBLIC_STATUS=1` in `.env`): a plain page anyone can open without signing in: is the server up, since when, uptime for 24 h / 7 / 30 / 90 days, one bar per day, and a note you set (e.g. planned maintenance). `/status/json` gives the same for a widget or a bot. Other people can reach it only where they can reach the panel (on a VPS, or your home network: see [Opening the panel from a phone](#opening-the-panel-from-a-phone-or-another-computer)).

- Start: double-click `start-panel.bat`. Stop: close the black window.
- **Without a window, in the tray (Windows):** `npm run tray` starts the panel in the background with a fox icon next to the clock. Left click opens the panel; right click: **Otwórz panel**, **Uruchom ponownie**, **Pokaż dziennik (log)** (`data\panel.log`), **Uruchamiaj razem z Windows**, **Zakończ**. The icon turns grey and shows a notice when the panel stops.
- **Start with Windows:** `npm run autostart -- on` (or the menu item above) puts a shortcut in the Startup folder: after you sign in, the panel starts quietly as the tray icon, without opening the browser. `npm run autostart -- off` undoes it.
- Sign in: name, password and the 6 digits from your phone. A session lasts 7 days, or shorter when you choose so under **Wyloguj, gdy nic nie robię przez** in your account.
- **Przegląd** (Overview) starts with one sentence: everything works, or how many things need attention, with a plain list under **Do zrobienia** (To do).
- ✅ = all good, ⚠️ = attention, but not a bug in the app, ❌ = something broke. Every item has a "what next" hint.
- The **?** next to a term: hover or tap it for an explanation. The full glossary is under **Pomoc** (Help).
- **Passkeys (sign in with one touch):** Windows Hello, a fingerprint, a phone or a USB key instead of the password and the 2FA code. Add one in **Ustawienia → Konto i bezpieczeństwo → Klucze dostępu** (Settings → Account and security → Passkeys; it asks for your 2FA code once), then click **Zaloguj kluczem dostępu** on the sign-in page. A new person can also create the account with a passkey right away. Browsers allow passkeys only at `http://localhost` or over HTTPS, so on the panel's own computer use `http://localhost:3000` (not `127.0.0.1`); from a phone on the home network (`http://192.168…`) use the password. A passkey works only at the address it was added on. An account made with a passkey has no password: keep two passkeys (e.g. computer and phone); if all are lost, another administrator sends a new invite, or use `odzyskaj-dostep.bat` (see [Troubleshooting](#troubleshooting)). Such an account confirms important actions with its passkey instead of a 2FA code.
- **Settings** (Ustawienia) start with a front page: a search box, the checklist **Bezpieczeństwo panelu** (is the panel safe, with a button that leads to the fix), eight sections with their state and **Zablokuj wszystkie akcje**.
- **Your account** (Ustawienia → Konto i bezpieczeństwo) shows where you are signed in (**Wyloguj** for one place, **Wyloguj wszystkie inne** for all but this one), remembered computers and the last events. **Przenieś na inny telefon** moves the 2FA codes: confirm, scan the new QR code, type a code from the new phone. The old phone works until then.
- **Something looks wrong?** A sign-in from a new device, a changed password, key or 2FA phone sends a notification (kind **Bezpieczeństwo**). If it was not you: change the password, then **Wyloguj wszystkie inne**.
- **Zablokuj wszystkie akcje** (Lock all actions, front page of Settings): the whole panel becomes read-only at once and open terminals close. Only an administrator with a passkey or a code turns actions back on.
- **Remember this computer:** tick **Zapamiętaj ten komputer na 30 dni** when signing in. For 30 days that computer asks only for the password. The list and **Zapomnij** (Forget) are in **Ustawienia → Konto i bezpieczeństwo**; changing the password forgets all.
- **Invite by link or QR code:** **Ustawienia → Osoby i role → Zaproś osobę** shows a link with the code inside and a QR code to scan with a phone. The link uses the address you have the panel open on.
- **The bell** (top right) lists what needs a look. Click ✓ next to an item, or **Oznacz wszystkie jako przeczytane** (Mark all as read), and it stops counting in the bell, the menu badges and the tab title. It comes back by itself if the problem gets worse or changes into another one; **Przeczytane** (Read) shows the hidden ones with a button to restore them. Each person has their own read list.
- **Language:** the panel shows Polish or English, following the language of your system. To choose yourself: **Ustawienia → Wygląd i język → Język** (Settings → Look and language → Language), or on a phone the **Więcej / More** menu.
- **Prosty / Zaawansowany** (Simple / Advanced: at the bottom of the side menu, on a phone in the **Więcej** menu, and in **Ustawienia → Wygląd i język**): simple shows the essentials, advanced adds technical details.
- The page refreshes by itself. The time of the last check is shown at the top (**Połączono · 2 min temu**).

Pages, in two groups of the side menu. **Aplikacje** (Apps): **Przegląd** (overview), **Testy (CI)** (every GitHub Actions run, statistics and the most common failure reasons), **Wersje i wydania** (versions and releases, "ready to release?" checklist), **Aktywność** (commits, pull requests, issues), **Zdrowie** (repository health). **Serwer** (Server): **Serwer** (LisekMovie server and app compatibility), **Maszyna** (the computer it runs on). Below them: **Pomoc** (help and glossary), **Ustawienia** (settings).

## Troubleshooting

| What you see | What to do |
| --- | --- |
| "Potrzebny jest Node.js 22.13 albo nowszy" (Node.js too old) | Install Node.js LTS (step 1) and start again. |
| The black window closes at once | Open PowerShell in the panel folder and type `node scripts\panel.mjs` to see the message. |
| "Brak tokena GitHuba" (no GitHub token) at the top | Paste the token in **Ustawienia → GitHub i repozytoria** (step 3). |
| "Panel nie widzi tego repozytorium" (panel can't see this repository) | The token has no access to it or the name is wrong (Ustawienia → GitHub i repozytoria). |
| Lost the phone | Sign in with a recovery code instead of the 6 digits. |
| Cannot sign in at all (password, phone, passkeys or recovery codes lost) | On the panel's computer double-click `odzyskaj-dostep.bat` (or run `npm run rescue`). It prints a link that works once, for an hour: open it, make a new administrator account under another name and remove the old one in **Ustawienia → Osoby i role**. Settings, history and the connection to the machine stay. |
| A GitHub "Select an account" window on every start | See [Updating the panel](#updating-the-panel). |

## Actions: re-run, cancel and release (optional)

By default the panel only reads. You can let it re-run tests, cancel them, start workflows by hand (e.g. "Sync release notes") and release new versions.

1. Create a second token for writing (see below).
2. In `.env` add the line `PANEL_ACTIONS=1` and restart the panel.
3. In **Ustawienia → GitHub i repozytoria** choose **Do akcji**, paste the token, confirm with a passkey or a 2FA code and click **Zapisz token**.

**Which token.** The LisekMovie repositories belong to the `LisekMovieApp` organization, so the write token must be allowed to write there:

- **Fine-grained token** (preferred): https://github.com/settings/personal-access-tokens/new, **Resource owner** `LisekMovieApp`, the LisekMovie repositories selected, **Actions: Read and write** and, for releasing, **Contents: Read and write**. The organization may need to approve it (organization settings → **Personal access tokens → Pending requests**).
- If **Resource owner** lists only your own account, the organization has fine-grained tokens turned off. Either its owner turns them on (organization settings → **Personal access tokens** → **Allow access via fine-grained personal access tokens**), or you use a **classic token**: https://github.com/settings/tokens/new?scopes=repo,workflow with only **repo** and **workflow** ticked and a short expiry. A classic token can write to all of your repositories, so keep it only in `.env`.

A token whose Resource owner is your own account can read the public repositories but cannot change anything in them. When GitHub refuses an action, the panel says why in plain words and shows GitHub's own message in brackets.

Where the buttons are:

- **Re-run / cancel**: on the page of every run (Testy → click its name).
- **Start a workflow by hand** (*Uruchom ręcznie*): on the app page.
- **Release** (*Wydaj vX.Y.Z*): under **Wersje i wydania**, each app has a **Gotowe do wydania?** (ready to release?) checklist: new changes, version bumped in the code, tests passed on the newest commit, release notes file `docs/releases/vX.Y.Z.md`. When everything is green, the button appears. The panel asks GitHub again about the tests and the newest commit and creates the tag on it; the repository's release workflow then builds and publishes the files, exactly as with a tag pushed from a computer. **Wydanie w drodze** (release on its way) shows each step: tag, GitHub started, files built, release published, files checked against the previous release. When a test has no result, was skipped or could not be read, the checklist says so and there is no button.
- **📋 Skopiuj dla Claude'a** (copy for Claude): on the page of a failed run. It copies a ready bug report (repository, commit, failed job and step, error lines, links) to paste to Claude or a developer. This one needs no write token.

Every action asks "are you sure?" first, says what will happen, and shows who is watching when it would interrupt them. The dangerous ones also ask for a passkey or a 2FA code (stopping the server and releasing a version too). Restarting or turning off the machine and restoring the database wait 30 more seconds: a bar at the top of every page counts down with **Anuluj akcję** (Cancel). Closing the page does not stop the countdown; closing the panel does, and then nothing happens.

Every action is written to **Ustawienia → Dziennik i zaawansowane** (audit log). To switch actions off, set `PANEL_ACTIONS=0`.

## Notifications (optional)

The panel can tell you when tests start failing, recover, or a new version is released. Set it up in **Ustawienia → Powiadomienia**.

- **Discord** (simplest): in your Discord server open **Server Settings → Integrations → Webhooks → New Webhook**, choose a channel, click **Copy Webhook URL** and paste it into the panel. Click **Zapisz** (save), then **Wyślij wiadomość testową** (send a test message).
- **E-mail**: set `SMTP_URL` in `.env` (your mail server; Gmail needs an "app password"), restart the panel and enter your address in the panel.
- **Webhook**: any HTTPS address; the panel signs each message with HMAC (`X-LisekMovie-Signature`).
- **Quiet hours**: e.g. 22:00–08:00. Less important messages wait and come as one summary in the morning. Failures of the server or the machine come at once, unless you untick that.
- **Mention and silence (Discord)**: enter the Discord user IDs of the people to mention (@) when something fails (Discord → User Settings → Advanced → **Developer Mode**, then right-click the name → **Copy User ID**). Everything else arrives without a sound.
- **Weekly report**: one message with the server's uptime, failures, free space, copies and new versions. Choose the day and hour; **Wyślij raport tygodnia teraz** sends one at once. One square is one day: green is fine, orange or red had breaks, black has no data.
- **Buttons under the messages** lead to GitHub or to the panel. The panel's button appears when the panel has an address other computers can open (`ORIGIN` or `PANEL_HOST`), and works where that address does, e.g. with WireGuard on.
- **Alarm when the whole machine goes down**: a panel that runs on the server's machine cannot report that machine's failure. Every 5 minutes it opens an address of an outside service, which writes to Discord when the signal stops:
  1. Make a free account at [healthchecks.io](https://healthchecks.io) and add a check: Period 5 minutes, Grace Time 10 minutes.
  2. In **Integrations** add **Discord** and choose the same channel.
  3. Copy the check's address into **Alarm, gdy padnie cała maszyna** and save. The panel says at once whether the signal got through.

**When a message does not get through.** The panel keeps it and tries again by itself: after 1 minute, then every 5, 15 and 30 minutes, then every hour, for a day, also after a restart. Only the channel that failed is tried again. A wrong address (401, 403, 404) is not tried again until you ask. **Historia wiadomości** (message history) at the bottom of the same page shows each message on each channel: when, what, delivered or not, the number of tries, the reason and the next try. **Ponów** sends one again, **Ponów wszystkie nieudane** all that failed. A delivered message cannot be sent again. "Dostarczona" (delivered) means that Discord, the mail server or the other program accepted it. The history keeps 30 days, 500 messages at most. Messages about accounts are visible to administrators only.

After a broken connection the panel cannot know whether the message arrived, so in rare cases one comes twice. A webhook gets the same number in `X-LisekMovie-Delivery` each time.

Webhook addresses work like passwords: whoever knows one can post to your channel. The panel keeps them to itself and never shows them in full.

## LisekMovie server (optional)

The **Serwer** page shows the version and features of the LisekMovie server your apps connect to, and which app needs what (`compat.json` in each app repository).

- `LISEK_SERVER_URL`: the same address the apps use, e.g. `http://192.168.1.20:8096`. The panel only asks the public `/api/health` and `/api/client/hello`, without signing in.
- `LISEK_STATS_KEY` (optional): an API key with the **stats** scope, created by the server admin (admin panel → API). Read-only; adds watch statistics.

## Server machine (optional)

The **Maszyna** page shows the computer the LisekMovie server runs on (CPU, RAM, disk, temperature, whether the server is running) and lets you fix common problems with buttons: restart or update the server, see why an update failed, fix failed system services, repair what **Diagnostyka** finds with one click, see the history of failures, free disk space with a cleanup wizard that never touches media, back up and restore the database, change server settings, install system updates and restart or shut down the machine. A plain-language step-by-step guide is in the panel under **Pomoc → Maszyna serwera: krok po kroku**. Set `LISEK_HOST_SSH=user@address` in `.env`, run `npm run host-setup` once (it asks for the machine's password in ssh's own prompt; the panel never stores it) and restart the panel. For system services, the whole-disk view and system cleanup also run `npm run host-setup -- --root` once (asks for the sudo password). Details, security and how to remove it: [HOST-MONITOR.md](HOST-MONITOR.md).

## Adding films and series

Everything is under **Maszyna → Pliki**.

1. Drag a film, an episode or a whole folder onto the page. The panel reads the name and the file: title, year, quality, length, and whether it has Polish voice-over, dubbing or subtitles.
2. Look at the list. A green line is ready. A yellow one asks you something: choose the right film, add an episode number, or decide what to do with a film you already have. The panel never replaces a file by itself.
3. Press the add button. You can leave the page, but keep the browser tab open. If the connection breaks, sending continues where it stopped. After closing the tab, choose the same file again and it goes on.
4. At the end the panel shows what it checked: the content, whether the film opens, whether LisekMovie shows it and whether it has a poster.

- **Options** in the sending window: speed limit, two files at once, and waiting while somebody is watching.
- **Do dodania**: films copied to the machine in another way (for example from a USB disk, into the `Wgrane pliki` folder) appear by themselves with everything filled in. You only approve. An administrator can allow the panel to add films that leave no doubt without asking; it is off at the start.
- **Historia dodawania** shows what was added, by whom, and the result of the checks.
- **Posters and descriptions while adding** (optional): paste a free TMDB key in **Ustawienia → Filmy i seriale**. The page explains where to get it. Adding works without it too.

**Maszyna → Biblioteka** shows what needs fixing, films you have twice, free space with a forecast, and what plays on which device. It only shows and compares.

The first time after updating to 1.4.0 the panel asks you to renew the agent on the machine: run `npm run host-setup` and then `npm run host-setup -- --root` in the panel's folder. If the panel runs on the server itself, the page shows other commands to paste there.

## Your own computers

The **Komputer** page shows the computer the panel runs on (no setup) and other Windows computers you connect with one command. Terminal, files and power are off until you turn them on under **Bezpieczeństwo** and confirm with a passkey or a 2FA code. Step by step, safe use and removal: [KOMPUTER.md](KOMPUTER.md) (in Polish).

## People and roles

The first account is an administrator. To give someone else access: **Ustawienia → Osoby i role**,
click **Zaproś osobę**, choose a role, **Utwórz zaproszenie**, and pass them the code (works once, for 48 hours). They open the
panel, click **Dołącz do panelu** under the login form, type the code and set their own password and
2FA. Roles: **Podgląd** (looks only), **Operator** (safe actions such as restarting or updating the
server, a database backup, security updates), **Administrator** (everything; the most important actions
ask for the 2FA code). Inviting someone, changing a role or removing a person also asks for your 2FA code.
A passkey on your account works in place of the code everywhere.

On the same page you can sign a person out, switch an account off (they are out at once; the account stays and can be
switched on again) or delete it. The panel never lets the last administrator go. A table shows what each role may do.

## Opening the panel from a phone or another computer

By default the panel answers only on the computer it runs on. To open it from a phone at home or over WireGuard:

1. In `.env` add `PANEL_HOST=0.0.0.0` (exactly this, not your own address and without a port), then restart the panel (tray: **Uruchom ponownie**).
2. Allow the port in the Windows firewall. PowerShell as administrator:
   `New-NetFirewallRule -DisplayName "LisekMovie Panel" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Any`
   Leave `ORIGIN` empty: signing in then works at every address of this computer.
3. Find the computer's address (`ipconfig`, e.g. `192.168.1.20`) and open `http://192.168.1.20:3000` on the phone. Type `http://` yourself: some browsers switch to https, which the panel does not use at home.

Not loading? `netstat -ano | findstr :3000` must show `0.0.0.0:3000`. If it works on home Wi-Fi but not over WireGuard, the WireGuard server must let the phone reach your home network (its `AllowedIPs` must include it). The whole panel is then reachable on your network, but everyone still has to sign in with password and 2FA. Do not forward port 3000 on the router to the internet: for access from outside use WireGuard or a VPS ([DEPLOY-VPS.md](DEPLOY-VPS.md)).

## A second panel on someone else's computer

There are two ways to let another person use the panel.

**Easiest: an account in your panel.** Invite them (see [People and roles](#people-and-roles)) and let them open your panel over the network as above. Nothing to install, one shared audit log, and you decide the role.

**Their own copy.** The repository is public, so they need no invitation. They follow this guide from step 1 on their computer, with:

- their own `.env` and **their own** GitHub token (never send them yours, nor your `.env` or `data` folder);
- their own account: the first account in their copy is their administrator;
- for the Maszyna page: `LISEK_HOST_SSH` pointing at the same machine and their own `npm run host-setup`. It creates a separate key on their computer and adds it next to yours on the machine. The root helper (`--root`) is installed only once per machine; run it again only after a panel update asks for it.

Two copies do not share users, settings, history or the audit log. Each copy keeps its own.

## Sign in with GitHub (optional)

Instead of the password and phone code you can sign in with a "Zaloguj przez GitHub" button. GitHub has its own 2FA. The password keeps working.

1. Go to https://github.com/settings/developers → **OAuth Apps** → **New OAuth App**.
2. **Application name**: `LisekMovie Panel`. **Homepage URL**: `http://localhost:3000` (or the panel's server address). **Authorization callback URL**: `http://localhost:3000/login/github/callback` (on a server `https://your-domain/login/github/callback`).
3. Click **Register application**, then **Generate a new client secret**.
4. In `.env` add `GITHUB_OAUTH_CLIENT_ID=` (Client ID) and `GITHUB_OAUTH_CLIENT_SECRET=` (the secret). Restart the panel.
5. Sign in as usual, open **Ustawienia → Konto i bezpieczeństwo → Połącz z GitHubem** (connect with GitHub) and confirm on GitHub.

From then on the sign-in page has the GitHub button. Only the GitHub account you connected gets in; any other is refused and logged.

## Updating the panel

- **Installed with Git** (step 2): every time you start `start-panel.bat`, the panel checks for a newer version, downloads it and rebuilds. While running it also checks every few hours; when it finds one, "Nowa wersja panelu" (new panel version) appears at the top. Open **Ustawienia → Aktualizacja panelu** and click **Zaktualizuj i uruchom ponownie** (update and restart). The page reloads by itself after 1–2 minutes. Account, settings and log stay.
- **Installed from a ZIP**: close the panel, download the new ZIP and unpack it over the old files. Keep the `data` folder and `.env`. Then start `start-panel.bat`.
- **On a VPS (Docker)**: in the panel folder run `git pull && docker compose up -d --build`.

**When an update fails.** The panel keeps the last version that worked. If the new one cannot be built, does not answer within 90 seconds of starting, or stops working in its first 30 seconds, the panel goes back to the old one by itself and says why in **Ustawienia → Aktualizacja panelu**. It does not download that broken version again on its own; the next one it does. Before every update the panel's database is copied to `data/before-update` and the copy is checked (the newest three are kept). The database goes back too, but only when the old version could not use the new one.

An update does not start when there is not enough disk space or when the copy cannot be made: the panel keeps running as it was and Settings say why. If the computer is switched off in the middle, the next start finishes the update or undoes it.

**When changed files block the update.** If files in the panel folder were changed on this computer (by you, an editor or an AI assistant), Git will not overwrite them. The same place then shows which files, and **Zrób kopię i zaktualizuj** (make a copy and update) saves them to `data/panel-changes` before updating, so nothing is lost.

If a GitHub **"Select an account"** window appears when the panel checks for updates (you have several GitHub accounts saved in Windows), run this once in PowerShell in the panel folder:

```
git config credential.https://github.com.username YOUR_GITHUB_NAME
```

From then on Git uses that account for the panel and stops asking.

To turn off downloading updates on start, add `PANEL_AUTO_UPDATE=0` to `.env`. The update button in Settings still works.

## Backups

**Ustawienia → Kopie i aktualizacja** (administrators only). Everything the panel remembers (accounts, settings, history) is copied once a day while the panel runs, to `data\backups` in the panel folder. The newest 14 daily copies are kept, and 10 made by hand with **Zrób kopię teraz**. Saved sign-ins and unused invitations are left out of the copies.

**Przywróć** next to a copy brings it back. The panel first saves its present state as one more copy, so you can change your mind, then starts again by itself; everyone signs in again. If it was started in a way that does not let it restart itself, it asks you to close it and start it again.

If a daily copy fails, for example because the disk is full, the Overview and the bell say so. The copies are on the same disk as the panel, so for a broken disk keep a file from the next section somewhere else.

Without a working panel: close it, delete `data\panel.db-wal` and `data\panel.db-shm` if they are there, copy the chosen file from `data\backups` over `data\panel.db` and start the panel.

## Moving the panel to another computer

1. On the old computer open **Ustawienia → Kopie i aktualizacja → Przenieś na inny komputer**, choose a password (at least 12 characters), confirm with your second factor and save the `.lmpanel` file. It holds the accounts, settings, history, tokens and the keys to the server machine, encrypted with that password. Nobody can open it without the password, the panel included.
2. On the new computer do steps 1 and 2 of this guide and start the panel.
3. On the first page, instead of creating an account, open **Mam plik z panelu na innym komputerze**, type the first-run code, choose the file and type its password.
4. The panel starts again. You sign in with the same name, password and codes, and **Maszyna** connects as before. A passkey kept on a phone or a USB key works too when the panel has the same address; Windows Hello belongs to one computer, so add it again.
5. Close the panel on the old computer (tray: **Zakończ**) and delete the file.

A panel that already has accounts can take over such a file too, in **Ustawienia → Kopie i aktualizacja → Wczytaj z innego komputera**. Its present state is saved as a copy first and its `.env` as `.env.przed-wczytaniem`. Port, address and folders are not in the file, because they belong to one computer.

## When the GitHub token is about to expire

GitHub tokens have an end date. From 14 days before it, the panel shows a reminder on the Overview and under the bell, and sends a notification 14 days before, 3 days before and when the token stops working, if notifications are on. The date is in **Ustawienia → GitHub i repozytoria**, together with the steps:

1. Open https://github.com/settings/personal-access-tokens, click the token the panel uses, then **Regenerate token**, and copy the new one.
2. Paste it in **Ustawienia → GitHub i repozytoria** and click **Zapisz token**. It works at once. In Docker, put it in `.env` on the server (`GITHUB_TOKEN=`, or `GITHUB_WRITE_TOKEN=` for actions) and run `docker compose up -d`.
