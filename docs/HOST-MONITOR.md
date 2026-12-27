# Server machine ("Maszyna" tab)

The **Maszyna** page shows the computer that runs the LisekMovie server: CPU (per core, frequency),
graphics (Intel busy time from RC6 residency and frequency, AMD `gpu_busy_percent` and VRAM, NVIDIA through
`nvidia-smi`), RAM, disks (model, SSD/HDD, read/write speed, free space), temperatures, fan, battery
(charge, health, cycles) and charger, network cards (address, link speed, traffic), uptime, laptop model and
BIOS, top programs by CPU and RAM, clients connected to the server port, failed system services, pending
system updates and "reboot required", whether the server process is running, its code version and the last update. It keeps 24 hours of history (5-minute averages) and can restart the
server or run its update script, each with a confirmation and an audit-log entry.

## Live view

While the page is open, the tiles (CPU, cores, RAM, GPU, temperature, fan, network, disk activity) update
every second, with a one-minute mini chart. The service log and the update log can be followed live; they
open by themselves after "Zaktualizuj serwer" or "Uruchom serwer ponownie". Each live view is one SSH
connection running the agent's `live`, `follow-logs` or `follow-update`. The panel opens it only while a page
watches and closes it 15 seconds after the last one leaves; the agent stops when the connection ends (or
after an hour). The 24 h charts still use one sample a minute.

Reading the system service's log needs the machine user in the `adm` or `systemd-journal` group
(Ubuntu's first user usually is). If the log stays empty: `sudo usermod -aG systemd-journal lisek`.

## How it connects

- **SSH with a key that can run only one script.** `npm run host-setup` makes a key for the panel
  (`data/host_key`, never leaves your computer) and adds it to `~/.ssh/authorized_keys` on the machine as
  `command="~/.lisek-panel/agent.sh",restrict`. With this key SSH runs the agent and nothing else:
  no shell, no port forwarding, no other commands.
- **The agent** (`deploy/host-agent/lisek-host-agent.sh`, copied to `~/.lisek-panel/agent.sh`) is a
  plain bash script. It reads `/proc`, `/sys`, `df`, `systemctl` and `git log`, and accepts only a fixed
  list of words, each with at most one argument made of letters, digits and `@._:/-` (no `..`):
  `status`, `live`, `logs`, `follow-logs`, `update-log`, `follow-update`, `restart`, `update`,
  `update-lowmem`, `git-stash`, `server-start`, `server-stop`, `units`, `unit-logs`, `unit-follow`,
  `unit-restart`, `unit-reset`, `unit-disable`, `unit-enable`, `disk-usage`, `cleanup-scan`, `clean`,
  `version`. The panel checks the same list before it connects (`commandOk` in `src/lib/server/host.js`).
- **No new open port and no daemon** on the machine. The panel connects through the same SSH and
  WireGuard you already use, once a minute.
- **No password is stored.** You type the machine's password only into ssh's own prompt during
  `npm run host-setup`. The panel itself never asks for it.
- The panel accepts the machine's host key on first contact and then refuses to connect if it changes
  (`data/host_known_hosts`).

## Set up (once)

1. WireGuard must be on, and you must be able to log in to the machine with `ssh user@address`.
2. In the panel's `.env`:
   ```
   LISEK_HOST_SSH=lisek@192.168.1.20
   # optional:
   # LISEK_HOST_SSH_PORT=22
   # LISEK_HOST_NAME=media-server
   ```
3. In the panel folder run `npm run host-setup`. It asks for the machine's password once (ssh's prompt)
   and ends with a line like `✔ Działa. media-server: CPU 4%, RAM 31%, ...`.
4. Restart the panel. For restart and update buttons `PANEL_ACTIONS=1` must be on in `.env`.

Run `npm run host-setup` again after a panel update that changes the agent; it replaces the agent and this copy's key line.

