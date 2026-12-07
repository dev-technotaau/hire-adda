#!/usr/bin/env bash
# ============================================================
# edge-cutover.sh — the server side of moving to the new front door
# ============================================================
# docs/ingress-replacement/RUNBOOK.md. The front door (Envoy Gateway) runs on
# the server's own network on 10443 (HTTPS) and 10080 (HTTP). This tool opens
# those ports in the firewall and, at the port swap, redirected 443 -> 10443 and
# 80 -> 10080 for every address the server owns (IPv4 and IPv6). Since 7 Dec 2026
# the redirect is the only way in: ingress-nginx, which listened on 443/80 and
# made removing the redirect a rollback, is gone. unswap and close refuse while
# nothing else listens there.
#
# Run on the server as root (sudo). Commands that change anything ask for
# --yes. Keep infra/ansible/group_vars/all.yml (edge_stage) in step:
#
#   status            what is open, redirected and listening (read-only)
#   open-cloudflare   allow 10443/10080 from Cloudflare's ranges only
#                     (edge_stage: cloudflare)
#   swap              check Envoy answers, then redirect 443/80 to it, open
#                     10443/10080 to everyone, and keep the redirect across
#                     reboots (edge_stage: swapped)
#   unswap            remove the redirect and the open-to-all rules (back to
#                     edge_stage: cloudflare); only while something else
#                     listens on 443/80
#   close             remove every rule this tool added (edge_stage: off);
#                     the same condition
#   persist           the redirect and its boot-time unit, without the checks
#                     (Ansible on a rebuilt server, before Envoy is running)
#   redirect-on|off   the redirect alone (used by the boot-time unit)
#
# Only connections to the server's own addresses are redirected (-m addrtype
# --dst-type LOCAL): traffic the server or its pods send to other hosts on
# 443/80 is never touched.
# ============================================================
set -euo pipefail

HTTPS_PORT=10443
HTTP_PORT=10080
CHAIN=HIREADDA-EDGE
UNIT=hireadda-edge-redirect.service
UNIT_PATH=/etc/systemd/system/$UNIT
SELF=/usr/local/sbin/hireadda-edge-cutover
CF_V4="173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22"
CF_V6="2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32"

cmd=${1:-status}
confirm=${2:-}

die() { echo "error: $*" >&2; exit 1; }
need_root() { [ "$(id -u)" -eq 0 ] || die "run as root (sudo)"; }
need_yes() { [ "$confirm" = "--yes" ] || die "'$cmd' changes the server: run again with --yes"; }

redirect_on() {
  local ipt
  for ipt in iptables ip6tables; do
    "$ipt" -t nat -N "$CHAIN" 2>/dev/null || true
    "$ipt" -t nat -F "$CHAIN"
    "$ipt" -t nat -A "$CHAIN" -p tcp --dport 443 -j REDIRECT --to-ports "$HTTPS_PORT"
    "$ipt" -t nat -A "$CHAIN" -p tcp --dport 80 -j REDIRECT --to-ports "$HTTP_PORT"
    # From outside and from pods (PREROUTING), and from the server itself (OUTPUT).
    "$ipt" -t nat -C PREROUTING -m addrtype --dst-type LOCAL -j "$CHAIN" 2>/dev/null ||
      "$ipt" -t nat -I PREROUTING 1 -m addrtype --dst-type LOCAL -j "$CHAIN"
    "$ipt" -t nat -C OUTPUT -m addrtype --dst-type LOCAL -j "$CHAIN" 2>/dev/null ||
      "$ipt" -t nat -A OUTPUT -m addrtype --dst-type LOCAL -j "$CHAIN"
  done
  echo "redirect on: 443 -> $HTTPS_PORT, 80 -> $HTTP_PORT (IPv4 and IPv6)"
}

redirect_off() {
  local ipt
  for ipt in iptables ip6tables; do
    while "$ipt" -t nat -C PREROUTING -m addrtype --dst-type LOCAL -j "$CHAIN" 2>/dev/null; do
      "$ipt" -t nat -D PREROUTING -m addrtype --dst-type LOCAL -j "$CHAIN"
    done
    while "$ipt" -t nat -C OUTPUT -m addrtype --dst-type LOCAL -j "$CHAIN" 2>/dev/null; do
      "$ipt" -t nat -D OUTPUT -m addrtype --dst-type LOCAL -j "$CHAIN"
    done
    "$ipt" -t nat -F "$CHAIN" 2>/dev/null || true
    "$ipt" -t nat -X "$CHAIN" 2>/dev/null || true
  done
  echo "redirect off: 443/80 reach whatever listens on them"
}

