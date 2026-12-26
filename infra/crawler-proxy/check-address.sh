#!/usr/bin/env bash
# ============================================================
# Is a new address fit for the crawler? Run on its server, before the address
# is used (docs/external-jobs-porting/PLAN.md sections 5.1 and 5.5): it must
# open five sites that open only for an Indian address, and be on no blocklist.
# If it fails either, take another address and run this again.
# ============================================================
set -uo pipefail
UA='HireAddaBot/1.0 (+https://hireadda.in/bot)'
IP=$(curl -s -m 10 https://checkip.amazonaws.com)
echo "Address: $IP"
bad=0

echo; echo "Sites that open only for an Indian address:"
for site in https://ssc.gov.in/ https://indianrailways.gov.in/ https://rvnl.org/ https://www.cityunionbank.bank.in/ https://www.shoppersstop.com/; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -L -m 40 -A "$UA" "$site" || true)
  if [ "$code" = 200 ]; then echo "  ok     $site"; else echo "  FAILS  $site ($code)"; bad=1; fi
  sleep 1
done

echo; echo "Blocklists:"
reversed=$(echo "$IP" | awk -F. '{print $4"."$3"."$2"."$1}')
on_list() { timeout 30 getent ahostsv4 "$1" | awk '{print $1}' | sort -u | tr '\n' ' '; }
for list in zen.spamhaus.org bl.spamcop.net b.barracudacentral.org dnsbl.dronebl.org all.s5h.net; do
  answer=$(on_list "$reversed.$list")
  # Every list names 127.0.0.2: when it doesn't, no answer about us means nothing either.
  # 127.255.255.x is the list refusing to answer (Spamhaus does, to a cloud's shared resolver:
  # run this again once setup.sh has given the server its own). PBL (127.0.0.10, .11) only
  # says that this isn't a mail server, which is true
  control=$(on_list "2.0.0.127.$list")
  case "${control:-none} $answer" in *127.255.255.*|'none '*) answer=none ;; esac
  case "$answer" in
    '') echo "  ok     $list" ;;
    none) echo "  ?      $list wouldn't answer" ;;
    '127.0.0.10 '|'127.0.0.11 '|'127.0.0.10 127.0.0.11 ') echo "  ok     $list (a policy list for mail only: $answer)" ;;
    *) echo "  LISTED $list ($answer)"; bad=1 ;;
  esac
done
echo "  Look it up by hand too: https://www.abuseipdb.com/check/$IP"
echo; [ "$bad" = 0 ] && echo "Fit to use." || echo "NOT fit: take another address."
exit "$bad"
