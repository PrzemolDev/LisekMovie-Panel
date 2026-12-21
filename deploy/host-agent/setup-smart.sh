#!/bin/bash
set -eu
group=$(id -gn)
[[ "$group" =~ ^[a-zA-Z0-9._-]+$ ]]
echo "SMART: potwierdz sudo haslem konta na serwerze"
sudo -v
sudo -n bash -s -- "$group" <<'ROOT'
set -eu
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
for path in /usr/local/libexec/lisek-smart.py /etc/systemd/system/lisek-smart.{timer,service}; do
 if [ -e "$path" ] && ! grep -q 'LisekMovie' "$path"; then echo "Konflikt $path"; exit 1; fi
done
if ! test -x /usr/sbin/smartctl; then
 export DEBIAN_FRONTEND=noninteractive
 apt-get -y --no-install-recommends --no-remove install smartmontools || { apt-get update && apt-get -y --no-install-recommends --no-remove install smartmontools; }
fi
install -d -m 755 /usr/local/libexec
cat > /usr/local/libexec/lisek-smart.py <<'PY'
#!/usr/bin/python3 -I
"""LisekMovie: read only health fields. Leave sleeping disks in standby."""
from pathlib import Path
import hashlib, json, os, re, subprocess, time

def text(path):
    try:
        return path.read_text().strip()
    except OSError:
        return ""

rows={}
for disk in Path('/sys/block').iterdir():
    if not re.fullmatch(r'(sd[a-z]+|hd[a-z]+|nvme\d+n\d+|vd[a-z]+)',disk.name):
        continue
    try:
        p=subprocess.run(['/usr/sbin/smartctl','-n','standby','-j','-H','-A','/dev/'+disk.name],
                         stdin=subprocess.DEVNULL, capture_output=True, timeout=8)
        doc=json.loads(p.stdout)
    except (OSError,ValueError,subprocess.TimeoutExpired):
        continue
    dev=(disk/'device').resolve()
    uid=text(disk/'wwid') or text(dev/'wwid') or text(dev/'serial')
    fields=dict(smart=doc.get('smart_status',{}).get('passed'),
                temp=doc.get('temperature',{}).get('current'),
                hours=doc.get('power_on_time',{}).get('hours'),
                wear=doc.get('nvme_smart_health_information_log',{}).get('percentage_used'))
    fields={k:v for k,v in fields.items() if isinstance(v,(int,float))}
    if fields:
        if uid:
            fields['id']=hashlib.sha256(uid.encode()).hexdigest()[:20]
        rows[disk.name]=fields
out=Path('/run/lisek-smart/health.tmp')
out.write_text(json.dumps(dict(time=time.time(),drives=rows)))
os.chmod(out,0o640)
out.replace(out.with_suffix('.json'))

PY
sed "s/GROUPNAME/$1/" > /etc/systemd/system/lisek-smart.service <<'SERVICE'
[Unit]
Description=Read drive health for LisekMovie

[Service]
Type=oneshot
User=root
Group=GROUPNAME
ExecStart=/usr/bin/python3 -I /usr/local/libexec/lisek-smart.py
RuntimeDirectory=lisek-smart
RuntimeDirectoryMode=0750
RuntimeDirectoryPreserve=yes
UMask=0027
ProtectSystem=strict
ProtectHome=true
PrivateNetwork=true
PrivateTmp=true
NoNewPrivileges=true
TimeoutStartSec=120

SERVICE
cat > /etc/systemd/system/lisek-smart.timer <<'TIMER'
[Unit]
Description=Refresh LisekMovie drive health

[Timer]
OnBootSec=1min
OnUnitActiveSec=5min
AccuracySec=15s
Unit=lisek-smart.service

[Install]
WantedBy=timers.target

TIMER
chmod 644 /usr/local/libexec/lisek-smart.py /etc/systemd/system/lisek-smart.{service,timer}
systemctl daemon-reload
systemctl enable --now lisek-smart.timer
systemctl start lisek-smart.service
ROOT
python3 -I -c 'import json; d=json.load(open("/run/lisek-smart/health.json")); print("Odczyt SMART, liczba dyskow:",len(d["drives"]))'
