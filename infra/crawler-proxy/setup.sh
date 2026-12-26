#!/usr/bin/env bash
# ============================================================
# The crawler's proxy server, from a fresh Ubuntu 24.04 to ready
# (docs/external-jobs-porting/PLAN.md section 3.1; README.md here)
#
# Every request HireAddaBot makes leaves from this server. It holds no
# data and no secret of ours but its own TLS key and the hash of one
# password, so it can be thrown away and built again in minutes, here or
# at the standby host. Running it again changes only what differs.
#
#   sudo VPS_ADDRESS=1.2.3.4 PROXY_PASSWORD_HASH='$6$...' ./setup.sh
#
#   VPS_ADDRESS          the Hire Adda VPS: the only address let in
#   PROXY_PASSWORD_HASH  openssl passwd -6 of the proxy's password. The password
#                        itself never comes to this server
#   PROXY_USER           hireadda
#   ADMIN_USER           who signs in here (ubuntu; made if it isn't there)
#   SSH_FROM             "vps" (default): this firewall lets only the VPS sign in.
#                        "any": the provider's own firewall narrows it instead, so
#                        its console keeps working (Lightsail, README.md)
#   PLAIN_HTTP           "yes" (default) or "no": whether sites may be asked over
#                        plain http, port 80. Three boards answer only there
#                        (educomp.com, compuageindia.com, rubybus.co.in; 27 Dec 2026)
#   RENEW_CERT           "yes" makes a new certificate: seal the new one after it
# ============================================================
set -euo pipefail

VPS_ADDRESS="${VPS_ADDRESS:?the address of the Hire Adda VPS}"
PROXY_PASSWORD_HASH="${PROXY_PASSWORD_HASH:?the hash made by: openssl passwd -6}"
PROXY_USER="${PROXY_USER:-hireadda}"
ADMIN_USER="${ADMIN_USER:-ubuntu}"
SSH_FROM="${SSH_FROM:-vps}"
PLAIN_HTTP="${PLAIN_HTTP:-yes}"
RENEW_CERT="${RENEW_CERT:-no}"

NAME=crawler.hireadda.in   # in the certificate; backend/src/utils/egress-proxy.ts checks it
PORT=3129
KEEP_DAYS=180

