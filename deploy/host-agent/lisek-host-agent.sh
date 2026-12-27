#!/usr/bin/env bash
# LisekMovie Panel host agent. Runs on the machine with the LisekMovie server, started by SSH.
#
# The panel's SSH key is allowed to run only this script (authorized_keys "command=...,restrict"),
# so the key can't open a shell, forward ports or run anything else. The panel asks for one word,
# which SSH passes in SSH_ORIGINAL_COMMAND:
#   status      machine and service state as JSON (read-only)
#   logs        last lines of the LisekMovie service log (read-only)
#   update-log  last lines of the last update run (read-only)
#   restart     restart the LisekMovie service
#   update      start the update script in the background (pulls and rebuilds the server)
#   live        one line of JSON a second (CPU, RAM, GPU, network, disks), read-only
#   follow-logs, follow-update   the same logs, live, line by line (read-only)
#   version     agent version
#   units, unit-*, server-start/stop, disk-usage, cleanup-scan, clean, git-stash   (stage 1, see below)
#   db-backups, db-backup, db-restore NAME   database backups (backup/restore run as jobs)
#   env-get, env-set KEY vVALUE, env-undo     the server's non-secret .env settings
#   apt-list, apt-refresh, apt-upgrade security|all   system updates (refresh/upgrade run as jobs)
#   power reboot|poweroff [HH:MM], power-cancel, power-status, server-check, install-info
#   job-log, follow-job                      the last job's log
#   net-info, net-test, net-root, security-info, ssh-password on|off, power-settings, power-set lid|profile X,
#   diag                                     quick checks for "Sprawdź wszystko"
#   fs-roots, fs-ls P, fs-mkdir P, fs-rename P N, fs-move P D, fs-trash P WHO, fs-trash-list, fs-untrash R ID,
#   fs-purge R ID, fs-perm check|fix P, fs-get P (stream), fs-put D N OFFSET (stdin), fs-put-done D N SIZE
#                                            file manager in allowed folders (P = "p" + base64url path)
#   fs-read P OFFSET LENGTH, fs-probe P, fs-seek P SECONDS, fs-play P SECONDS   look at a file in the browser (read-only)
#   lib-has P, lib-types                     what the server knows about a path / libraries with their type
#   lib-scan P, lib-scans                    queue a library scan for a folder (like the server's Scan button) / recent scans
#   mb-list, mb-verify NAME, mb-backup [FOLDER], mb-restore NAME   machine settings backups (backup/restore are jobs)
#   sched-list, sched-set NAME WHEN, sched-del NAME, watchdog on|off [N]   schedules and watchdog
#   docker-list, docker-logs NAME, docker-restart NAME, docker-unused   containers
#   docker-update NAME, docker-prune        new image for a compose container / remove unused images (jobs)
# Anything else is refused. Optional settings: ~/.lisek-panel/agent.conf (see below).
set -u
export LC_ALL=C

AGENT_VERSION=13
DIR="$HOME/.lisek-panel"

# ---- settings (override in ~/.lisek-panel/agent.conf) ----
# systemd unit of the LisekMovie server; empty = detect the server process or a known server unit
SERVICE=""
# process name of the server, used when there is no systemd unit
PROCESS="lisek-server"
# folder with the server's git checkout (for the running commit)
SERVER_DIR="$HOME/lisek"
# command that pulls and rebuilds the server (used when the root helper cannot update it, see update())
UPDATE_CMD="bash $HOME/update.sh"
# command that restarts the server; empty = systemctl (user unit, or system unit through sudo -n)
RESTART_CMD=""
# port the LisekMovie server listens on (counts connected clients)
SERVER_PORT=8096
# folders whose disks are shown
WATCH_DIRS="/ $HOME $HOME/lisek $HOME/lisek-file"
# shellcheck disable=SC1091
[ -f "$DIR/agent.conf" ] && . "$DIR/agent.conf"
# sysfs root (tests point it at a fake tree)
SYS="${SYS_ROOT:-/sys}"

mkdir -p "$DIR" 2>/dev/null
UPDATE_LOG="$DIR/update.log"
UPDATE_STATE="$DIR/update.state"
# long root-helper jobs started from the panel (database backup/restore, system updates): one at a time
JOB_LOG="$DIR/job.log"
JOB_STATE="$DIR/job.state"

# ---- JSON helpers (no jq needed) ----
js() {
	local s
	s=$(printf '%s' "${1-}" | tr -d '\000-\010\013-\037')
	s=${s//\\/\\\\}
	s=${s//\"/\\\"}
	s=${s//$'\n'/\\n}
	s=${s//$'\t'/\\t}
	s=${s//$'\r'/}
	printf '"%s"' "$s"
}
num() { # a number, or null
	case "${1-}" in '' | *[!0-9.-]* | . | - ) printf 'null' ;; *) printf '%s' "$1" ;; esac
}

# ---- systemd unit ----
unit_scope() { # prints "user", "system" or nothing
	if [ -n "${DETECTED_SCOPE:-}" ]; then echo "$DETECTED_SCOPE"; return; fi
	command -v systemctl >/dev/null 2>&1 || return 0
	[ -n "$SERVICE" ] || return 0
	if systemctl --user cat "$SERVICE" >/dev/null 2>&1; then echo user; return; fi
	if systemctl cat "$SERVICE" >/dev/null 2>&1; then echo system; fi
}
find_service() {
	# Never use a timer's oneshot service for status, logs or restart.
	case "$SERVICE" in lisek-smart|lisek-smart.service|lisek-panel-*) SERVICE="" ;; esac
	[ -z "$SERVICE" ] || return 0
	command -v systemctl >/dev/null 2>&1 || return 0
	local pid unit scope fallback="" fallback_scope=""
	# Prefer the running server's unit, including custom LisekMovie unit names.
	while read -r pid; do
		[[ "$pid" =~ ^[0-9]+$ ]] || continue
		unit=$(awk -F/ '$NF ~ /^lisek[A-Za-z0-9@._-]*\.service$/ {print $NF; exit}' "/proc/$pid/cgroup" 2>/dev/null)
		case "$unit" in ""|lisek-smart.service|lisek-panel-*) continue ;; esac
		SERVICE="$unit"
		if grep -q '/user.slice/' "/proc/$pid/cgroup" 2>/dev/null; then DETECTED_SCOPE=user; else DETECTED_SCOPE=system; fi
		return 0
	done < <(pgrep -x "$PROCESS" 2>/dev/null)
	# If stopped, only consider known server units. Prefer active over inactive.
	local -a args
	for scope in user system; do
		args=()
		if [ "$scope" = user ]; then args=(--user); fi
		while read -r unit _; do
			case "$unit" in
				lisek-server.service|lisekmovie-server.service|lisekmovie.service|lisek.service)
					if systemctl "${args[@]}" is-active --quiet "$unit" 2>/dev/null; then
						SERVICE="$unit"
						DETECTED_SCOPE="$scope"
						return 0
					fi
					if [ -z "$fallback" ]; then fallback="$unit"; fallback_scope="$scope"; fi
					;;
			esac
		done < <(systemctl "${args[@]}" list-unit-files --type=service --no-legend 2>/dev/null)
	done
	SERVICE="$fallback"
	DETECTED_SCOPE="$fallback_scope"
}
sc() { # systemctl in the right scope
	if [ "$SCOPE" = user ]; then systemctl --user "$@"; else systemctl "$@"; fi
}

# GPUs: /sys/class/drm/cardN (not the connector entries like card0-HDMI-A-1)
gpu_cards() { local c; for c in "$SYS"/class/drm/card[0-9]*; do case "${c##*/}" in *-*) ;; *) [ -e "$c/device" ] && echo "$c" ;; esac; done; }
# Intel: time the GPU spent idle (RC6) in ms; busy = 1 - idle/elapsed over the 1 s sample
rc6() { cat "$1/power/rc6_residency_ms" 2>/dev/null || cat "$1/gt/gt0/rc6_residency_ms" 2>/dev/null; }

# per core: "cpuN total idle"
core_sample() { awk '/^cpu[0-9]/{idle=$5+$6; t=0; for(i=2;i<=NF;i++) t+=$i; print $1, t, idle}' /proc/stat; }
# whole disks only: "name sectorsRead sectorsWritten"
disk_sample() { local b; for b in "$SYS"/block/*; do b=${b##*/}; case "$b" in loop*|ram*|zram*|dm-*|sr*) continue ;; esac; awk -v n="$b" '$3==n{print n, $6, $10}' /proc/diskstats; done; }
# "iface rx tx" (bytes since boot)
net_sample() { awk 'NR>2{ gsub(/:/, " "); print $1, $2, $10 }' /proc/net/dev; }

