#!/usr/bin/env bash
# ============================================================
# The proxy, tested from the VPS (docs/external-jobs-porting/PLAN.md section 3.1,
# item 7): the one address it lets in. It must work with our password, refuse
# everything else, reach no private address, and say nothing of the VPS.
#
#   PROXY=https://user:password@1.2.3.4:3129 CERT=/path/proxy.crt ./test-from-vps.sh
#
# From any other address the port must not even open: README.md, step 5.
# ============================================================
set -uo pipefail
PROXY="${PROXY:?https://user:password@address:3129}"
CERT="${CERT:?the proxy certificate}"
NAME=crawler.hireadda.in
hostport=${PROXY##*@}
address=${hostport%%:*}
login=${PROXY#https://}; login=${login%@*}
bad=0
through() { curl -s -m 40 --proxy-cacert "$CERT" --resolve "$NAME:3129:$address" -x "https://$NAME:3129" "$@"; }
# The password reaches curl through a pipe, never on a command line others can read
ours() { through -K <(printf 'proxy-user = "%s"\n' "$login") "$@"; }
check() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "WRONG $1: got '$2', expected '$3'"; bad=1; fi; }

check "a page of ours, through it" "$(ours -o /dev/null -w '%{http_code}' https://hireadda.in/robots.txt)" 200
check "sites see its address" "$(ours https://checkip.amazonaws.com | tr -d '\n')" "$address"
check "no password, no way" "$(through -o /dev/null -w '%{http_connect}' https://hireadda.in/robots.txt)" 407
check "a wrong password, no way" "$(through -U "x:y" -o /dev/null -w '%{http_connect}' https://hireadda.in/robots.txt)" 407
for target in https://127.0.0.1/ https://10.0.0.1/ https://172.26.0.1/ https://192.168.1.1/ https://169.254.169.254/; do
  check "refuses $target" "$(ours -o /dev/null -w '%{http_connect}' "$target")" 403
done
# A public name with a private address: its resolver drops the answer (503), or Squid refuses it (403)
check "refuses a name that leads to a private address" \
  "$(ours -o /dev/null -w '%{http_connect}' https://localtest.me/ | grep -cE '^(403|503)$')" 1
check "refuses the metadata service over plain http" "$(ours -o /dev/null -w '%{http_code}' http://169.254.169.254/latest/meta-data/)" 403
check "refuses a tunnel to another port" "$(ours -o /dev/null -w '%{http_connect}' https://hireadda.in:8443/)" 403
check "refuses mail" "$(ours -o /dev/null -w '%{http_connect}' https://gmail-smtp-in.l.google.com:25/)" 403
# Our client tells a dead name from a refused connection by this header (utils/egress-proxy.ts)
check "says which name doesn't exist" \
  "$(ours -o /dev/null -D - https://no-such-name.hireadda.invalid/ | grep -ciE '^x-squid-error: ERR_DNS_FAIL')" 1
# What a plain-http site is told: our own agent, and nothing of the VPS or the proxy
told=$(ours -A test http://httpbin.org/headers)
if echo "$told" | grep -qiE 'via|forwarded|proxy|145\.223'; then
  echo "WRONG a site is told: $told"; bad=1
elif echo "$told" | grep -q '"User-Agent": "test"'; then
  echo "ok    a site is told nothing of the VPS or the proxy"
else
  echo "?     the test site didn't answer: run it again"; bad=1
fi
exit "$bad"
