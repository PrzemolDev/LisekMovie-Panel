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
(Ubuntu's first user usually is). If the log stays empty: `sudo usermod -aG systemd-journal lemon`.

## How it connects

- **SSH with a key that can run only one script.** `npm run host-setup` makes a key for the panel
  (`data/host_key`, never leaves your computer) and adds it to `~/.ssh/authorized_keys` on the machine as
  `command="~/.lisek-panel/agent.sh",restrict`. With this key SSH runs the agent and nothing else:
  no shell, no port forwarding, no other commands.
- **The agent** (`deploy/host-agent/lisek-host-agent.sh`, copied to `~/.lisek-panel/agent.sh`) is a
  plain bash script. It reads `/proc`, `/sys`, `df`, `systemctl` and `git log`, and accepts only these
  words: `status`, `live`, `logs`, `follow-logs`, `update-log`, `follow-update`, `restart`, `update`, `version`.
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
   LISEK_HOST_SSH=lemon@192.168.1.20
   # optional:
   # LISEK_HOST_SSH_PORT=22
   # LISEK_HOST_NAME=thinkpad-t450s
   ```
3. In the panel folder run `npm run host-setup`. It asks for the machine's password once (ssh's prompt)
   and ends with a line like `✔ Działa. thinkpad: CPU 4%, RAM 31%, ...`.
4. Restart the panel. For restart and update buttons `PANEL_ACTIONS=1` must be on in `.env`.

Run `npm run host-setup` again after a panel update that changes the agent; it replaces the agent and the key line.

Windows: needs the built-in OpenSSH client (Settings → Apps → Optional features → OpenSSH Client).
Docker: the image includes `openssh-client`; run `npm run host-setup` on a machine with the same
`data/` folder, or copy `data/host_key*` into the volume.

## Agent settings (on the machine)

Optional file `~/.lisek-panel/agent.conf` (bash syntax):

| Setting | Default | Meaning |
| --- | --- | --- |
| `SERVICE` | first systemd unit named `lisek*` | systemd unit of the server |
| `PROCESS` | `lisek-server` | process name, when there is no systemd unit |
| `SERVER_DIR` | `~/lisek` | git checkout of the server (shows the running commit) |
| `UPDATE_CMD` | `bash ~/update.sh` | update command; runs in the background, log in `~/.lisek-panel/update.log` |
| `RESTART_CMD` | empty (use systemctl) | own restart command, e.g. when the server is not a systemd service |
| `LOG_FILE` | empty | log file to show when there is no systemd unit |
| `SERVER_PORT` | `8096` | server port; open connections to it are shown as "Połączenia z serwerem" |
| `WATCH_DIRS` | `/ ~ ~/lisek ~/lisek-file` | folders whose disks are shown |

## Restart

- **systemd user unit** (`systemctl --user`): works without anything else.
- **systemd system unit**: the agent uses `sudo -n systemctl restart <unit>`. Allow exactly that one
  command with `npm run host-setup -- --allow-restart` (asks for the machine's password and then sudo's).
  It writes `/etc/sudoers.d/lisek-panel` and checks it with `visudo` first.
- **No systemd unit** (server started by hand or by `update.sh`): set `RESTART_CMD` in `agent.conf`.
  Until then the restart button is disabled.

## Remove

`npm run host-setup -- --remove` deletes the key line and `~/.lisek-panel` from the machine. If you allowed
restart, also run `sudo rm /etc/sudoers.d/lisek-panel` there. Then delete `LISEK_HOST_SSH` from `.env`.

## Notifications

With notifications on (Settings), the panel reports: machine unreachable for 3 minutes (and back),
server process stopped (and back), a disk at 90% or more, CPU at 95 °C or more, running on battery,
and a failed update. Each problem is sent once, not every minute.