cpu_sample() { awk '/^cpu /{idle=$5+$6; t=0; for(i=2;i<=NF;i++) t+=$i; print t, idle; exit}' /proc/stat; }

# Enrich the existing JSON stream in one persistent, unprivileged process.
devices() {
	if ! command -v python3 >/dev/null; then cat; return; fi
	python3 -I -u -c "$(cat <<'PYDEV'
import  hashlib, json, os, re, shutil, subprocess, sys, time
from pathlib import Path
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

root, mode = Path(sys.argv[1]), sys.argv[2]
live = mode == "live"
previous = {}
def text(path):
    try:
        return path.read_text().strip()
    except OSError:
        return ""

def number(raw, scale=1):
    m = re.match(r"^(-?[0-9]+(?:\.[0-9]+)?)(?:\s|$)", str(raw).strip())
    return round(float(m[1])*scale, 2) if m else None

def run(args, timeout=2):
    try:
        return subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True,
                              text=True, errors="replace", timeout=timeout).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ""

def identity(value):
    return hashlib.sha256(value.encode()).hexdigest()[:20]

def sensor(dev, *names):
    for base in (dev/"hwmon", dev.parent/"hwmon"):
        for name in names:
            for path in base.glob("hwmon*/"+name):
                val = text(path)
                if val:
                    return val
    return ""

def nvidia():
    if not shutil.which("nvidia-smi"):
        return []
    try:
        xml = ET.fromstring(run(["nvidia-smi", "-q", "-x"], 1.5))
    except ET.ParseError:
        return []
    result = []
    for gpu in xml.findall("gpu"):
        def field(name, scale=1):
            return number(gpu.findtext(name), scale)
        result.append(dict(id=gpu.findtext("uuid") or gpu.get("id"), driver="nvidia",
            vendor="0x10de", name=gpu.findtext("product_name"), busy=field("utilization/gpu_util"),
            encode=field("utilization/encoder_util"), decode=field("utilization/decoder_util"),
            watts=field("gpu_power_readings/power_draw") or field("power_readings/power_draw"),
            temp=field("temperature/gpu_temp"), mhz=field("clocks/graphics_clock"),
            maxMhz=field("max_clocks/graphics_clock"), vramUsed=field("fb_memory_usage/used",1048576),
            vramTotal=field("fb_memory_usage/total",1048576)))
    return result

def graphics(row, now):
    old = iter(g for g in row.get("gpus",[]) if g.get("driver") != "nvidia")
    cards = []
    for card in sorted((root/"class/drm").glob("card[0-9]*")):
        dev = (card/"device").resolve()
        if "-" in card.name or not dev.exists():
            continue
        driver = (dev/"driver").resolve().name
        if driver == "nvidia":
            continue
        g = next(old, {})
        key = dev.name if dev.name != "device" else card.name
        busy = number(text(dev/"gpu_busy_percent"))
        rc = number(text(card/"power/rc6_residency_ms") or text(card/"gt/gt0/rc6_residency_ms"))
        if rc is not None:
            prior = previous.get(key)
            if prior and rc >= prior[1] and now > prior[0]:
                busy = round(max(0,min(100,100-(rc-prior[1])/(now-prior[0])/10)),1)
            previous[key] = (now,rc)
        g.update(id=key,busy=busy if busy is not None else g.get("busy"),
                 temp=number(sensor(dev,"temp1_input"),.001),
                 watts=number(sensor(dev,"power1_average","power1_input"),.000001))
        for name,path in [("mhz",card/"gt_act_freq_mhz"),("vramUsed",dev/"mem_info_vram_used"),("vramTotal",dev/"mem_info_vram_total")]:
            val = number(text(path))
            if val is not None:
                g[name]=val
        cards.append(g)
    nv = nvidia()
    if not nv and not live:
        nv = [g for g in row.get("gpus",[]) if g.get("driver")=="nvidia"]
    return cards + nv

def smart(d):
    name = d["name"]
    dev = (root/"block"/name/"device").resolve()
    uid = text(root/"block"/name/"wwid") or text(dev/"wwid") or text(dev/"serial")
    d["id"] = identity(uid or name+str(d.get("model"))+str(d.get("size")))
    d["temp"] = number(sensor(dev,"temp1_input"),.001)
    d["smart"] = None
    try:
        cached=json.loads(text(Path("/run/lisek-smart/health.json")))
        sample=cached["drives"].get(name,{})
        if sample and 0 <= time.time()-cached["time"] <= 900 and sample.get("id",d["id"])==d["id"]:
            d.update({k:v for k,v in sample.items() if k in ("smart","temp","hours","wear")})
            return
    except (ValueError,TypeError,KeyError,AttributeError):
        pass
    if not re.fullmatch(r"(?:sd[a-z]+|hd[a-z]+|nvme\d+n\d+|vd[a-z]+)",name):
        return
    if shutil.which("smartctl"):
        raw = run(["smartctl","-n","standby","-j","-H","-A","/dev/"+name],2)
        try:
            info=json.loads(raw)
        except ValueError:
            info={}
        d["smart"]=info.get("smart_status",{}).get("passed")
        d["temp"]=info.get("temperature",{}).get("current", d["temp"])
        d["wear"]=info.get("nvme_smart_health_information_log",{}).get("percentage_used")
        d["hours"]=info.get("power_on_time",{}).get("hours")
    if d["smart"] is None and shutil.which("busctl") and name.startswith("sd"):
        # UDisks cached properties only. Do not start a self-test or wake disks.
        base=["busctl","--system","--auto-start=no","get-property","org.freedesktop.UDisks2"]
        obj=run(base+["/org/freedesktop/UDisks2/block_devices/"+name,"org.freedesktop.UDisks2.Block","Drive"],.6)
        drive=re.search(r'"(/org/freedesktop/UDisks2/drives/\w+)"',obj)
        if drive:
            props=base+[drive[1],"org.freedesktop.UDisks2.Drive.Ata"]
            if re.match(r"t [1-9]",run(props+["SmartUpdated"],.6)):
                d["smart"]={"b true":False,"b false":True}.get(run(props+["SmartFailing"],.6).strip())
                temp=number(run(props+["SmartTemperature"],.6)[2:])
                if temp and temp>200:
                    d["temp"]=round(temp-273.15,1)

def mounts(row):
    seen={d["mount"]:d for d in row["disks"]}
    paths=set()
    for entry in text(Path("/proc/self/mountinfo")).splitlines():
        left,_,right=entry.partition(" - ")
        fields=left.split()
        fs=right.split()
        if len(fields)<6 or len(fs)<2 or not fs[1].startswith("/dev/") or fs[0] in ("squashfs","iso9660","udf"):
            continue
        path=re.sub(r"\\([0-7]{3})",lambda m:chr(int(m[1],8)),fields[4])
        if path not in seen and (fields[2] in paths or "ro" in fields[5].split(",")):
            continue
        paths.add(fields[2])
        try:
            st=os.statvfs(path)
        except OSError:
            continue
        if st.f_blocks:
            seen[path]=dict(mount=path,path=path,source=fs[1],size=st.f_blocks*st.f_frsize,
                            used=(st.f_blocks-st.f_bfree)*st.f_frsize,avail=st.f_bavail*st.f_frsize)
    row["disks"]=list(seen.values())

def rates(now):
    result=[]
    for stat in (root/"block").glob("*/stat"):
        name=stat.parent.name
        if name.startswith(("ram","loop","dm-","sr","zram")):
            continue
        v=text(stat).split()
        if len(v)<7:
            continue
        counts=(int(v[2]),int(v[6]))
        last=previous.get(("disk",name))
        previous[("disk",name)]=(now,counts)
        if last and now>last[0]:
            r,w=[max(0,round((x-y)*512/(now-last[0]))) for x,y in zip(counts,last[1])]
            result.append(dict(name=name,readBps=r,writeBps=w))
    return result

