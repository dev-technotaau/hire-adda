#!/bin/bash
# ingress-nginx controller memory for the 32 GB / 8-core VPS (17 Nov 2026): request 128Mi -> 512Mi,
# limit 512Mi -> 2Gi. It uses ~190-270Mi (its 8 nginx workers share one copy of the WAF rules); the
# room is for bursts like the one that filled it at 256Mi on 16 Nov and took every site down.
# The same values are in infra/ansible/playbooks/03-post-install.yml ("Install ingress-nginx").
#
# A Helm upgrade (--reuse-values, the chart already on the server) replaces the single DaemonSet pod.
# nginx stops listening as soon as its graceful drain starts and that drain may last 240 s (open
# WebSockets), so the old pod's grace period is cut to 3 s: every site is down for ~15 s (16 Nov:
# 14 s of no answer, then 2 s of 503). A loopback probe shows what happened, no traffic leaves the server.
#
#   apply:  sudo bash ingress-memory-limits.sh
#   undo:   the rollback command it prints at the end (another ~15 s blip)
#
# From a laptop, one line (PowerShell or Git Bash; Windows line endings are stripped first):
#   scp -i C:/Users/chand/.ssh/hireadda_deploy D:/Projects/hire_adda/infra/scripts/ingress-memory-limits.sh deploy@145.223.19.154:/tmp/ing-mem.sh; ssh -i C:/Users/chand/.ssh/hireadda_deploy deploy@145.223.19.154 "tr -d '\r' < /tmp/ing-mem.sh > /tmp/ing-mem-lf.sh && sudo bash /tmp/ing-mem-lf.sh"
set -uo pipefail

NS=ingress-nginx
RELEASE=ingress-nginx
CHART=/root/charts/ingress-nginx-4.15.1.tgz
STAMP=20261117
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
ts() { date -u +%H:%M:%S; }

if [ "$(id -u)" -ne 0 ]; then
  echo "Run it with sudo."
  exit 1
fi

memory_values() {
  helm get values "$RELEASE" -n "$NS" -o json | python3 -c '
import json, sys
r = ((json.load(sys.stdin) or {}).get("controller") or {}).get("resources") or {}
print((r.get("requests") or {}).get("memory", "-"), (r.get("limits") or {}).get("memory", "-"))'
}

NOW=$(memory_values) || { echo "Stopped: could not read the release's values. Nothing was changed."; exit 1; }
if [ "$NOW" = "512Mi 2Gi" ]; then
  echo "Already applied (request/limit $NOW), nothing to do."
  exit 0
fi
if [ "$NOW" != "128Mi 512Mi" ]; then
  echo "Stopped: expected request/limit 128Mi 512Mi, found $NOW. Nothing was changed."
  exit 1
fi
if [ ! -f "$CHART" ]; then
  echo "Stopped: $CHART is missing. Nothing was changed."
  exit 1
fi
PREV=$(helm history "$RELEASE" -n "$NS" --max 1 -o json | python3 -c 'import json, sys; print(json.load(sys.stdin)[-1]["revision"])')
OLD=$(kubectl -n "$NS" get pod -l app.kubernetes.io/component=controller -o jsonpath='{.items[0].metadata.name}')
echo "$(ts) release revision $PREV, request/limit $NOW, pod $OLD"

echo "== 1. backups"
helm get values "$RELEASE" -n "$NS" -o yaml > "/root/ingress-nginx-values-backup-$STAMP.yaml"
kubectl -n "$NS" get ds ingress-nginx-controller -o yaml > "/root/ingress-nginx-ds-backup-$STAMP.yaml"
ls -la "/root/ingress-nginx-values-backup-$STAMP.yaml" "/root/ingress-nginx-ds-backup-$STAMP.yaml" | awk '{print $5, $9}'

echo "== 2. loopback probe"
PROBE_LOG=$(mktemp)
PROBE_STOP=$(mktemp -u)
( while [ ! -f "$PROBE_STOP" ]; do
    c=$(curl -sk -o /dev/null -w '%{http_code}' --max-time 2 --resolve hireadda.in:443:127.0.0.1 https://hireadda.in/robots.txt)
    echo "$(ts) $c"
    sleep 1
  done ) > "$PROBE_LOG" 2>&1 &
sleep 3
echo "baseline: $(tail -1 "$PROBE_LOG")"

echo "== 3. helm upgrade"
HELM_LOG=$(mktemp)
echo "$(ts) starting"
helm upgrade "$RELEASE" "$CHART" -n "$NS" --reuse-values \
  --set controller.resources.requests.memory=512Mi \
  --set controller.resources.limits.memory=2Gi \
  --wait --timeout 6m > "$HELM_LOG" 2>&1 &
HELM=$!
for _ in $(seq 1 720); do
  DT=$(kubectl -n "$NS" get pod "$OLD" -o jsonpath='{.metadata.deletionTimestamp}' 2>/dev/null)
  if [ -n "$DT" ]; then
    echo "$(ts) old pod terminating (since $DT): cutting its drain to 3 s"
    kubectl -n "$NS" delete pod "$OLD" --grace-period=3 --wait=false 2>&1
    break
  fi
  if [ ! -d "/proc/$HELM" ]; then
    echo "$(ts) helm finished before the pod was replaced"
    break
  fi
  sleep 0.5
done
wait "$HELM"
RC=$?
echo "$(ts) helm exit $RC"
grep -vE '^\s*$' "$HELM_LOG" | head -12

sleep 15
touch "$PROBE_STOP"
sleep 2
echo "== 4. probe (time UTC, HTTP code; 000 = nothing answering)"
awk '$2 != prev {print; prev = $2} END {print "last:", $0}' "$PROBE_LOG"
echo "probes: $(wc -l < "$PROBE_LOG"), not 200: $(grep -vc ' 200$' "$PROBE_LOG")"

echo "== 5. after"
NEW=$(kubectl -n "$NS" get pod -l app.kubernetes.io/component=controller -o jsonpath='{.items[0].metadata.name}')
kubectl -n "$NS" get pod -l app.kubernetes.io/component=controller -o custom-columns='NAME:.metadata.name,READY:.status.containerStatuses[0].ready,RESTARTS:.status.containerStatuses[0].restartCount,STARTED:.status.startTime'
echo "pod resources: $(kubectl -n "$NS" get pod "$NEW" -o jsonpath='{.spec.containers[0].resources}')"
echo "release values now: $(memory_values)"
helm list -n "$NS" | awk '{print $1, $3, $8, $9}'
echo "config reloads ok: $(kubectl -n "$NS" logs "$NEW" 2>/dev/null | grep -c 'Backend successfully reloaded')"
echo "emerg/crit lines: $(kubectl -n "$NS" logs "$NEW" 2>/dev/null | grep -ciE '\[(emerg|crit)\]')"
for h in hireadda.in api.hireadda.in; do
  p=/
  [ "$h" = api.hireadda.in ] && p=/health
  echo "loopback https://$h$p -> $(curl -sk -o /dev/null -w '%{http_code} %{time_total}s' --max-time 10 --resolve "$h:443:127.0.0.1" "https://$h$p")"
done
rm -f "$PROBE_LOG" "$PROBE_STOP" "$HELM_LOG"
echo
echo "To undo: sudo helm rollback $RELEASE $PREV -n $NS --kubeconfig $KUBECONFIG"
exit "$RC"