Several copies of the panel (e.g. on a friend's computer) can watch the same machine: each runs `npm run host-setup` with its own `data/host_key`, and the machine keeps one key line per copy (matched by the key itself, not the comment). They share the agent, the root helper and the terminal script, so after a panel update one copy reinstalling them is enough.

Windows: needs the built-in OpenSSH client (Settings → Apps → Optional features → OpenSSH Client).
Docker: the image includes `openssh-client`; run `npm run host-setup` on a machine with the same
`data/` folder, or copy `data/host_key*` into the volume.

Wherever this page says "2FA" or "2FA code", a passkey added to the account works too.

## Moving to a new machine

Nothing in the panel is tied to one machine: it finds the server's service, disks, sensors, graphics, network cards
and the way the server was installed by itself, and history is kept per machine.

**What the new machine needs** (whoever sets it up):

- Ubuntu or a relative (Xubuntu, Debian) with systemd, 64-bit Intel/AMD or ARM.
- `sudo apt install openssh-server` (desktop editions do not have it), and password sign-in left on until the panel's key is in.
- A user who may use `sudo`. Reading the server's log also needs the group `systemd-journal` or `adm`.
- An address that does not change (a DHCP reservation in the router) and the same way in as before (WireGuard, if you are not in that network).
- Sleep turned off: `sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target`.
- The LisekMovie server installed with its own installer and running as a service.
- Useful: `sudo apt install python3 curl lm-sensors smartmontools acl postgresql-client`.

**On the computer with the panel**, everything at once: double-click `podlacz-serwer.bat` (or `npm run connect`).
It asks for the address and login, installs the agent, the root helper, the terminal and the missing packages,
turns sleep off if you agree, saves `.env`, restarts the panel and says what works and what is missing.
Run it again at any time, for example after the LisekMovie server has been installed. Polish step-by-step guide:
[PODLACZENIE-SERWERA.md](PODLACZENIE-SERWERA.md).

For its own steps after the first one the program allows a key for this run only. That key is removed at the end and
expires by itself after two hours. The password goes only into ssh's and sudo's own prompts.

**The same in single steps:**

1. `npm run host-setup -- --new-machine` asks for `user@address` and the server's address, saves them in `.env`
   (old values stay as comments), forgets the old machine's identity and installs the agent. ssh asks for the password.
2. When the LisekMovie server is running there: `npm run host-setup -- --root` (restart, update, backups, cleanup).
   Run it again if the server's service gets another name.
3. If you use the browser terminal: `npm run host-setup -- --terminal`.
4. Watch statistics: a new `LISEK_STATS_KEY` from the new server, unless its database was moved too.
5. Restart the panel, open **Maszyna → Diagnostyka → Sprawdź wszystko**.

Use the same command when the old machine was reinstalled at the same address: ssh then refuses to connect
("Host key verification failed") until the panel is told that this is expected.
To take the panel off the old machine, run `npm run host-setup -- --remove` **before** step 1.

## Agent settings (on the machine)

Optional file `~/.lisek-panel/agent.conf` (bash syntax):

| Setting | Default | Meaning |
| --- | --- | --- |
| `SERVICE` | the running server's own unit, otherwise a known LisekMovie server unit | systemd unit of the server |
| `PROCESS` | `lisek-server` | process name, when there is no systemd unit |
| `SERVER_DIR` | `~/lisek` | git checkout of the server (shows the running commit) |
| `UPDATE_CMD` | `bash ~/update.sh` | update command; runs in the background, log in `~/.lisek-panel/update.log` |
| `RESTART_CMD` | empty (use systemctl) | own restart command, e.g. when the server is not a systemd service |
| `LOG_FILE` | empty | log file to show when there is no systemd unit |
| `SERVER_PORT` | `8096` | server port; open connections to it are shown as "Połączenia z serwerem" |
| `WATCH_DIRS` | `/ ~ ~/lisek ~/lisek-file` | folders whose disks are shown |

## Root helper (system services, whole-disk view, system cleanup)

Some things need root: restarting a system service, reading every folder on the disk, vacuuming the
system journal. The panel never gets a root shell. Instead `npm run host-setup -- --root` installs a
small helper, `/usr/local/libexec/lisek-panel-root` (`deploy/host-agent/lisek-panel-root.sh`, owned by
root), and one sudoers line that allows the machine user to run **only that file**:

```
lisek ALL=(root) NOPASSWD: /usr/local/libexec/lisek-panel-root
```

The helper has its own allowlist and checks every argument again:

| Verb | What it does | Limits |
| --- | --- | --- |
| `server start\|stop\|restart` | the LisekMovie unit | unit name comes from `/etc/lisek-panel/root.conf`, not from the panel |
| `unit-restart`, `unit-reset`, `unit-enable` | `systemctl restart / reset-failed / enable` | unit name pattern + must exist; never `wg-quick@*` |
| `unit-disable` | `systemctl disable --now` | refuses ssh, systemd-*, dbus, network, WireGuard, getty, user@, polkit, sudo, cron, rsyslog and the server itself |
| `journal`, `journal-follow` | service logs | same unit checks |
| `server-update [lowmem]` | `git pull --ff-only` and `bash update-linux.sh --force --yes` in the server checkout (`CARGO_BUILD_JOBS=1` for `lowmem`) | only `SRC_DIR` from `root.conf`, which host-setup takes from the first `cd /path` in `~/update.sh`; the folder and the script must belong to root and not be writable by others |
| `disk-usage` | `du -x -d 3 /` (top 250 folders) | read only |
| `db-backups`, `db-backup` | list / write a `pg_dump` (gzip) to `/var/backups/lisekmovie` | same file name pattern as `update-linux.sh`, so its rotation (newest 5) covers them; needs 500 MB free; database from `DATABASE_URL` in the server's `.env` (password never on a command line) |
| `db-restore NAME` | backup of the current database, stop the server, replace the database in **one transaction**, start the server | `NAME` must match `lisekmovie-db-*.sql.gz` in the backup folder; local PostgreSQL only (runs `psql` as `postgres`, objects owned by the server's role); any error leaves the database as it was |
| `env-get`, `env-set KEY vBASE64`, `env-undo` | read / change the server's `.env` | only `LISEK_LOG_LEVEL`, `LISEK_TRICKPLAY`, `LISEK_TRUST_PROXY`, `LISEK_BIND_ADDR`, `LISEK_CORS_ORIGINS`, `LISEK_FFMPEG`, `LISEK_FFPROBE`, `TZ`, each with its own pattern; secrets are never read out; a copy of `.env` goes to `/var/backups/lisekmovie/env/` before each change and `env-undo` puts the newest copy back |
| `apt-list`, `apt-refresh`, `apt-upgrade security\|all` | package updates | list is simulated; `all` = `dist-upgrade --no-remove`; non-interactive, keeps changed config files |
| `power reboot\|poweroff [HH:MM]`, `power-cancel`, `power-status` | restart / shut down now (after 5 s) or at a time (`shutdown`) | fixed verbs, time `HH:MM` |
| `install-info` | how the server is installed: `METHOD` from the server's `install.conf` (`source`, `docker`, `release`), else an installed `.deb` (`lisekmovie`, `lisekmovie-server`, `lisek-server`), else a `docker compose` project with a `lisek-server` service, else the checkout from `SRC_DIR` | read only; `safe` says whether the updater and its folder belong to root and are not writable by others |
| `server-check` | `update-linux.sh --check` of that installation (`.deb`: `apt-get -s`) | changes nothing |
| `diag` (agent, no root) | quick checks for "Sprawdź wszystko" | read only |
| `net-root` | firewall state (ufw / nftables), listening ports (`ss -ltnup`), Wake-on-LAN and MAC of wired cards (`ethtool`) | read only |
| `security-info` | effective SSH settings (`sshd -T`), recent and failed logins (`last`, `lastb`), SSH failures in 7 days with the top 5 addresses, whether `unattended-upgrades` is installed | read only |
| `ssh-password on\|off` | password logins over SSH | writes only `/etc/ssh/sshd_config.d/01-lisek-panel.conf` (sorts first because sshd keeps the first value), checks with `sshd -t`, reloads ssh and checks the effective value; on any failure the file is removed again. Keys keep working |
| `power-settings`, `power-set lid ignore\|suspend\|poweroff\|lock`, `power-set profile performance\|balanced\|power-saver` | lid switch (`/etc/systemd/logind.conf.d/90-lisek-panel.conf`) and power profile (`powerprofilesctl`) | fixed values; the page hides the lid on machines without one and the profile without power-profiles-daemon |
| `mb-list`, `mb-backup [FOLDER]` (job), `mb-verify NAME`, `mb-restore NAME` (job) | machine settings backup: one `lisek-machine-YYYYmmdd-HHMMSS.tar.gz` (0600) with the newest database dump, the server's `.env` and `install.conf` and unit, the panel's files on the machine (`/etc/lisek-panel`, timers, watchdog), system settings to copy back by hand (`sshd_config(.d)`, `logind.conf.d`, `netplan`, `fstab`, `hosts`, `hostname`, cron) and lists (packages, enabled services, timers, containers), with `MANIFEST.sha256`; WireGuard keys are left out | `FOLDER` must be an existing folder under `/mnt`, `/media` or `/srv` (the last one is remembered); newest 10 kept per folder; verify = gzip + tar + manifest + a real dump inside; restore = safety backup first, then `.env`, `install.conf`, timers and watchdog, then server restart (database and system files untouched); archives are never sent to the browser because they hold the server's secrets |
| `sched-list`, `sched-set NAME WHEN`, `sched-del NAME` | recurring tasks as systemd timers `lisek-panel-NAME.timer` + `.service` in `/etc/systemd/system` | `NAME` one of `db-backup`, `machine-backup`, `apt-security`, `cleanup` (journal + apt cache), `server-restart`, `server-update` (only when `server-check` finds a new version); `WHEN` = `daily@HH:MM` or `mon+thu@HH:MM`; the timer runs `lisek-panel-root sched-run NAME`, which logs to `/var/log/lisek-panel/sched.log`; restart and update wait up to 2 hours while someone is watching (connections to the server port) and are skipped after that |
| `watchdog on N`, `watchdog off` | systemd drop-in `SERVICE.d/50-lisek-panel-watchdog.conf`: `Restart=on-failure`, `RestartSec=15`, `StartLimitBurst=N` in 10 minutes | `N` 1–10; the agent reports `NRestarts` and `Result`, the panel notifies on each restart and alarms on `start-limit-hit` |
| `docker-list`, `docker-logs NAME`, `docker-restart NAME`, `docker-unused` | containers, their CPU/memory, logs, restart; images no container uses | only when Docker is installed; the name must be an existing container |
| `docker-update NAME` (job) | `docker compose pull` + `up -d --no-deps` for that one service | compose containers only, and only when the project folder and compose files belong to root and are not writable by others (they decide what runs as root) |
| `docker-prune` (job) | `docker image prune -a -f` | removes only images that no container (running or stopped) uses; volumes are never touched; the page lists the images first |
| `clean-preview`, `clean` | `journal` (keep 200 MB), `apt` (`apt-get clean`), `autoremove`, `oldlogs` (`*.gz`, `*.1`, `*.old` in `/var/log`), `crash`, `snap` (disabled revisions), `docker` (`system prune`, no volumes) | fixed list; no paths from the panel |

**Server update follows the installation (helper 7).** The helper finds out how the server is
installed (`install-info`) and updates it the same way: for `source` and `docker` it pulls the server
checkout (`git pull --ff-only`, so the updater itself is current) and runs that checkout's
`update-linux.sh --force --yes`, which knows each method; for `release` it runs `$PREFIX/update-linux.sh`;
for a `.deb` it backs up the database and runs `apt-get install --only-upgrade`. Nothing in
`~/update.sh` is needed any more, so moving the server to another Linux machine needs only
`npm run host-setup` and `npm run host-setup -- --root` there. The Serwer tab shows the detected method.

**Server update without a password.** When `~/update.sh` runs its steps with `sudo` (for example
`cd /opt/lisekmovie/src/LisekMovie-app && sudo git pull --ff-only` and `sudo bash update-linux.sh --force`),
sudo asks for a password that nobody can type from the panel. Agent 5 with helper 2 therefore runs the
same two steps through `server-update`; without them it still runs `UPDATE_CMD` (`~/update.sh`) as the user.
After updating the panel run `npm run host-setup` (agent) and `npm run host-setup -- --root` (helper).

`--allow-restart` is an old name for `--root`. Without the helper the panel still works; service
restart falls back to a systemd user unit or `RESTART_CMD`, and the disk view shows only the home folder.

Nothing that touches the database or `.env` runs while `update-linux.sh` holds its lock. Long
operations (backup, restore, `apt-refresh`, `apt-upgrade`) run in the background on the machine
(`setsid`), one at a time, with their own log (`~/.lisek-panel/job.log`, shown live in the panel).

## Server (Maszyna → Serwer)

- **Version**: `server-check`. The update itself stays on the Maszyna page; `update-linux.sh` backs up
  the database first and switches back to the previous build by itself when the new one does not start
  (the diagnosis recognises both the rollback and a failed backup).
- **Database backups**: list, **Zrób kopię teraz** (operator), **Przywróć** (administrator + 2FA).
- **Settings**: form for the keys above, **Pokaż, co się zmieni** (diff), save + restart, **Cofnij ostatnią zmianę**.

## System (Maszyna → System)

Package updates (security first; full upgrade needs 2FA), "restart required" notice, restart / shut down
the machine now or at a time (2FA), cancel a scheduled one.

## Network and security (Maszyna → Sieć)

- **Do poprawy**: root login with a password, many failed SSH logins, password logins on, database or
  Docker API reachable from the network, firewall off, no automatic security updates, pending security
  updates. Most important first; nothing changes by itself.
- **Połączenie**: host name, address per card, router, DNS, WireGuard / Tailscale (agent `net-info`), and
  **Sprawdź internet i prędkość** (agent `net-test`: DNS, HTTPS to Cloudflare, about 25 MB download; operator).
- **Otwarte porty**: what each listening port is and who can reach it; local-only ports in advanced mode.
  Firewall state and Wake-on-LAN / MAC.
- **SSH**: password logins, root login, failed attempts; switch password logins on/off (administrator + 2FA).
  `npm run host-setup` needs the password, so switch it on before running it again.

The System page also shows battery, charger and battery health, the lid action (laptops only) and the
power profile (only with power-profiles-daemon).

## Containers (Maszyna → Usługi)

Shown only when Docker is installed: state, CPU and memory, log, restart / start (operator), **Nowa
wersja** for compose containers (administrator; greyed with the reason for other containers), and the
list of unused images with **Usuń nieużywane obrazy** (administrator). Container data (volumes) is never
removed.

## Trying a database copy (Maszyna → Serwer)

**Wypróbuj** next to a copy (operator) restores it into a new, temporary database (`db-test`), counts the accounts,
libraries and items in it, shows them beside the present numbers and removes that database. The real one is only read
and the server keeps running. It works when PostgreSQL is on the same machine and there is room for the copy.

## Machine settings backup (Maszyna → System)

List of machine backups (on the machine and on the last chosen disk), **Zrób kopię teraz** with a choice
of a mounted disk (operator), **Sprawdź, czy kompletna** (anyone), **Przywróć** (administrator + 2FA).
The panel's own database is backed up on the panel's computer with `node scripts/backup.mjs`.

## Schedule and watchdog (Maszyna → Harmonogram)

Recurring tasks run by the machine itself (systemd timers), also while the panel is off: database
backup, security updates, cleanup, server restart and server update (those two wait for a moment when
nobody watches, at most 2 hours). Each shows its time, next run and last result; the history lists the
last runs. The watchdog restarts the server 15 s after a crash; after N crashes in 10 minutes it stops
and the panel sends an alarm. Administrator only.

## Diagnostics (Maszyna → Diagnostyka)

**Sprawdź wszystko** (anyone signed in) asks the agent for `diag` (server `/api/health` on the machine
itself, `pg_isready`, `/dev/dri` render nodes and `ffmpeg -hwaccels`, DNS and HTTPS, clock sync) and
adds the status (service, disks, memory, temperature, charger), failed units, the public server address
and the HTTPS certificate of `LISEK_SERVER_URL`. Worst first, each with what to do.

**Pobierz raport diagnostyczny** (operator, audit-logged) downloads one text file: the checks, machine
state, server log, last update and job logs, failed units, the non-secret server settings, network,
ports, SSH, package updates, containers and power. Values that look like passwords, tokens, keys,
cookies or `user:password@` in URLs are replaced with `***` before the file leaves the panel.

**Czy można teraz oglądać?** at the top of the page is one answer made of the same facts (`canWatch` in
`src/lib/server/report.js`): the service, its health check, the database and the folders with films. When the machine
does not answer, it says that this is not known.

**Co się działo** puts failures, added files, actions in the panel and undelivered notifications of the last 7 days on
one timeline, with filters.

**Raport dla Claude'a** (operator, audit-logged) makes a short Markdown or JSON description of the panel, the machine,
the library and recent events, for a chat with an AI assistant. The panel shows the text and sends it nowhere. Besides
the secrets above, addresses, e-mails, account names and names of computers are removed. Film titles and the end of the
server's log are left out unless ticked, because names of people can hide in them.

### Repairs

A problem the panel can fix has a repair button. It first asks the panel for a plan, which changes
nothing: what will happen, how long it takes, whether watching is interrupted and whether anyone is
watching now. After consent the panel does it, checks the machine again and says whether it helped.

| Repair | What it runs | Who |
| --- | --- | --- |
| Start / restart the server | `server-start` / `restart`, then waits up to 45 s for `/api/health` | Operator |
| Restart the database | `unit-restart postgresql.service`, then `pg_isready` | Operator |
| Repair services | `unit-restart` for each failed unit except the server's own | Operator |
| Update again, on one core, or after setting local changes aside | `update`, `update-lowmem`, `git-stash` + `update`; chosen from the update log | Operator (`git-stash`: administrator) |
| Free up space, remove old kernels | `cleanup-scan`, then `clean` for the ticked items | Administrator, 2FA code for system items |

The cleanup offers only files that can be made again, never media; Docker data is listed but not
ticked. Repairs use the same allowlisted agent commands as the other pages, so neither the agent nor
the root helper has to be installed again. Each action gets its own audit entry.

### Failure history

The panel looks at the machine once a minute and records when something broke, how long it lasted and
what helped (the last successful action in the audit log during the failure, or the watchdog): the
server, a full disk, SMART, overheating, a failed system service, a failed update, a lost connection.
Stopping, restarting or updating the server from the panel is not a failure. The same thing breaking
again within 10 minutes counts as one failure; three in 30 days are pointed out as a repeating problem.
While the panel is off nothing is recorded, so such an end time is marked as approximate. Entries are
kept for 400 days.

### Who is watching

Every confirmation that interrupts watching shows whether anyone is watching. The panel asks the server
for its session list (`/api/admin/dashboard/sessions`) with `LISEK_STATS_KEY`. A server that gives this
list only to a signed-in administrator refuses, and the panel then judges from the open connections and
the upload rate, and says that it is an estimate. Names and titles are shown from operator up.

## Files (Maszyna → Pliki)

A simple file manager limited to allowed folders: the library folders from the server's database
(`libraries.root_paths`), an upload folder (`UPLOAD_DIR`, default `/srv/lisekmovie-upload`, made on
first use and owned by the server's user), the database backups (`BACKUP_DIR`, download only, the
machine backups inside it are never shown) and any `EXTRA_DIRS` (`:`-separated). All three are set in
`/etc/lisek-panel/root.conf`. Paths travel as `p` + base64url, so names with spaces, Polish letters or
shell characters are safe; the helper resolves symlinks and refuses anything outside those folders.

- The page (`Files.svelte`) opens with a drop
  field for files and whole folders. Before anything is sent, a window proposes the library and a name the
  server's scanner understands (`src/lib/media-names.js`), reuses folders that exist, and leaves out films that
  are already there. "Another folder" keeps names. The layout:

  ```text
  Films/
    Shrek/                                            plain name, or the name of the series
      Shrek_2 (2004) [imdbid-tt0298148]/
        Shrek 2 (2004) [imdbid-tt0298148].mkv
        poster.jpg  backdrop.jpg  logo.png
  Series/
    The_Show (2011) [tmdbid-1399]/                    one folder for a series, no outer one
      poster.jpg  backdrop.jpg  logo.png  season01-poster.jpg
      Season 01/The Show S01E02.mkv
  ```
- **The window reads the file itself** before sending it (`src/lib/file-worker.js`, MediaInfo in a browser worker,
  only the parts it needs): length, quality, sound and subtitles. It warns when there is no Polish sound or subtitles,
  when the length does not fit the film and when the file cannot be read. Polish sound is told apart as voice-over
  (lektor), dubbing, original or not known (`src/lib/media-facts.js`): "not known" is said openly, never guessed.
- **A film that is already there** is compared with the new file: picture, sound, languages, size and, on request, the
  content. The person skips the new one or adds it as a second version beside the first. The panel replaces nothing.
- **The film's number** in square brackets comes from the file's own name, or is looked up by title and year in TMDB
  when a key is set (Settings → Filmy i seriale; with a poster, a description and the length), otherwise in
  Wikidata (`src/lib/server/film-id.js`: free, no key, knows Polish titles; only the title is sent). It is filled
  in by itself only when the title matches and the year fits one film; otherwise the person chooses from a list or
  uploads without it. `PANEL_FILM_API` points it at another address (used by the tests).
- **Series** get a number the same way, once for all chosen episodes (TMDB, or TheTVDB when TMDB is not known). An
  episode goes into the folder its series has already, found by any of its numbers or by the title, also in another
  series library.
- **Poster and banner**: the server downloads `poster.jpg`, `backdrop.jpg` and `logo.png` into the film's folder
  once it recognises the film. Pictures chosen together with a film are uploaded under those names (converted to
  JPEG or PNG), but the server may replace them. After an upload the page waits until the folder is complete, or
  says what is missing.
- **Check the films** (`LibraryCheck.svelte`, `checkLibrary`) reads every folder of a film library through `fs-ls`,
  four at a time, and lists what is wrong or missing: no film file, an unfinished or packed one, no year, no number,
  a number that differs between folder and file or repeats, a name that does not match, a loose film, no outer
  folder, no poster or banner. It changes nothing.
- **Check the series** (`src/lib/show-check.js`) does the same for a library of series: number, year, pictures,
  season folders, files without an episode number or with another season's, duplicates, empty seasons and gaps in
  the numbers. It does not know how many episodes a series has. Numbers that go on through the seasons are fine.
- Uploads (`src/lib/uploads.svelte.js`) live in the browser tab, not in the page: they go on while other panel
  pages are open, can be paused (all or one), reordered, limited in speed, sent two at a time and held back
  while somebody is watching. They retry after a lost connection and, after a reload, continue when the same file
  is chosen again (`?have=SIZE` asks the helper how much it has). Each library is scanned once, after its last
  file, and the page asks (`lib-has`) until the server shows the film.
- **Every piece is checked.** The panel sends its SHA-256; the helper reads the piece back from the disk and cuts it off
  again when it differs, then the panel sends it once more. At the end the machine opens the film (`fs-probe`) and the
  length and tracks are compared with those read before sending. Each check is shown separately; what could not be
  checked is said to be unknown.
- **Historia dodawania** (`src/lib/server/transfers.js`, table `transfers`, one year) keeps who added what, when, how
  fast, and the result of every check.
- **Do dodania** (`src/lib/server/inbox.js`) is the upload folder. Every 2 minutes the panel looks at it (`fs-tree`),
  waits until files stop changing for 90 seconds, recognises them in the same way as the window and shows what is
  ready. After a click `fs-place` moves them into the library (on another disk: copies under a hidden name, compares
  byte for byte, then removes the original). An administrator may let the panel add by itself the films that leave
  nothing to decide; this is off by default.
- **Opening files** (operator, never backups; agent 12 and helper 11, so run `npm run host-setup` and
  `npm run host-setup -- --root` once after the update). Pictures, sound, text and films the browser knows are
  read in ranges (`fs-read`) and served with `Content-Security-Policy: sandbox` and `nosniff`; SVG and HTML are
  never shown. Other films go through ffmpeg on the machine (`fs-play`): H.264 is repacked without loss,
  anything else is converted to 720p at low priority. ffmpeg runs as the server's user, never root, may open
  only local files, stops when the viewer closes, and at most two people can use it at once.
- Several files can be moved or put in the trash together, with one confirmation; the audit log has a line each.
- Browse, **Wgraj pliki** or drag and drop (32 MB chunks with progress, resumable by offset; the
  largest file is `UPLOAD_MAX`, default 1 TB; refused when less than 1 GB would be left free),
  **Pobierz**, **Nowy folder**, **Zmień nazwę**, **Przenieś** (operator).
- **Do kosza** moves into a hidden `.lisek-trash/<id>/` folder in the same allowed folder (the server's
  scanner skips hidden folders). In the upload folder an operator may do it; in a library or backups
  folder it needs an administrator, a ticked confirmation and a 2FA code. **Przywróć** puts it back.
- **Usuń na zawsze** (administrator, confirmation + 2FA) is the only real delete. The panel never empties
  the trash by itself.
- **Sprawdź uprawnienia** shows whether the server's user can read (and in the upload folder write)
  every file; **Napraw uprawnienia** gives it read access (ACL with `setfacl`, otherwise group + `g+rX`).
- Every change and every download is written to the audit log.

The panel accepts request bodies up to `BODY_SIZE_LIMIT` (default `40M` in `npm run panel` and Docker;
a reverse proxy in front must allow at least that too, e.g. nginx `client_max_body_size 40m`).

## Terminal (Maszyna → Terminal, Etap 4, optional)

Off by default, behind two independent locks:

1. On the machine: `npm run host-setup -- --terminal` makes a second key (`data/host_term_key`) and adds it
   to `authorized_keys` as `command="~/.lisek-panel/terminal.sh",restrict,pty`. That key can only open a
   login shell as the machine user (never root) with a machine-side limit (`MAX_MINUTES=60` in
   `~/.lisek-panel/terminal.conf`); the machine keeps its own list of sessions in
   `~/.lisek-panel/terminal.log`. `npm run host-setup -- --terminal-off` removes the key and the script.
   The agent's key stays `restrict` (no shell, no terminal) as before.
2. In the panel: `PANEL_TERMINAL=1` (and `PANEL_ACTIONS=1`) in `.env`.

Then the tab shows for administrators in advanced mode only. Opening a session asks for the panel
password again plus a 2FA code or a passkey (login rate limit applies; an account that has only
passkeys needs just the passkey). One session per person; it ends after
`PANEL_TERMINAL_MINUTES` (default 15, at most 120) or `PANEL_TERMINAL_IDLE_MINUTES` without typing
(default 5), on logout, or when the shell exits. `sudo` inside asks for the machine user's password as usual.

Logging: start, end (with the reason) and every typed line go to the audit log; the whole session
(screen output and keys) is recorded in `data/terminal/*.jsonl` and can be downloaded as plain text
(**Zapisy sesji**, audit-logged). Recordings older than 90 days are deleted automatically. When the screen ends with a password prompt (`password:`, `hasło:`),
the next line is sent to the machine but never written to the audit log or the recording.

Made for people who have never used a terminal (`src/lib/terminal-guide.js`):

- **Co chcesz zrobić?** beside the screen lists tasks in plain words (is the server running, free space,
  logs, updates, containers…). A task marked *tylko sprawdza* runs with one click; one that changes something
  asks first and says what will happen. Names and folders are quoted, so what is typed there cannot become another command.
- The chip above the screen says what the terminal is doing: ready, running, waiting for a password or an answer,
  a program is open. The matching keys (**Przerwij**, **Tak**, **Nie**, **Wyjdź**, **Zapisz**) appear as buttons, the rest are under **Więcej klawiszy**.
- After a command the panel says what to look at, or explains the error and offers **Skopiuj dla Claude'a**.
- Destructive commands typed in the bar (`rm`, `mkfs`, `dd`, dropping a database…) are explained and need a second
  confirmation. This is a seat belt, not a lock: keys typed straight on the black screen are not checked.

The command bar under the screen understands plain words ("wolne miejsce") and gives hints while typing, like a game chat: a list of what can come
next with a short Polish description, the first one greyed after the cursor; Tab takes it (Tab again
moves to the next one), arrows pick, → takes the grey hint, Enter sends, Ctrl+C interrupts. Hints come
from `src/lib/terminal-hints.js` (common commands, the server's service name, the person's own history,
kept in the browser). For full-screen programs (`nano`, `htop`) click the black screen and type directly.

## Long history (Maszyna → Przegląd)

The minute samples (24 h) are rolled up into 10-minute rows (kept 15 days) and hourly rows with
averages and peaks (kept 400 days) in the panel database (`host_metrics`). The charts switch between
24 h, 7 days, 30 days, 90 days and a year; long ranges add the fullest disk and the highest temperature.
Gaps are times when the panel or the machine was off.

## Library (Maszyna → Biblioteka)

Needs the agent and the root helper in version 13 (`npm run host-setup` and `npm run host-setup -- --root`). The panel
reads what the server already knows and renames or deletes nothing.

- **Stan** groups the server's own findings (`lib-issues`) and what the panel sees in the file list (`lib-media`), the
  most important first, each with what to do. A finding can be hidden and shown again.
- **Powtórki** lists films and episodes that are there more than once, says which copy looks better and why, and can
  compare the content (`fs-same`: equal size and equal samples of 16 MB at the start, middle and end). Versions that the
  server keeps on purpose are left out unless asked for.
- **Miejsce** shows every disk that holds a library, a forecast for 30 and 90 days (after three days of history), how
  much each library takes and grows, and the two limits of the disk warnings, used in the whole panel.
- **Urządzenia** compares files with what each app says it can play (`PLAYERS` in `src/lib/library.js`) and with how
  films were really played in the last 90 days (`lib-plays`, without who watched). When it depends on the model of the
  phone or television, the page says that it could not be confirmed.

All `lib-*` queries run in a read-only transaction with a time limit of 30 seconds. The tables and columns they need
belong to the server; when one of them changes, the page says that the library could not be read and the rest works on.

Renaming a file makes the server see a new item, and watch progress stays with the old one until an administrator
joins them on the server's page. That is why the panel does not rename films the server already knows.

## Library refresh (Maszyna → Pliki)

In a library folder, **Odśwież bibliotekę** (operator) queues a scan of that library exactly like the
server's own Scan button: the helper (`lib-scan`) inserts a row into the server's `scan_jobs` queue with
the same one-pending-scan-per-library rule, and the server's worker picks it up within a minute.
Uploading into a library queues it by itself. Progress (`lib-scans`) shows under the buttons.
No change to the server was needed.

## Roles

Every account has a role: **Podgląd** (viewer: reads only), **Operator** (safe actions: restart, start
and update the server, database backup, `apt-refresh`, security updates, restart / reset a failed
service, clean intermediate build files, re-run CI) and **Administrator** (everything; restore, full
upgrade, power, unit disable, settings and people also ask for the 2FA code). The rule list is
`src/lib/roles.js`; `hooks.server.js` checks it for every POST before the page code runs (anything not
listed needs an administrator), and the buttons use the same list to grey out with the reason. Refusals
go to the audit log. Administrators invite people in Settings → Osoby i role: a one-time code (48 h,
only its hash is stored); the person opens **Dołącz do panelu** on the login page. Accounts made before
roles existed are administrators.

## Services (Maszyna → Usługi)

Lists failed system services with a plain name, the reason (exit code, last error lines from the log)
and buttons: **Uruchom ponownie**, **Ukryj błąd** (`reset-failed`), **Wyłącz usługę** (needs a 2FA code),
**Włącz z powrotem**, and the log, live. Every action asks for confirmation and goes to the audit log.

## Disk and cleanup (Maszyna → Dysk)

- Disks with fill level and a forecast ("full in about N days") from the last hours of history.
- **Sprawdź, co zajmuje miejsce**: biggest folders grouped by kind (system, build files, logs, cache,
  Docker, backups, media, other).
- Cleanup wizard: each item has a size, a description and a "safe" or "read first" tag. The user ticks
  items, sees the total, confirms; items that need root or are not "safe" also need a 2FA code. Each
  item is a separate audit entry with the result, then the panel scans again.
- User-level items (no root): `cargo-dev:<dir>` (incremental + debug of a Cargo `target` dir that has a
  release build), `cargo:<dir>` (whole `target`), `cargo-registry`, `user-cache`, `trash`. A `cargo*`
  path is accepted only if it is a `target` folder next to a `Cargo.toml` found by the agent itself.
- **Media is never a cleanup item.** No item points at a library folder, and neither the agent nor the
  helper accepts a path from the panel.

## Failed update diagnosis

When the last update failed, the Maszyna page reads the end of the update log and names the cause in
plain words: disk full (link to cleanup), local changes in the server checkout (**Odłóż lokalne zmiany**
= `git stash`, nothing is lost), out of memory (**Zaktualizuj oszczędnie** = `CARGO_BUILD_JOBS=1`),
network, old Rust, sudo prompt in `update.sh`, file permissions, or a compile error (copy for Claude).

## Remove

`npm run host-setup -- --remove` deletes this copy's key lines from the machine, and `~/.lisek-panel` when no other copy's key is left. If you installed
the root helper, also run there: `sudo rm /etc/sudoers.d/lisek-panel /usr/local/libexec/lisek-panel-root && sudo rm -r /etc/lisek-panel`. Then delete `LISEK_HOST_SSH` from `.env`.

## Notifications

With notifications on (Settings), the panel reports: machine unreachable for 3 minutes (and back),
server process stopped (and back), a disk at 90% or more, CPU at 95 °C or more, running on battery,
a disk that reports a SMART failure, and a failed update. Each problem is sent once, not every minute.

## Device history and SMART (agent 11)

Maszyna shows GPU, drive and volume charts. A connection to the server port is not a viewer count.

Install Python 3 on the Linux host and update the agent with `npm run host-setup`
from the panel directory. The agent reads Linux sysfs and local mounted filesystems.
NVIDIA engine readings require nvidia-smi and a supported driver. Intel RC6 is an
estimate of activity. Missing sensors are shown as unavailable.

For optional cached SMART data on Debian with systemd, copy
`deploy/host-agent/setup-smart.sh` to the server, review it and run
`bash setup-smart.sh` as the SSH user used by the panel. This one-time setup
uses sudo. It installs smartmontools if missing and enables lisek-smart.timer.
The system service checks drives every five minutes and writes selected health
fields to `/run/lisek-smart/health.json` for the user's primary group. The agent
ignores cached readings older than 15 minutes. A missing reading does not mean
the drive passed a health check. To stop the timer run
`sudo systemctl disable --now lisek-smart.timer` on the server.

SQLite stores the last sample in each five-minute interval for nine days and
each hourly interval for 400 days. Per-volume forecasts need at least 30 points
over three hours. Device history uses a hash of the Linux machine ID. When
cloning a server, give each installation its own machine ID. Reusing the same
mount point can join volume histories across drive replacements.