for line in sys.stdin:
    try:
        row=json.loads(line)
        now=time.monotonic()
        row["gpus"]=graphics(row,now)
        if live:
            row["drives"]=rates(now)
            row["gpu"]=row["gpus"][0].get("busy") if row["gpus"] else None
        else:
            row["machineKey"]=identity(text(Path("/etc/machine-id")) or row["hostname"])
            mounts(row)
            with ThreadPoolExecutor(max_workers=4) as pool:
                list(pool.map(smart,row["drives"]))
        print(json.dumps(row,separators=(",",":"),allow_nan=False))
    except BrokenPipeError:
        break
    except Exception:
        print(line,end="")
PYDEV
)" "$SYS" "$1"
}


status() {
	find_service
	SCOPE=$(unit_scope)
	local t1 i1 t2 i2 cpu
	local -A r1=()
	local g ms1 ms2
	for g in $(gpu_cards); do r1[$g]=$(rc6 "$g"); done
	local cores1 cores2 dstat1 dstat2 nets1 nets2
	ms1=$(date +%s%3N)
	read -r t1 i1 < <(cpu_sample)
	cores1=$(core_sample); dstat1=$(disk_sample); nets1=$(net_sample)
	sleep 1
	read -r t2 i2 < <(cpu_sample)
	cores2=$(core_sample); dstat2=$(disk_sample); nets2=$(net_sample)
	ms2=$(date +%s%3N)
	cpu=$(awk -v a="$((t2 - t1))" -v b="$((i2 - i1))" 'BEGIN{ if (a>0) printf "%.1f", (a-b)*100/a; else print 0 }')

	local up load1 load5 load15
	up=$(awk '{printf "%d", $1}' /proc/uptime)
	read -r load1 load5 load15 _ < /proc/loadavg
	local mt ma st sf
	mt=$(awk '/^MemTotal:/{print $2*1024}' /proc/meminfo)
	ma=$(awk '/^MemAvailable:/{print $2*1024}' /proc/meminfo)
	st=$(awk '/^SwapTotal:/{print $2*1024}' /proc/meminfo)
	sf=$(awk '/^SwapFree:/{print $2*1024}' /proc/meminfo)
	local os=""
	[ -r /etc/os-release ] && os=$(. /etc/os-release && printf '%s' "${PRETTY_NAME:-$NAME}")
	local model
	model=$(awk -F': ' '/^model name/{print $2; exit}' /proc/cpuinfo)

	printf '{"agent":%s,"time":%s,"hostname":%s,"os":%s,"kernel":%s,"cpuModel":%s,"cores":%s,' \
		"$AGENT_VERSION" "$(date +%s)" "$(js "$(hostname)")" "$(js "$os")" "$(js "$(uname -r)")" "$(js "$model")" "$(num "$(nproc 2>/dev/null)")"
	printf '"uptime":%s,"load":[%s,%s,%s],"cpu":%s,' "$(num "$up")" "$(num "$load1")" "$(num "$load5")" "$(num "$load15")" "$(num "$cpu")"
	printf '"mem":{"total":%s,"available":%s,"swapTotal":%s,"swapFree":%s},' "$(num "$mt")" "$(num "$ma")" "$(num "$st")" "$(num "$sf")"

	# disks: one entry per mount point
	printf '"disks":['
	local first=1 seen=" " d line
	for d in $WATCH_DIRS; do
		[ -e "$d" ] || continue
		line=$(df -P -B1 "$d" 2>/dev/null | awk 'NR==2{print $6"\t"$2"\t"$3"\t"$4}')
		[ -n "$line" ] || continue
		local mnt size used avail
		IFS=$'\t' read -r mnt size used avail <<<"$line"
		case "$seen" in *" $mnt "*) continue ;; esac
		seen="$seen$mnt "
		[ $first = 1 ] || printf ','
		first=0
		printf '{"mount":%s,"path":%s,"size":%s,"used":%s,"avail":%s}' "$(js "$mnt")" "$(js "$d")" "$(num "$size")" "$(num "$used")" "$(num "$avail")"
	done
	printf '],'

	# temperatures and fans (hwmon: coretemp, thinkpad, acpitz, ...)
	printf '"temps":['
	first=1
	local h f name label v n=0
	for h in "$SYS"/class/hwmon/hwmon*; do
		[ -r "$h/name" ] || continue
		name=$(cat "$h/name" 2>/dev/null)
		for f in "$h"/temp*_input; do
			[ -r "$f" ] || continue
			v=$(cat "$f" 2>/dev/null) || continue
			[ -n "$v" ] || continue
			label=$(cat "${f%_input}_label" 2>/dev/null || true)
			[ $n -lt 24 ] || break
			n=$((n + 1))
			[ $first = 1 ] || printf ','
			first=0
			printf '{"chip":%s,"label":%s,"c":%s}' "$(js "$name")" "$(js "$label")" "$(awk -v x="$v" 'BEGIN{printf "%.1f", x/1000}')"
		done
	done
	if [ $first = 1 ]; then # no hwmon: thermal zones
		for f in "$SYS"/class/thermal/thermal_zone*/temp; do
			[ -r "$f" ] || continue
			v=$(cat "$f" 2>/dev/null) || continue
			[ $first = 1 ] || printf ','
			first=0
			printf '{"chip":%s,"label":"","c":%s}' "$(js "$(cat "$(dirname "$f")/type" 2>/dev/null)")" "$(awk -v x="$v" 'BEGIN{printf "%.1f", x/1000}')"
		done
	fi
	printf '],"fans":['
	first=1
	for f in "$SYS"/class/hwmon/hwmon*/fan*_input; do
		[ -r "$f" ] || continue
		v=$(cat "$f" 2>/dev/null) || continue
		[ $first = 1 ] || printf ','
		first=0
		printf '%s' "$(num "$v")"
	done
	printf '],'

	# battery (a laptop as a server: is it on the charger?)
	local b ac=""
	for b in "$SYS"/class/power_supply/*; do
		[ "$(cat "$b/type" 2>/dev/null)" = Mains ] && ac=$(cat "$b/online" 2>/dev/null)
	done
	printf '"power":{"ac":%s,"batteries":[' "$( [ "$ac" = 1 ] && echo true || { [ "$ac" = 0 ] && echo false || echo null; })"
	first=1
	for b in "$SYS"/class/power_supply/BAT*; do
		[ -r "$b/capacity" ] || continue
		[ $first = 1 ] || printf ','
		first=0
		printf '{"name":%s,"percent":%s,"status":%s}' "$(js "${b##*/}")" "$(num "$(cat "$b/capacity" 2>/dev/null)")" "$(js "$(cat "$b/status" 2>/dev/null)")"
	done
	printf ']},'

	# graphics: Intel (i915: frequency + busy from RC6), AMD (gpu_busy_percent, VRAM), NVIDIA (nvidia-smi)
	printf '"gpus":['
	first=1
	local dev drv vid busy cur mx vu vt gname r2
	for g in $(gpu_cards); do
		dev=$(readlink -f "$g/device")
		drv=$(basename "$(readlink -f "$g/device/driver" 2>/dev/null)" 2>/dev/null)
		vid=$(cat "$g/device/vendor" 2>/dev/null)
		[ "$drv" = nvidia ] && continue
		busy="" cur="" mx="" vu="" vt=""
		gname=""
		command -v lspci >/dev/null 2>&1 && gname=$(lspci -s "${dev##*/}" 2>/dev/null | sed 's/^[^:]*: //; s/^[^:]*:[^:]*: //' | head -n1)
		if [ -r "$g/device/gpu_busy_percent" ]; then
			busy=$(cat "$g/device/gpu_busy_percent" 2>/dev/null)
			vu=$(cat "$g/device/mem_info_vram_used" 2>/dev/null)
			vt=$(cat "$g/device/mem_info_vram_total" 2>/dev/null)
		fi
		cur=$(cat "$g/gt_act_freq_mhz" 2>/dev/null || cat "$g/gt_cur_freq_mhz" 2>/dev/null)
		mx=$(cat "$g/gt_max_freq_mhz" 2>/dev/null)
		r2=$(rc6 "$g")
		if [ -z "$busy" ] && [ -n "${r1[$g]:-}" ] && [ -n "$r2" ] && [ "$ms2" -gt "$ms1" ]; then
			busy=$(awk -v a="${r1[$g]}" -v b="$r2" -v t="$((ms2 - ms1))" 'BEGIN{ x = 100 - (b-a)*100/t; if (x<0) x=0; if (x>100) x=100; printf "%.0f", x }')
		fi
		[ $first = 1 ] || printf ','
		first=0
		printf '{"name":%s,"driver":%s,"vendor":%s,"busy":%s,"mhz":%s,"maxMhz":%s,"vramUsed":%s,"vramTotal":%s,"temp":null}' \
			"$(js "$gname")" "$(js "$drv")" "$(js "$vid")" "$(num "$busy")" "$(num "$cur")" "$(num "$mx")" "$(num "$vu")" "$(num "$vt")"
	done
	if ! command -v python3 >/dev/null && command -v nvidia-smi >/dev/null 2>&1; then
		local nn nu nt nmu nmt
		while IFS=',' read -r nn nu nt nmu nmt; do
			nmu=${nmu// /}; nmt=${nmt// /}; [[ $nmu =~ ^[0-9]+$ ]] || nmu=0; [[ $nmt =~ ^[0-9]+$ ]] || nmt=0
			[ -n "$nn" ] || continue
			[ $first = 1 ] || printf ','
			first=0
			printf '{"name":%s,"driver":"nvidia","vendor":"0x10de","busy":%s,"mhz":null,"maxMhz":null,"vramUsed":%s,"vramTotal":%s,"temp":%s}' \
				"$(js "$(echo "$nn" | sed 's/^ *//')")" "$(num "${nu// /}")" "$(num "$(( nmu * 1048576 ))")" "$(num "$(( nmt * 1048576 ))")" "$(num "${nt// /}")"
		done < <(nvidia-smi --query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total --format=csv,noheader,nounits 2>/dev/null)
	fi
	printf '],'

	# ---- more about the machine ----
	local dmi="$SYS/class/dmi/id"
	printf '"machine":{"vendor":%s,"product":%s,"version":%s,"bios":%s},' "$(js "$(cat "$dmi/sys_vendor" 2>/dev/null)")" "$(js "$(cat "$dmi/product_name" 2>/dev/null)")" "$(js "$(cat "$dmi/product_version" 2>/dev/null)")" "$(js "$(cat "$dmi/bios_version" 2>/dev/null)")"
	# cores: usage over the 1 s sample, frequency, governor
	printf '"coreUse":['
	awk 'NR==FNR{t[$1]=$2; i[$1]=$3; next} ($1 in t){a=$2-t[$1]; b=$3-i[$1]; printf "%s%.0f", (n++?",":""), (a>0 ? (a-b)*100/a : 0)}' <(echo "$cores1") <(echo "$cores2")
	printf '],'
	local fq fmax gov
	fq=$(cat "$SYS"/devices/system/cpu/cpu[0-9]*/cpufreq/scaling_cur_freq 2>/dev/null | awk '{s+=$1; n++} END{ if (n) printf "%.0f", s/n/1000 }')
	[ -z "$fq" ] && fq=$(awk -F': ' '/^cpu MHz/{s+=$2; n++} END{ if (n) printf "%.0f", s/n }' /proc/cpuinfo)
	fmax=$(awk '{printf "%.0f", $1/1000}' "$SYS/devices/system/cpu/cpu0/cpufreq/cpuinfo_max_freq" 2>/dev/null)
	gov=$(cat "$SYS/devices/system/cpu/cpu0/cpufreq/scaling_governor" 2>/dev/null)
	printf '"cpuMhz":%s,"cpuMaxMhz":%s,"governor":%s,' "$(num "$fq")" "$(num "$fmax")" "$(js "$gov")"
	printf '"memDetail":{"cached":%s,"buffers":%s,"shared":%s},' "$(num "$(awk '/^Cached:/{print $2*1024}' /proc/meminfo)")" "$(num "$(awk '/^Buffers:/{print $2*1024}' /proc/meminfo)")" "$(num "$(awk '/^Shmem:/{print $2*1024}' /proc/meminfo)")"
	# physical disks: model, type, size, read/write speed now
	printf '"drives":['
	first=1
	local dn r1s w1s r2s w2s dt
	dt=$(( ms2 > ms1 ? ms2 - ms1 : 1000 ))
	while read -r dn r2s w2s; do
		[ -n "$dn" ] || continue
		read -r _ r1s w1s < <(echo "$dstat1" | awk -v n="$dn" '$1==n')
		[ $first = 1 ] || printf ','
		first=0
		printf '{"name":%s,"model":%s,"ssd":%s,"size":%s,"readBps":%s,"writeBps":%s}' "$(js "$dn")" "$(js "$(cat "$SYS/block/$dn/device/model" 2>/dev/null | sed 's/ *$//')")" \
			"$( [ "$(cat "$SYS/block/$dn/queue/rotational" 2>/dev/null)" = 0 ] && echo true || echo false)" "$(num "$(( $(cat "$SYS/block/$dn/size" 2>/dev/null || echo 0) * 512 ))")" \
			"$(num "$(( (${r2s:-0} - ${r1s:-0}) * 512 * 1000 / dt ))")" "$(num "$(( (${w2s:-0} - ${w1s:-0}) * 512 * 1000 / dt ))")"
	done <<<"$dstat2"
	printf '],'
	# network cards: state, address, link speed, traffic now
	printf '"ifaces":['
	first=1
	local nn rx2 tx2 rx1 tx1 ip4 spd
	while read -r nn rx2 tx2; do
		[ -n "$nn" ] && [ "$nn" != lo ] || continue
		read -r _ rx1 tx1 < <(echo "$nets1" | awk -v n="$nn" '$1==n')
		ip4=$(ip -4 -o addr show dev "$nn" 2>/dev/null | awk '{print $4}' | head -n1)
		spd=$(cat "$SYS/class/net/$nn/speed" 2>/dev/null)
		[ "${spd:-0}" -gt 0 ] 2>/dev/null || spd=""
		[ $first = 1 ] || printf ','
		first=0
		printf '{"name":%s,"state":%s,"ip":%s,"mbit":%s,"wifi":%s,"rxBps":%s,"txBps":%s}' "$(js "$nn")" "$(js "$(cat "$SYS/class/net/$nn/operstate" 2>/dev/null)")" "$(js "$ip4")" "$(num "$spd")" \
			"$( [ -d "$SYS/class/net/$nn/wireless" ] && echo true || echo false)" "$(num "$(( (rx2 - ${rx1:-$rx2}) * 1000 / dt ))")" "$(num "$(( (tx2 - ${tx1:-$tx2}) * 1000 / dt ))")"
	done <<<"$nets2"
	printf '],'
	# battery health
	local bf bd bc
	for b in "$SYS"/class/power_supply/BAT*; do
		[ -r "$b/capacity" ] || continue
		bf=$(cat "$b/energy_full" 2>/dev/null || cat "$b/charge_full" 2>/dev/null)
		bd=$(cat "$b/energy_full_design" 2>/dev/null || cat "$b/charge_full_design" 2>/dev/null)
		bc=$(cat "$b/cycle_count" 2>/dev/null)
		break
	done
	printf '"batteryHealth":{"percent":%s,"cycles":%s},' "$( [ -n "${bf:-}" ] && [ "${bd:-0}" -gt 0 ] 2>/dev/null && awk -v a="$bf" -v b="$bd" 'BEGIN{printf "%.0f", a*100/b}' || printf null)" "$(num "${bc:-}")"
	# top programs by CPU (average since start) and by RAM
	printf '"top":{"cpu":['
	ps -eo pid=,pcpu=,rss=,comm= --sort=-pcpu 2>/dev/null | head -n 6 | awk '{ name=$0; sub(/^ *[0-9]+ +[0-9.]+ +[0-9]+ +/, "", name); gsub(/["\\]|[[:cntrl:]]/, "", name); printf "%s{\"pid\":%d,\"name\":\"%s\",\"cpu\":%s,\"rss\":%d}", (n++?",":""), $1, name, $2, $3*1024 }'
	printf '],"mem":['
	ps -eo pid=,pcpu=,rss=,comm= --sort=-rss 2>/dev/null | head -n 6 | awk '{ name=$0; sub(/^ *[0-9]+ +[0-9.]+ +[0-9]+ +/, "", name); gsub(/["\\]|[[:cntrl:]]/, "", name); printf "%s{\"pid\":%d,\"name\":\"%s\",\"cpu\":%s,\"rss\":%d}", (n++?",":""), $1, name, $2, $3*1024 }'
	printf ']},'
	# system: processes, logged-in users, clients connected to the server, failed units, updates, reboot
	local conns="" failed="" upd="" sec=""
	command -v ss >/dev/null 2>&1 && conns=$(ss -Htn state established "( sport = :$SERVER_PORT )" 2>/dev/null | wc -l)
	command -v systemctl >/dev/null 2>&1 && failed=$(systemctl --failed --no-legend 2>/dev/null | grep -c .)
	if [ -x /usr/lib/update-notifier/apt-check ]; then IFS=';' read -r upd sec < <(/usr/lib/update-notifier/apt-check 2>&1 | tail -n1); fi
	printf '"system":{"procs":%s,"users":%s,"clients":%s,"port":%s,"failedUnits":%s,"updates":%s,"securityUpdates":%s,"rebootRequired":%s,"bootTime":%s},' \
		"$(num "$(ls -d /proc/[0-9]* 2>/dev/null | wc -l)")" "$(num "$(who 2>/dev/null | wc -l)")" "$(num "$conns")" "$(num "$SERVER_PORT")" "$(num "$failed")" "$(num "$upd")" "$(num "$sec")" \
		"$( [ -f /var/run/reboot-required ] && echo true || echo false)" "$(num "$(( $(date +%s) - up ))")"

	# network: bytes since boot, all interfaces except loopback, WireGuard and Docker's bridges (their traffic would count twice)
	local rx tx
	read -r rx tx < <(awk 'NR>2{ gsub(/:/, " "); if ($1 != "lo" && $1 !~ /^(wg|veth|docker|br-|virbr)/) { r+=$2; t+=$10 } } END{ printf "%d %d", r, t }' /proc/net/dev)
	printf '"net":{"rx":%s,"tx":%s},' "$(num "$rx")" "$(num "$tx")"

	# the LisekMovie service
	local active="" since="" pid="" nrestarts="" result=""
	if [ -n "$SCOPE" ]; then
		active=$(sc is-active "$SERVICE" 2>/dev/null)
		since=$(sc show -p ActiveEnterTimestamp --value "$SERVICE" 2>/dev/null)
		pid=$(sc show -p MainPID --value "$SERVICE" 2>/dev/null)
		nrestarts=$(sc show -p NRestarts --value "$SERVICE" 2>/dev/null)
		result=$(sc show -p Result --value "$SERVICE" 2>/dev/null)
		[ "$pid" = 0 ] && pid=""
	fi
	[ -z "$pid" ] && pid=$(pgrep -x "$PROCESS" 2>/dev/null | head -n1)
	local rss="" pcpu="" etimes=""
	if [ -n "$pid" ]; then read -r rss pcpu etimes < <(ps -o rss=,pcpu=,etimes= -p "$pid" 2>/dev/null); fi
	local running=false
	if [ -n "$SCOPE" ]; then [ "$active" = active ] && running=true; elif [ -n "$etimes" ]; then running=true; fi
	printf '"service":{"name":%s,"manager":%s,"state":%s,"running":%s,"since":%s,"pid":%s,"restarts":%s,"result":%s,"rss":%s,"cpu":%s,"seconds":%s,"canRestart":%s},' \
		"$(js "${SERVICE:-$PROCESS}")" "$(js "${SCOPE:-none}")" "$(js "$active")" "$running" "$(js "$since")" "$(num "$pid")" "$(num "$nrestarts")" "$(js "$result")" \
		"$( [ -n "$rss" ] && num "$((rss * 1024))" || printf null)" "$(num "$pcpu")" "$(num "$etimes")" \
		"$( { [ -n "$RESTART_CMD" ] || [ "$SCOPE" = user ] || { [ "$SCOPE" = system ] && { has_root || sudo -n -l systemctl restart "$SERVICE" >/dev/null 2>&1; }; }; } && echo true || echo false)"

	# the server's code: running commit
	local commit=""
	[ -d "$SERVER_DIR/.git" ] && commit=$(git -C "$SERVER_DIR" log -1 --format='%h%x09%cI%x09%s' 2>/dev/null)
	local ch="" cd="" cs=""
	[ -n "$commit" ] && IFS=$'\t' read -r ch cd cs <<<"$commit"
	printf '"code":{"dir":%s,"commit":%s,"date":%s,"subject":%s},' "$(js "$SERVER_DIR")" "$(js "$ch")" "$(js "$cd")" "$(js "$cs")"

	# the last update run
	local us="" ucode="" ustart="" uend="" upid=""
	[ -r "$UPDATE_STATE" ] && read -r us ucode ustart uend upid < "$UPDATE_STATE"
	if [ "$us" = running ] && [ -n "$upid" ] && ! kill -0 "$upid" 2>/dev/null; then us=lost; fi
	printf '"rootHelper":%s,' "$(has_root && echo true || echo false)"
	printf '"update":{"state":%s,"exit":%s,"started":%s,"finished":%s,"available":%s},' \
		"$(js "${us:-never}")" "$(num "$ucode")" "$(num "$ustart")" "$(num "$uend")" "$( [ -n "$UPDATE_CMD" ] && echo true || echo false)"
	printf '"job":%s' "$(job_json)"
	printf '}\n'
}

reply() { printf '{"ok":%s,"message":%s}\n' "$1" "$(js "$2")"; }

restart() {
	find_service
	SCOPE=$(unit_scope)
	local out
	if [ -n "$RESTART_CMD" ]; then
		out=$(bash -c "$RESTART_CMD" 2>&1) && reply true "Restarted." || reply false "$out"
	elif [ "$SCOPE" = user ]; then
		out=$(systemctl --user restart "$SERVICE" 2>&1) && reply true "Restarted $SERVICE." || reply false "$out"
	elif [ "$SCOPE" = system ] && has_root; then
		root server restart
	elif [ "$SCOPE" = system ]; then
		out=$(sudo -n systemctl restart "$SERVICE" 2>&1) && reply true "Restarted $SERVICE." || reply false "no-sudo: $out"
	else
		reply false "no-service: no systemd unit found and RESTART_CMD is not set in $DIR/agent.conf"
	fi
}

# The root helper (version 2+, with SRC_DIR) runs the same pull + rebuild as update.sh without asking
# for the sudo password; otherwise UPDATE_CMD runs as this user.
root_update_cmd() {
	has_root || return 1
	local v; v=$(sudo -n "$ROOT_HELPER" version 2>/dev/null | sed -n 's/.*"helper":\([0-9]*\).*/\1/p')
	[ "${v:-0}" -ge 2 ] || return 1
	if [ "$v" -ge 7 ]; then
		# Helper 7 finds the installation itself (install.conf, .deb, docker compose, checkout) and updates it the same way.
		sudo -n "$ROOT_HELPER" install-info 2>/dev/null | grep -q '"safe":true' || return 1
		sudo -n "$ROOT_HELPER" install-info 2>/dev/null | grep -q '"method":"unknown"' && return 1
	else
		[ -r /etc/lisek-panel/root.conf ] && grep -q '^SRC_DIR=/' /etc/lisek-panel/root.conf || return 1
	fi
	printf 'sudo -n %s server-update %s' "$ROOT_HELPER" "${1:-}"
}

update() {
	local via
	via=$(root_update_cmd "${1:-}") && UPDATE_CMD="$via"
	[ -n "$UPDATE_CMD" ] || { reply false "UPDATE_CMD is empty"; return; }
	local us="" upid=""
	[ -r "$UPDATE_STATE" ] && read -r us _ _ _ upid < "$UPDATE_STATE"
	if [ "$us" = running ] && [ -n "$upid" ] && kill -0 "$upid" 2>/dev/null; then reply false "already-running"; return; fi
	# Detached from the SSH session: the panel's connection ends now, the update keeps going.
	UPDATE_CMD="$UPDATE_CMD" UPDATE_LOG="$UPDATE_LOG" UPDATE_STATE="$UPDATE_STATE" setsid nohup bash -c '
		start=$(date +%s)
		echo "running - $start - $$" > "$UPDATE_STATE"
		{ echo "== update started $(date -Is)"; cd "$HOME" && bash -c "$UPDATE_CMD"; } > "$UPDATE_LOG" 2>&1 < /dev/null
		code=$?
		echo "== finished with exit code $code at $(date -Is)" >> "$UPDATE_LOG"
		echo "done $code $start $(date +%s) -" > "$UPDATE_STATE"
	' > /dev/null 2>&1 < /dev/null &
	reply true "started"
}

logs() {
	find_service
	SCOPE=$(unit_scope)
	local out=""
	if [ "$SCOPE" = user ]; then out=$(journalctl --user -u "$SERVICE" -n 80 --no-pager -o short-iso 2>&1)
	elif [ "$SCOPE" = system ]; then out=$(journalctl -u "$SERVICE" -n 80 --no-pager -o short-iso 2>&1)
	elif [ -n "${LOG_FILE:-}" ] && [ -r "$LOG_FILE" ]; then out=$(tail -n 80 "$LOG_FILE")
	else out="No systemd unit for the server. Set LOG_FILE in $DIR/agent.conf to show a log file."
	fi
	printf '{"ok":true,"text":%s}\n' "$(js "$out")"
}

# One SSH connection, one line of JSON a second, until the panel closes it (or 1 hour passes).
live() {
	local disks="" b g rc6f="" frq="" temps="" fan="" f
	for b in "$SYS"/block/*; do b=${b##*/}; case "$b" in loop*|ram*|zram*|dm-*|sr*) continue ;; esac; disks="$disks $b"; done
	for g in $(gpu_cards); do
		[ -r "$g/power/rc6_residency_ms" ] && rc6f="$g/power/rc6_residency_ms"
		[ -z "$rc6f" ] && [ -r "$g/gt/gt0/rc6_residency_ms" ] && rc6f="$g/gt/gt0/rc6_residency_ms"
		[ -r "$g/device/gpu_busy_percent" ] && rc6f="busy:$g/device/gpu_busy_percent"
		for f in "$g/gt_act_freq_mhz" "$g/gt_cur_freq_mhz"; do [ -r "$f" ] && { frq="$f"; break; }; done
		break
	done
	for b in "$SYS"/class/hwmon/hwmon*; do
		case "$(cat "$b/name" 2>/dev/null)" in coretemp|k10temp|zenpower|cpu_thermal) for f in "$b"/temp*_input; do [ -r "$f" ] && temps="$temps $f"; done ;; esac
		for f in "$b"/fan*_input; do [ -r "$f" ] && [ -z "$fan" ] && fan="$f"; done
	done
	awk -v disks="$disks" -v rc6f="$rc6f" -v frq="$frq" -v temps="$temps" -v fan="$fan" -v max=3600 '
	function rd(f,   v) { v = ""; if (f != "" && (getline v < f) > 0) {} close(f); return v }
	function now(   c, t) { c = "date +%s%3N"; c | getline t; close(c); return t + 0 }
	BEGIN {
		nd = split(disks, D, " "); nt = split(temps, T, " ")
		busyFile = (rc6f ~ /^busy:/) ? substr(rc6f, 6) : ""
		for (it = 0; it <= max; it++) {
			ms = now()
			nc = 0
			while ((getline l < "/proc/stat") > 0) {
				split(l, a, " ")
				if (a[1] ~ /^cpu[0-9]*$/) { tot = 0; for (i = 2; i <= 11 && (i in a); i++) tot += a[i]; ct[a[1]] = tot; ci[a[1]] = a[5] + a[6]; if (a[1] != "cpu") cn[++nc] = a[1] }
			}
			close("/proc/stat")
			while ((getline l < "/proc/meminfo") > 0) { split(l, a, " "); if (a[1] == "MemTotal:") mt = a[2] * 1024; if (a[1] == "MemAvailable:") ma = a[2] * 1024 }
			close("/proc/meminfo")
			rx = 0; tx = 0
			while ((getline l < "/proc/net/dev") > 0) { gsub(/:/, " ", l); split(l, a, " "); if (a[1] != "lo" && a[1] !~ /^(wg|veth|docker|br-|virbr)/ && a[2] ~ /^[0-9]+$/) { rx += a[2]; tx += a[10] } }
			close("/proc/net/dev")
			dr = 0; dw = 0
			while ((getline l < "/proc/diskstats") > 0) { split(l, a, " "); for (i = 1; i <= nd; i++) if (a[3] == D[i]) { dr += a[6]; dw += a[10] } }
			close("/proc/diskstats")
			rc = (rc6f != "" && busyFile == "") ? rd(rc6f) + 0 : -1
			tmax = ""; for (i = 1; i <= nt; i++) { v = rd(T[i]); if (v != "" && (tmax == "" || v + 0 > tmax)) tmax = v + 0 }
			if (it > 0) {
				dt = (ms - pms) / 1000; if (dt <= 0) dt = 1
				line = sprintf("{\"t\":%d,\"cpu\":%.1f,\"cores\":[", ms, pct("cpu"))
				for (i = 1; i <= nc; i++) line = line (i > 1 ? "," : "") sprintf("%.0f", pct(cn[i]))
				line = line sprintf("],\"mem\":{\"total\":%d,\"available\":%d}", mt, ma)
				line = line sprintf(",\"rx\":%d,\"tx\":%d,\"read\":%d,\"write\":%d", (rx - prx) / dt, (tx - ptx) / dt, (dr - pdr) * 512 / dt, (dw - pdw) * 512 / dt)
				g = "null"
				if (busyFile != "") g = rd(busyFile) + 0
				else if (rc >= 0) { g = 100 - (rc - prc) * 100 / (ms - pms); if (g < 0) g = 0; if (g > 100) g = 100; g = sprintf("%.0f", g) }
				line = line ",\"gpu\":" g ",\"gpuMhz\":" (frq != "" ? rd(frq) + 0 : "null")
				line = line ",\"temp\":" (tmax != "" ? sprintf("%.1f", tmax / 1000) : "null") ",\"fan\":" (fan != "" ? rd(fan) + 0 : "null") "}"
				print line
				fflush()
			}
			for (k in ct) { pt[k] = ct[k]; pi[k] = ci[k] }
			prx = rx; ptx = tx; pdr = dr; pdw = dw; prc = rc; pms = ms
			system("sleep 1")
		}
	}
	function pct(k,   a, b) { a = ct[k] - pt[k]; b = ci[k] - pi[k]; return a > 0 ? (a - b) * 100 / a : 0 }
	'
}