say() { printf '\n== %s\n' "$*"; }
die() { printf 'STOPPED: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "run it as root (sudo)"
# Read apart: that file sets NAME too, and the first certificate was made out to "Ubuntu"
OS=$(. /etc/os-release && echo "$ID $VERSION_ID")
[ "$OS" = "ubuntu 24.04" ] || die "made for Ubuntu 24.04, this is $OS"
[[ "$VPS_ADDRESS" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "VPS_ADDRESS must be one IPv4 address"
[[ "$PROXY_PASSWORD_HASH" == '$6$'* ]] || die 'PROXY_PASSWORD_HASH must start with $6$ (openssl passwd -6)'

# Every range that isn't the public internet: refused by Squid after the lookup, by the
# resolver in its answers, and by the firewall on the way out. 169.254.0.0/16 is where a
# cloud's metadata service sits.
RESERVED="0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.0.0.0/24 192.0.2.0/24 192.88.99.0/24 192.168.0.0/16 198.18.0.0/15 198.51.100.0/24 203.0.113.0/24 224.0.0.0/3"

say "Packages, and every update so far"
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
# A new server may still be busy with its own first start
if command -v cloud-init > /dev/null; then cloud-init status --wait > /dev/null 2>&1 || true; fi
APT="apt-get -yq -o DPkg::Lock::Timeout=600 -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold"
$APT update
$APT upgrade
$APT install squid-openssl unbound dns-root-data nftables unattended-upgrades logrotate chrony openssl curl

# The 1 GB plan: room for an update that needs more for a moment
if [ "$(awk '/^MemTotal/ {print $2}' /proc/meminfo)" -lt 1500000 ] && [ -z "$(swapon --show --noheadings)" ]; then
  say "Swap: 1 GB, this server has little memory"
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap -q /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo 'vm.swappiness = 10' > /etc/sysctl.d/61-crawler-swap.conf
fi

say "No IPv6: every rule below would need a second one"
cat > /etc/sysctl.d/60-crawler.conf <<'EOF'
net.ipv6.conf.all.disable_ipv6 = 1
net.ipv6.conf.default.disable_ipv6 = 1
net.ipv6.conf.lo.disable_ipv6 = 1
net.ipv4.ip_forward = 0
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv4.tcp_syncookies = 1
net.ipv4.ip_local_port_range = 12000 65000
EOF
sysctl -q --system

say "DNS: a resolver of its own, which never answers with a private address"
{
  cat <<'EOF'
server:
  interface: 127.0.0.1
  access-control: 127.0.0.0/8 allow
  do-ip6: no
  prefetch: yes
  hide-identity: yes
  hide-version: yes
  cache-min-ttl: 60
  msg-cache-size: 32m
  rrset-cache-size: 64m
  # A site whose DNSSEC is broken still opens, as in a browser
  val-permissive-mode: yes
  # Mail blocklists answer with 127.0.0.x, which check-address.sh has to see. Squid and the
  # firewall refuse those addresses all the same.
  private-domain: "spamhaus.org"
  private-domain: "spamcop.net"
  private-domain: "barracudacentral.org"
  private-domain: "dronebl.org"
  private-domain: "s5h.net"
EOF
  for range in $RESERVED; do echo "  private-address: $range"; done
} > /etc/unbound/unbound.conf.d/crawler.conf
unbound-checkconf > /dev/null
systemctl enable -q unbound
systemctl restart unbound
# The system's own lookups (updates) go there too: the provider's resolver has a private
# address, which the firewall below closes
if systemctl is-active -q systemd-resolved; then
  install -d /etc/systemd/resolved.conf.d
  printf '[Resolve]\nDNS=127.0.0.1\nDomains=~.\nFallbackDNS=\n' > /etc/systemd/resolved.conf.d/crawler.conf
  systemctl restart systemd-resolved
else
  install -m 644 <(echo "nameserver 127.0.0.1") /etc/resolv.conf
fi

say "Certificate"
install -d -m 750 -o root -g proxy /etc/squid/tls
if [ "$RENEW_CERT" = yes ] || [ ! -s /etc/squid/tls/proxy.crt ]; then
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 730 \
    -subj "/CN=$NAME" -addext "subjectAltName=DNS:$NAME" \
    -addext "basicConstraints=critical,CA:FALSE" -addext "keyUsage=critical,digitalSignature" \
    -addext "extendedKeyUsage=serverAuth" \
    -keyout /etc/squid/tls/proxy.key -out /etc/squid/tls/proxy.crt 2> /dev/null
fi
chown root:proxy /etc/squid/tls/proxy.key /etc/squid/tls/proxy.crt
chmod 640 /etc/squid/tls/proxy.key

say "Squid"
printf '%s:%s\n' "$PROXY_USER" "$PROXY_PASSWORD_HASH" > /etc/squid/users
chown root:proxy /etc/squid/users
chmod 640 /etc/squid/users
if [ "$PLAIN_HTTP" = yes ]; then WEB_PORTS="80 443"; else WEB_PORTS="443"; fi
cat > /etc/squid/squid.conf <<EOF
# Written by infra/crawler-proxy/setup.sh: change it there, not here.
visible_hostname $NAME
https_port $PORT tls-cert=/etc/squid/tls/proxy.crt tls-key=/etc/squid/tls/proxy.key options=NO_SSLv3,NO_TLSv1,NO_TLSv1_1,NO_TLSv1_2

# ── Who ──
auth_param basic program /usr/lib/squid/basic_ncsa_auth /etc/squid/users
auth_param basic children 3 startup=1 idle=1
auth_param basic realm crawler
auth_param basic credentialsttl 12 hours
acl vps src $VPS_ADDRESS/32
acl ours proxy_auth REQUIRED

# ── Where to ──
acl tls_port port 443
acl web_ports port $WEB_PORTS
# Matched on every address the name has, after the lookup
acl reserved dst $RESERVED

http_access deny !vps
http_access deny manager
http_access deny CONNECT !tls_port
http_access deny !web_ports
http_access deny reserved
http_access allow vps ours
http_access deny all

# ── Nothing says where a request came from ──
forwarded_for delete
via off
follow_x_forwarded_for deny all
request_header_access X-Forwarded-For deny all
request_header_access Proxy-Authorization deny all
httpd_suppress_version_string on
reply_header_access X-Cache deny all
reply_header_access X-Cache-Lookup deny all

# ── Nothing is kept ──
cache deny all
cache_mem 8 MB
memory_pools off
pinger_enable off
cache_store_log none

# ── Lookups and patience (the client waits 30 s for an answer, egress-proxy.ts) ──
dns_nameservers 127.0.0.1
negative_dns_ttl 1 minute
connect_timeout 20 seconds
request_timeout 30 seconds
read_timeout 5 minutes
client_lifetime 3 hours
half_closed_clients off
shutdown_lifetime 10 seconds
max_filedescriptors 16384

# ── Every connection, kept $KEEP_DAYS days ──
# time (UTC) | from | user | what Squid did/status | bytes in, out | ms | method site | the site's address | error
logformat crawler %{%Y-%m-%dT%H:%M:%SZ}tg %>a %[un %Ss/%03>Hs %>st %<st %tr %rm %ru %<a %err_code
access_log stdio:/var/log/squid/requests.log crawler
cache_log /var/log/squid/cache.log
logfile_rotate 0
EOF
if squid -k parse > /tmp/squid-parse.log 2>&1 && ! grep -qE "FATAL|ERROR" /tmp/squid-parse.log; then
  grep -E "WARNING" /tmp/squid-parse.log || true
else
  cat /tmp/squid-parse.log
  die "Squid refuses its settings"
fi
cat > /etc/logrotate.d/squid <<EOF
/var/log/squid/requests.log {
  daily
  rotate $KEEP_DAYS
  maxage $((KEEP_DAYS + 5))
  dateext
  compress
  delaycompress
  missingok
  notifempty
  create 640 proxy adm
  sharedscripts
  postrotate
    test ! -e /run/squid.pid || /usr/sbin/squid -k rotate
  endscript
}
/var/log/squid/cache.log {
  weekly
  rotate 8
  compress
  missingok
  notifempty
}
EOF
systemctl enable -q squid
systemctl restart squid

say "Firewall: the VPS in; web, DNS and time out; no private address, no mail"
if [ "$SSH_FROM" = any ]; then SSH_RULE="tcp dport 22 accept"; else SSH_RULE="ip saddr $VPS_ADDRESS tcp dport 22 accept"; fi
if [ "$PLAIN_HTTP" = yes ]; then OUT_NOTE="sites, security updates"; else OUT_NOTE="security updates only"; fi
cat > /etc/nftables.conf <<EOF
#!/usr/sbin/nft -f
# Written by infra/crawler-proxy/setup.sh: change it there, not here.
flush ruleset
table inet crawler {
  set reserved {
    type ipv4_addr; flags interval
    elements = { $(echo "$RESERVED" | sed 's/ /, /g') }
  }
  chain incoming {
    type filter hook input priority 0; policy drop;
    iif lo accept
    meta nfproto ipv6 drop
    ct state established,related accept
    ct state invalid drop
    ip saddr $VPS_ADDRESS tcp dport $PORT accept
    $SSH_RULE
    icmp type { destination-unreachable, time-exceeded, parameter-problem } accept
    udp sport 67 udp dport 68 accept
  }
  chain forwarded {
    type filter hook forward priority 0; policy drop;
  }
  chain outgoing {
    type filter hook output priority 0; policy drop;
    oif lo accept
    meta nfproto ipv6 drop
    ct state established,related accept
    udp dport 67 accept comment "the address lease"
    ip daddr 169.254.169.123 udp dport 123 accept comment "the clock, on AWS"
    ip daddr @reserved reject
    udp dport { 53, 123 } accept
    tcp dport { 53, 443 } accept
    tcp dport 80 accept comment "$OUT_NOTE"
  }
}
EOF
nft -c -f /etc/nftables.conf
systemctl enable -q nftables
systemctl restart nftables

say "Signing in: by key, as $ADMIN_USER"
if ! id "$ADMIN_USER" > /dev/null 2>&1; then
  adduser --quiet --disabled-password --gecos "" "$ADMIN_USER"
  echo "$ADMIN_USER ALL=(ALL) NOPASSWD:ALL" > "/etc/sudoers.d/90-$ADMIN_USER"
  chmod 440 "/etc/sudoers.d/90-$ADMIN_USER"
fi
ADMIN_HOME=$(getent passwd "$ADMIN_USER" | cut -d: -f6)
if [ ! -s "$ADMIN_HOME/.ssh/authorized_keys" ]; then
  [ -s /root/.ssh/authorized_keys ] || die "no key to sign in with: put yours in $ADMIN_HOME/.ssh/authorized_keys first"
  install -d -m 700 -o "$ADMIN_USER" -g "$ADMIN_USER" "$ADMIN_HOME/.ssh"
  install -m 600 -o "$ADMIN_USER" -g "$ADMIN_USER" /root/.ssh/authorized_keys "$ADMIN_HOME/.ssh/authorized_keys"
fi
cat > /etc/ssh/sshd_config.d/00-crawler.conf <<EOF
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
AllowUsers $ADMIN_USER
AllowTcpForwarding no
X11Forwarding no
MaxAuthTries 3
LoginGraceTime 20
EOF
sshd -t
systemctl reload ssh 2> /dev/null || systemctl restart ssh

say "Security updates install by themselves, with a restart at 3 am IST when one needs it"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
cat > /etc/apt/apt.conf.d/52crawler <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "21:30";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
// Our settings stay when a package brings new ones: a question nobody answers would hold it back
Dpkg::Options { "--force-confdef"; "--force-confold"; };
EOF
timedatectl set-timezone Etc/UTC
# They ask the metadata service at every start, which is switched off here (README.md):
# the first-start helper, and AWS's own agents for hibernation and remote management,
# which nothing here uses
if [ -d /etc/cloud ]; then touch /etc/cloud/cloud-init.disabled; fi
if systemctl cat hibinit-agent.service > /dev/null 2>&1; then systemctl disable -q --now hibinit-agent.service; fi
if command -v snap > /dev/null && snap list amazon-ssm-agent > /dev/null 2>&1; then snap stop --disable amazon-ssm-agent; fi
systemctl reset-failed

say "Checks from here (README.md has those from outside)"
sleep 2
ok=1
check() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "WRONG $1: got '$2', expected '$3'"; ok=0; fi; }
check "its certificate says who it is" \
  "$(openssl x509 -in /etc/squid/tls/proxy.crt -noout -ext subjectAltName | grep -o 'DNS:.*')" DNS:crawler.hireadda.in
check "Squid listens on $PORT" "$(ss -Hltn "sport = :$PORT" | wc -l)" 1
check "it refuses whoever isn't the VPS, this server included" \
  "$(curl -s -o /dev/null -w '%{http_connect}' -m 15 --proxy-cacert /etc/squid/tls/proxy.crt --resolve "$NAME:$PORT:127.0.0.1" -x "https://$NAME:$PORT" https://hireadda.in/robots.txt || true)" 403
check "names are looked up, and the internet is there" "$(curl -s -o /dev/null -w '%{http_code}' -m 15 https://hireadda.in/robots.txt || true)" 200
check "the metadata service is out of reach" "$(curl -s -o /dev/null -w '%{http_code}' -m 5 http://169.254.169.254/ || true)" 000
check "mail can't leave" "$(timeout 5 bash -c '</dev/tcp/gmail-smtp-in.l.google.com/25' 2> /dev/null && echo open || echo closed)" closed
check "no IPv6" "$(ip -6 addr show scope global | wc -l)" 0
check "every service it needs starts with it" "$(systemctl is-enabled squid unbound nftables chrony unattended-upgrades | sort -u)" enabled
[ "$ok" = 1 ] || die "a check failed"

say "Ready"
echo "Address:     $(curl -s -m 10 https://checkip.amazonaws.com || echo '?')"
echo "Certificate: until $(openssl x509 -in /etc/squid/tls/proxy.crt -noout -enddate | cut -d= -f2)"
echo "INGEST_EGRESS_PROXY_CERT (public; seal it with the address):"
base64 -w0 /etc/squid/tls/proxy.crt; echo
