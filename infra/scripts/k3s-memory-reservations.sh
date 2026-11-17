#!/bin/bash
# k3s memory reservations and eviction levels for the 32 GB / 8-core VPS (17 Nov 2026).
#
# Rewrites k3s's service file with two reservations (Linux and the mail server 1.5 GB,
# Kubernetes 2 GB, half a core each) and earlier eviction (at once below 750 MB free,
# gently below 1.5 GB for a minute; it was 500 MB and 1 GB for two minutes), then runs
# `systemctl daemon-reload`. k3s is NOT restarted: the upgrade's reboot applies them.
#
# RUN IT RIGHT BEFORE THE HOSTINGER UPGRADE. k3s restarts by itself if it ever stops
# (Restart=always), and on today's 16 GB / 4 cores the apps would not fit beside the
# reservations (they request 12.1 GB against ~11.7 GB left), so some would not start.
#
#   apply:  sudo bash k3s-memory-reservations.sh
#   undo:   sudo bash k3s-memory-reservations.sh --undo
#
# From a laptop, one line (PowerShell or Git Bash; Windows line endings are stripped first):
#   scp -i C:/Users/chand/.ssh/hireadda_deploy D:/Projects/hire_adda/infra/scripts/k3s-memory-reservations.sh deploy@145.223.19.154:/tmp/k3s-mr.sh; ssh -i C:/Users/chand/.ssh/hireadda_deploy deploy@145.223.19.154 "tr -d '\r' < /tmp/k3s-mr.sh > /tmp/k3s-mr-lf.sh && sudo bash /tmp/k3s-mr-lf.sh"
set -euo pipefail

UNIT=/etc/systemd/system/k3s.service
BACKUP=/root/k3s.service.bak-20261117
# The file as read on 17 Nov 2026 (installed 29 Apr 2026, never changed)
ORIGINAL_MD5=d6ace0270542d7c5fb9e8398b1c23d44

if [ "$(id -u)" -ne 0 ]; then
  echo "Run it with sudo."
  exit 1
fi

if [ "${1:-}" = "--undo" ]; then
  if [ ! -f "$BACKUP" ]; then
    echo "No backup at $BACKUP: nothing to undo."
    exit 1
  fi
  cp -a "$BACKUP" "$UNIT"
  systemctl daemon-reload
  echo "Restored the original k3s service file and reloaded systemd. k3s was not restarted."
  grep -n "kubelet-arg" "$UNIT"
  exit 0
fi

if grep -q "kube-reserved=cpu=500m,memory=2Gi" "$UNIT"; then
  echo "Already applied, nothing to do:"
  grep -n "kubelet-arg" "$UNIT"
  exit 0
fi

current=$(md5sum "$UNIT" | cut -d' ' -f1)
if [ "$current" != "$ORIGINAL_MD5" ]; then
  echo "Stopped: $UNIT has changed since it was read on 17 Nov (md5 $current). Nothing was touched."
  exit 1
fi

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
cat > "$tmp" <<'EOF'
[Unit]
Description=Lightweight Kubernetes
Documentation=https://k3s.io
Wants=network-online.target
After=network-online.target

[Install]
WantedBy=multi-user.target

[Service]
Type=notify
EnvironmentFile=-/etc/default/%N
EnvironmentFile=-/etc/sysconfig/%N
EnvironmentFile=-/etc/systemd/system/k3s.service.env
KillMode=process
Delegate=yes
User=root
# Having non-zero Limit*s causes performance problems due to accounting overhead
# in the kernel. We recommend using cgroups to do container-local accounting.
LimitNOFILE=1048576
LimitNPROC=infinity
LimitCORE=infinity
TasksMax=infinity
TimeoutStartSec=0
Restart=always
RestartSec=5s
ExecStartPre=-/sbin/modprobe br_netfilter
ExecStartPre=-/sbin/modprobe overlay
ExecStart=/usr/local/bin/k3s \
    server \
    '--disable=traefik' \
    '--disable=servicelb' \
    '--write-kubeconfig-mode=0644' \
    '--kubelet-arg=max-pods=110' \
    '--kubelet-arg=system-reserved=cpu=500m,memory=1536Mi' \
    '--kubelet-arg=kube-reserved=cpu=500m,memory=2Gi' \
    '--kubelet-arg=eviction-hard=memory.available<750Mi,nodefs.available<10%' \
    '--kubelet-arg=eviction-soft=memory.available<1536Mi,nodefs.available<15%' \
    '--kubelet-arg=eviction-soft-grace-period=memory.available=1m,nodefs.available=2m' \

EOF

# The new file may differ from the old one only in its kubelet lines (and indentation)
strip() { grep -v "kubelet-arg" "$1" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//'; }
if ! diff <(strip "$UNIT") <(strip "$tmp") > /dev/null; then
  echo "Stopped: the new file differs from the current one outside the kubelet lines. Nothing was changed:"
  diff <(strip "$UNIT") <(strip "$tmp") || true
  exit 1
fi
if [ "$(grep -c "kubelet-arg" "$tmp")" -ne 6 ]; then
  echo "Stopped: expected 6 kubelet-arg lines in the new file. Nothing was changed."
  exit 1
fi

cp -a "$UNIT" "$BACKUP"
echo "Backed up the current file to $BACKUP"
install -m 0644 -o root -g root "$tmp" "$UNIT"
systemctl daemon-reload

echo
echo "Done. systemd has the new settings; k3s was NOT restarted. The upgrade's reboot applies:"
grep -n "kubelet-arg" "$UNIT"
echo
echo "Now do the Hostinger upgrade. If it is postponed, undo this first:"
echo "  sudo cp -a $BACKUP $UNIT && sudo systemctl daemon-reload"