# Follow a log live until the panel disconnects (sshd, our parent, goes away) or 1 hour passes.
follow() {
	"$@" &
	local f=$!
	local n=0
	while kill -0 "$PPID" 2>/dev/null && kill -0 "$f" 2>/dev/null && [ $n -lt 1800 ]; do sleep 2; n=$((n + 1)); done
	kill "$f" 2>/dev/null
}
follow_logs() {
	find_service
	SCOPE=$(unit_scope)
	if [ "$SCOPE" = user ]; then follow journalctl --user -u "$SERVICE" -f -n 60 --no-pager -o short-iso
	elif [ "$SCOPE" = system ]; then follow journalctl -u "$SERVICE" -f -n 60 --no-pager -o short-iso
	elif [ -n "${LOG_FILE:-}" ]; then follow tail -n 60 -F "$LOG_FILE"
	else echo "No systemd unit for the server. Set LOG_FILE in $DIR/agent.conf to follow a log file."
	fi
}

# ---- root helper (installed by `npm run host-setup -- --root`; sudo allows only this file) ----
ROOT_HELPER=/usr/local/libexec/lisek-panel-root
has_root() { [ -x "$ROOT_HELPER" ] && sudo -n "$ROOT_HELPER" version >/dev/null 2>&1; }
root() {
	if [ -x "$ROOT_HELPER" ]; then sudo -n "$ROOT_HELPER" "$@" 2>&1 || true
	else reply false "no-root-helper"; fi
}
arg_ok() { [[ "${1-}" =~ ^[A-Za-z0-9@._:/+-]{1,160}$ ]] && [[ "$1" != *..* ]] || [[ "${1-}" =~ ^p[A-Za-z0-9_-]{1,1400}$ ]]; } # p+base64url: a file path