# Envoy must be listening and answering before anything is sent to it.
preflight() {
  local port code host
  for port in "$HTTPS_PORT" "$HTTP_PORT"; do
    ss -Hltn "sport = :$port" | grep -q . || die "nothing listens on $port: is the Envoy DaemonSet running?"
  done
  for host in hireadda.in api.hireadda.in mail.hireadda.in; do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 \
      --resolve "$host:$HTTPS_PORT:127.0.0.1" "https://$host:$HTTPS_PORT/" || true)
    case "$code" in
      2??|3??|401|404) echo "  $host via Envoy: $code" ;;
      *) die "$host via Envoy answered '$code' (wanted 2xx/3xx/401/404); not swapping" ;;
    esac
  done
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -H 'Host: mail.hireadda.in' "http://127.0.0.1:$HTTP_PORT/" || true)
  [ "$code" = "308" ] || die "HTTP on $HTTP_PORT answered '$code' (wanted 308); not swapping"
  echo "  HTTP via Envoy: 308"
}

install_unit() {
  install -m 0755 "$0" "$SELF" 2>/dev/null || true
  cat >"$UNIT_PATH" <<EOF
[Unit]
Description=Hire Adda: redirect 443/80 to the Envoy front door (docs/ingress-replacement)
Wants=network-online.target
After=network-online.target ufw.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=$SELF redirect-on
ExecStop=$SELF redirect-off

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable "$UNIT" >/dev/null
  echo "boot-time unit $UNIT enabled"
}

remove_unit() {
  if [ -f "$UNIT_PATH" ]; then
    systemctl disable "$UNIT" >/dev/null 2>&1 || true
    rm -f "$UNIT_PATH"
    systemctl daemon-reload
    echo "boot-time unit $UNIT removed"
  fi
}

ufw_cloudflare() {
  local op=$1 cidr port
  for cidr in $CF_V4 $CF_V6; do
    for port in "$HTTPS_PORT" "$HTTP_PORT"; do
      if [ "$op" = allow ]; then
        ufw allow proto tcp from "$cidr" to any port "$port" comment 'Edge (Envoy) from Cloudflare' >/dev/null
      else
        ufw --force delete allow proto tcp from "$cidr" to any port "$port" >/dev/null 2>&1 || true
      fi
    done
  done
}

ufw_everyone() {
  local op=$1 port
  for port in "$HTTPS_PORT" "$HTTP_PORT"; do
    if [ "$op" = allow ]; then
      ufw allow "$port/tcp" comment 'Edge (Envoy)' >/dev/null
    else
      ufw --force delete allow "$port/tcp" >/dev/null 2>&1 || true
    fi
  done
}

# Without the redirect, 443/80 reach only what listens on them. Since ingress-nginx
# went (7 Dec 2026) nothing does, so removing it would take every site down.
need_other_listener() {
  local port
  for port in 443 80; do
    ss -Hltn "sport = :$port" | grep -q . ||
      die "nothing but the redirect serves $port (ingress-nginx is gone): removing it would take every site down"
  done
}

status() {
  echo "== Listening ($HTTP_PORT, $HTTPS_PORT: Envoy; 80, 443: nothing since ingress-nginx went)"
  ss -Hltn '( sport = :80 or sport = :443 or sport = :'"$HTTP_PORT"' or sport = :'"$HTTPS_PORT"' )' | awk '{print "  " $4}' | sort -u
  echo "== Redirect"
  local ipt
  for ipt in iptables ip6tables; do
    if "$ipt" -t nat -S "$CHAIN" >/dev/null 2>&1; then
      echo "  $ipt: on"
    else
      echo "  $ipt: off"
    fi
  done
  local unit_state
  unit_state=$(systemctl is-enabled "$UNIT" 2>/dev/null) || true
  echo "== Boot-time unit: ${unit_state:-absent}"
  echo "== Firewall rules for $HTTPS_PORT/$HTTP_PORT"
  ufw status | grep -E "($HTTPS_PORT|$HTTP_PORT)/tcp" | sed 's/^/  /' || echo "  none"
}

case "$cmd" in
  status)
    need_root
    status
    ;;
  open-cloudflare)
    need_root; need_yes
    ufw_cloudflare allow
    echo "10443/10080 open to Cloudflare's ranges"
    ;;
  swap)
    need_root; need_yes
    echo "preflight:"
    preflight
    ufw_everyone allow
    redirect_on
    install_unit
    status
    ;;
  unswap)
    need_root; need_yes
    need_other_listener
    redirect_off
    remove_unit
    ufw_everyone delete
    status
    ;;
  close)
    need_root; need_yes
    need_other_listener
    redirect_off
    remove_unit
    ufw_everyone delete
    ufw_cloudflare delete
    status
    ;;
  persist)
    need_root; need_yes
    redirect_on
    install_unit
    ;;
  redirect-on)
    need_root
    redirect_on
    ;;
  redirect-off)
    need_root
    redirect_off
    ;;
  *)
    sed -n '2,30p' "$0"
    exit 2
    ;;
esac