# Failed systemd units with the reason from their log (read-only).
units() {
	local u first=1 desc since result code ufs log
	printf '{"ok":true,"root":%s,"failed":[' "$(has_root && echo true || echo false)"
	while read -r u _; do
		[ -n "$u" ] || continue
		desc=$(systemctl show -p Description --value -- "$u" 2>/dev/null)
		since=$(systemctl show -p StateChangeTimestamp --value -- "$u" 2>/dev/null)
		result=$(systemctl show -p Result --value -- "$u" 2>/dev/null)
		code=$(systemctl show -p ExecMainStatus --value -- "$u" 2>/dev/null)
		ufs=$(systemctl show -p UnitFileState --value -- "$u" 2>/dev/null)
		log=$(journalctl -u "$u" -n 25 --no-pager -o short-iso 2>/dev/null)
		if [ -z "$log" ] && has_root; then log=$(sudo -n "$ROOT_HELPER" journal "$u" 25 2>/dev/null | sed -n 's/^{"ok":true,"text":"\(.*\)"}$/\1/p' | sed 's/\\n/\n/g; s/\\"/"/g; s/\\\\/\\/g'); fi
		[ $first = 1 ] || printf ','
		first=0
		printf '{"unit":%s,"description":%s,"since":%s,"result":%s,"exitCode":%s,"enabled":%s,"log":%s}' "$(js "$u")" "$(js "$desc")" "$(js "$since")" "$(js "$result")" "$(num "$code")" "$(js "$ufs")" "$(js "$log")"
	done < <(systemctl list-units --failed --no-legend --plain 2>/dev/null | awk '{print $1}')
	printf ']}\n'
}

# ---- network (no root needed): addresses, route, DNS, VPN; internet and speed test ----
net_info() {
	local dns
	dns=$(resolvectl dns 2>/dev/null | sed -n 's/^[^:]*: *//p' | tr ' ' '\n' | grep . | sort -u | tr '\n' ' ')
	[ -n "$dns" ] || dns=$(awk '/^nameserver/{print $2}' /etc/resolv.conf 2>/dev/null | tr '\n' ' ')
	printf '{"ok":true,"hostname":%s,"dns":%s,"addr":%s,"route":%s,"wireguard":%s}\n' "$(js "$(hostname)")" "$(js "$dns")" \
		"$(ip -j addr show 2>/dev/null || echo '[]')" "$(ip -j route show default 2>/dev/null || echo '[]')" "$(vpn_links)"
}
# VPN interfaces by kind (WireGuard sets DEVTYPE=wireguard; Tailscale uses tailscale0): JSON array of names.
vpn_links() {
	local d n out=""
	for d in /sys/class/net/*; do
		n=${d##*/}
		if grep -qx 'DEVTYPE=wireguard' "$d/uevent" 2>/dev/null; then out+="$(js "wireguard:$n"),"
		elif [ "$n" = tailscale0 ]; then out+="$(js "tailscale:$n"),"; fi
	done
	printf '[%s]' "${out%,}"
}
net_test() {
	local dns_ok=false http="" speed=""
	getent hosts github.com >/dev/null 2>&1 && dns_ok=true
	http=$(curl -s -o /dev/null -m 8 -w '%{http_code} %{time_total}' https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null)
	# 25 MB download, at most 20 s: bytes per second
	speed=$(curl -s -o /dev/null -m 20 -w '%{speed_download}' 'https://speed.cloudflare.com/__down?bytes=25000000' 2>/dev/null)
	local code=${http%% *}
	code=$((10#${code:-0}))
	[ "$code" -gt 0 ] || http="0 "
	printf '{"ok":true,"dns":%s,"http":%s,"latency":%s,"download":%s}\n' "$dns_ok" "$code" "$( [ "$code" -gt 0 ] && num "${http##* }" || printf null)" "$(num "${speed%.*}")"
}

# ---- jobs: long root-helper operations, detached from the SSH session like the update ----
# "Check everything": quick local checks, no root needed. Each value is plain data; the panel words it.
diag() {
	local code t dbs="null" dri ff="" hw="" ntp="" dns=false net=0
	read -r code t < <(curl -s -o /dev/null -m 6 -w '%{http_code} %{time_total}' "http://127.0.0.1:$SERVER_PORT/api/health" 2>/dev/null || echo "0 0")
	code=$((10#${code:-0}))
	if command -v pg_isready >/dev/null 2>&1; then pg_isready -q -t 5 >/dev/null 2>&1; dbs=$?; fi
	dri=$(ls /dev/dri/renderD* 2>/dev/null | tr '\n' ' ')
	ff=$(command -v ffmpeg 2>/dev/null)
	[ -n "$ff" ] && hw=$(timeout 10 "$ff" -hide_banner -hwaccels 2>/dev/null | tail -n +2 | tr -s ' \n' ' ')
	command -v timedatectl >/dev/null && ntp=$(timedatectl show -p NTPSynchronized --value 2>/dev/null)
	getent hosts github.com >/dev/null 2>&1 && dns=true
	net=$(curl -s -o /dev/null -m 6 -w '%{http_code}' https://www.cloudflare.com/cdn-cgi/trace 2>/dev/null); net=$((10#${net:-0}))
	printf '{"ok":true,"http":%s,"httpTime":%s,"db":%s,"dri":%s,"ffmpeg":%s,"hwaccels":%s,"ntp":%s,"dns":%s,"internet":%s}\n' \
		"$code" "$( [ "$code" -gt 0 ] && num "$t" || printf null)" "$dbs" "$(js "$dri")" "$(js "$ff")" "$(js "$hw")" "$(js "$ntp")" "$dns" "$net"
}
job_json() {
	local st="" name="" code="" start="" end="" pid=""
	[ -r "$JOB_STATE" ] && read -r st name code start end pid < "$JOB_STATE"
	if [ "$st" = running ] && [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then st=lost; fi
	printf '{"state":%s,"name":%s,"exit":%s,"started":%s,"finished":%s}' "$(js "${st:-never}")" "$(js "$name")" "$(num "$code")" "$(num "$start")" "$(num "$end")"
}
job() { # job NAME helper-args...
	has_root || { reply false "no-root-helper"; return; }
	local st="" pid="" us="" upid=""
	[ -r "$JOB_STATE" ] && read -r st _ _ _ _ pid < "$JOB_STATE"
	if [ "$st" = running ] && [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then reply false "job-running"; return; fi
	[ -r "$UPDATE_STATE" ] && read -r us _ _ _ upid < "$UPDATE_STATE"
	if [ "$us" = running ] && [ -n "$upid" ] && kill -0 "$upid" 2>/dev/null; then reply false "already-running"; return; fi
	local name=$1; shift
	JOB_LOG="$JOB_LOG" JOB_STATE="$JOB_STATE" JOB_NAME="$name" setsid nohup bash -c '
		start=$(date +%s)
		echo "running $JOB_NAME - $start - $$" > "$JOB_STATE"
		{ echo "== $JOB_NAME started $(date -Is)"; sudo -n "$0" "$@"; } > "$JOB_LOG" 2>&1 < /dev/null
		code=$?
		echo "== finished with exit code $code at $(date -Is)" >> "$JOB_LOG"
		echo "done $JOB_NAME $code $start $(date +%s) -" > "$JOB_STATE"
	' "$ROOT_HELPER" "$@" > /dev/null 2>&1 < /dev/null &
	reply true "started"
}

# Rust build folders under the home folder (each is a Cargo project's "target").
cargo_targets() { find "$HOME" -xdev -maxdepth 4 -type d -name target -prune 2>/dev/null | while read -r d; do [ -f "$(dirname "$d")/Cargo.toml" ] && echo "$d"; done; }
sz() { du -sxB1 "$@" 2>/dev/null | awk '{s+=$1} END{print s+0}'; }

# What can be cleaned, with sizes. User items here; system items through the root helper.
cleanup_scan() {
	local first=1 d rel n
	item() { [ $first = 1 ] || printf ','; first=0; printf '{"id":%s,"bytes":%s,"root":%s}' "$(js "$1")" "$(num "$2")" "$3"; }
	printf '{"ok":true,"root":%s,"items":[' "$(has_root && echo true || echo false)"
	while read -r d; do
		[ -n "$d" ] || continue
		rel=${d#"$HOME"/}
		n=$(sz "$d"); [ "$n" -gt 0 ] && item "cargo:$rel" "$n" false
		n=$(sz "$d"/*/incremental "$d"/debug); [ "$n" -gt 0 ] && [ -d "$d/release" ] && item "cargo-dev:$rel" "$n" false
	done < <(cargo_targets)
	n=$(sz "$HOME/.cargo/registry/cache" "$HOME/.cargo/registry/src"); [ "$n" -gt 0 ] && item cargo-registry "$n" false
	n=$(sz "$HOME/.cache"); [ "$n" -gt 0 ] && item user-cache "$n" false
	n=$(sz "$HOME/.local/share/Trash"); [ "$n" -gt 0 ] && item trash "$n" false
	if has_root; then
		local id b
		for id in journal apt autoremove oldlogs crash snap docker; do
			b=$(sudo -n "$ROOT_HELPER" clean-preview "$id" 2>/dev/null | sed -n 's/.*"bytes":\([0-9]*\).*/\1/p')
			[ "${b:-0}" -gt 0 ] && item "$id" "$b" true
		done
	fi
	printf ']}\n'
}

clean_user() {
	local id=$1 d before after
	case "$id" in
		cargo:*|cargo-dev:*)
			d="$HOME/${id#*:}"
			cargo_targets | grep -qxF -- "$d" || { reply false "not a Cargo build folder"; return; }
			before=$(sz "$d")
			if [ "${id%%:*}" = cargo ]; then rm -rf -- "$d"; else rm -rf -- "$d"/*/incremental "$d"/debug; fi ;;
		cargo-registry) d="$HOME/.cargo/registry"; before=$(sz "$d/cache" "$d/src"); rm -rf -- "$d/cache" "$d/src" ;;
		user-cache) before=$(sz "$HOME/.cache"); find "$HOME/.cache" -mindepth 1 -maxdepth 1 -exec rm -rf -- {} + 2>/dev/null ;;
		trash) before=$(sz "$HOME/.local/share/Trash"); rm -rf -- "$HOME/.local/share/Trash/files" "$HOME/.local/share/Trash/info"; mkdir -p "$HOME/.local/share/Trash/files" "$HOME/.local/share/Trash/info" ;;
		journal|apt|autoremove|oldlogs|crash|snap|docker) root clean "$id"; return ;;
		*) reply false "unknown item"; return ;;
	esac
	reply true "freed $before"
}

# Disk usage: whole system through the root helper, otherwise only what this user can read.
disk_usage_user() {
	local out first=1 size path
	out=$(nice -n 19 du -x -B1 -d 3 "$HOME" 2>/dev/null | sort -rn | head -n 40)
	printf '{"ok":true,"partial":true,"entries":['
	while IFS=$'\t' read -r size path; do
		[ -n "$path" ] || continue
		[ $first = 1 ] || printf ','
		first=0
		printf '{"size":%s,"path":%s}' "$size" "$(js "$path")"
	done <<<"$out"
	printf ']}\n'
}

# Put the server checkout's local edits aside (git stash, can be brought back), so an update can pull.
git_stash() {
	[ -d "$SERVER_DIR/.git" ] || { reply false "no git checkout in $SERVER_DIR"; return; }
	local out
	out=$(git -C "$SERVER_DIR" stash push -u -m "lisek-panel $(date -Is)" 2>&1) && reply true "$out" || reply false "$out"
}

read -r VERB ARG1 ARG2 ARG3 ARG4 ARG5 <<<"${SSH_ORIGINAL_COMMAND:-${*:-status}}"
[ -z "${ARG5:-}" ] || { reply false "too many arguments"; exit 2; }
# the fourth is the checksum of an upload's piece
if [ -n "${ARG4:-}" ]; then [ "$VERB" = fs-put ] || { reply false "too many arguments"; exit 2; }; [[ "$ARG4" =~ ^[0-9a-f]{64}$ ]] || { reply false "bad argument"; exit 2; }; fi
# a third argument only for uploads and files put in their place, a second only for the commands that take one
case "$VERB" in fs-put|fs-put-done|fs-read) [[ "${ARG3:-}" =~ ^[0-9]{1,15}$ ]] || { reply false "bad argument"; exit 2; } ;; fs-place) arg_ok "${ARG3:-}" || { reply false "bad argument"; exit 2; } ;; *) [ -z "${ARG3:-}" ] || { reply false "too many arguments"; exit 2; } ;; esac
case "$VERB" in env-set|power|power-set|sched-set|watchdog|fs-rename|fs-move|fs-trash|fs-untrash|fs-purge|fs-perm|fs-put|fs-put-done|fs-put-abort|fs-read|fs-play|fs-seek|fs-same|fs-place) ;; *) [ -z "${ARG2:-}" ] || { reply false "too many arguments"; exit 2; } ;; esac
if [ -n "${ARG1:-}" ] && ! arg_ok "$ARG1"; then reply false "bad argument"; exit 2; fi
if [ -n "${ARG2:-}" ] && ! arg_ok "$ARG2"; then reply false "bad argument"; exit 2; fi
case "$VERB" in
	status) status | devices status ;;
	restart) restart ;;
	update) update ;;
	logs) logs ;;
	update-log) printf '{"ok":true,"text":%s}\n' "$(js "$(tail -n 80 "$UPDATE_LOG" 2>/dev/null)")" ;;
	live) live | devices live ;;
	follow-logs) follow_logs ;;
	follow-update) touch "$UPDATE_LOG"; follow tail -n 200 -F "$UPDATE_LOG" ;;
	version) printf '{"agent":%s}\n' "$AGENT_VERSION" ;;
	units) units ;;
	unit-logs) root journal "$ARG1" 200 ;;
	unit-follow) has_root && follow sudo -n "$ROOT_HELPER" journal-follow "$ARG1" ;;
	unit-restart|unit-reset|unit-disable|unit-enable) root "$VERB" "$ARG1" ;;
	server-start|server-stop) root server "${VERB#server-}" ;;
	disk-usage) if has_root; then root disk-usage; else disk_usage_user; fi ;;
	cleanup-scan) cleanup_scan ;;
	clean) clean_user "$ARG1" ;;
	git-stash) git_stash ;;
	update-lowmem) if root_update_cmd lowmem >/dev/null; then update lowmem; else UPDATE_CMD="CARGO_BUILD_JOBS=1 $UPDATE_CMD" update; fi ;;
	db-backups|env-get|env-undo|apt-list|power-cancel|power-status|server-check|install-info|sched-list|mb-list|fs-roots|fs-trash-list|lib-scans|lib-types|lib-issues|lib-sizes|lib-plays) root "$VERB" ;;
	lib-media) [[ "${ARG1:-0}" =~ ^[0-9]{1,7}$ ]] || { reply false "bad argument"; exit 2; }; root lib-media "${ARG1:-0}" ;;
	fs-ls|fs-mkdir|lib-scan|lib-has|fs-probe|fs-tree) root "$VERB" "$ARG1" ;;
	fs-same|fs-rename|fs-move|fs-trash|fs-untrash|fs-purge|fs-perm|fs-put-abort) root "$VERB" "$ARG1" "$ARG2" ;;
	fs-put) has_root || { reply false "no-root-helper"; exit 0; }; exec sudo -n "$ROOT_HELPER" fs-put "$ARG1" "$ARG2" "$ARG3" ${ARG4:+"$ARG4"} ;;
	fs-put-done|fs-place) root "$VERB" "$ARG1" "$ARG2" "$ARG3" ;;
	fs-get) has_root || { reply false "no-root-helper"; exit 0; }; exec sudo -n "$ROOT_HELPER" fs-get "$ARG1" 2>/dev/null ;;
	fs-read|fs-play|fs-seek) has_root || { reply false "no-root-helper"; exit 0; }; exec sudo -n "$ROOT_HELPER" "$VERB" "$ARG1" "$ARG2" ${ARG3:+"$ARG3"} 2>/dev/null ;;
	mb-verify) root "$VERB" "$ARG1" ;;
	mb-backup) if [ -n "$ARG1" ]; then job "$VERB" "$VERB" "$ARG1"; else job "$VERB" "$VERB"; fi ;;
	mb-restore) job "$VERB" "$VERB" "$ARG1" ;;
	sched-del) root "$VERB" "$ARG1" ;;
	sched-set|watchdog) root "$VERB" "$ARG1" "$ARG2" ;;
	env-set) root env-set "$ARG1" "${ARG2:-}" ;;
	power) root power "$ARG1" "${ARG2:-}" ;;
	db-backup|apt-refresh) job "$VERB" "$VERB" ;;
	db-restore|db-test|apt-upgrade) job "$VERB" "$VERB" "$ARG1" ;;
	net-info) net_info ;;
	net-test) net_test ;;
	diag) diag ;;
	docker-prune) job "$VERB" "$VERB" ;;
	docker-update) job "$VERB" "$VERB" "$ARG1" ;;
	net-root|security-info|power-settings|docker-list|docker-unused) if has_root; then root "$VERB"; else reply false "no-root-helper"; fi ;;
	ssh-password|docker-logs|docker-restart) root "$VERB" "$ARG1" ;;
	power-set) root power-set "$ARG1" "${ARG2:-}" ;;
	job-log) printf '{"ok":true,"job":%s,"text":%s}\n' "$(job_json)" "$(js "$(tail -n 120 "$JOB_LOG" 2>/dev/null)")" ;;
	follow-job) touch "$JOB_LOG"; follow tail -n 200 -F "$JOB_LOG" ;;
	*) reply false "unknown command"; exit 2 ;;
esac
