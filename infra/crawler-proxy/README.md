# The crawler's own server

Every request HireAddaBot makes to another site leaves from this server, never
from the VPS that runs Hire Adda. Crawling from the VPS got it suspended on 2 and
19 Nov 2026, and a third suspension is permanent. If this server is ever stopped,
only the crawling waits. The website, the listed jobs and the mail carry on.

- **Where:** Amazon Lightsail, Mumbai, in an AWS account that is for the crawler
  alone, with one fixed IPv4 address. Since 27 Dec 2026 on the $7 plan (1 GB of
  memory, 1 TB of traffic a month), because AWS refused the new account the $12 one
  (2 GB, 1.5 TB): enough for the pilot, too small for good. See "Take the bigger
  plan" below.
- **What runs there:** a proxy (Squid) that takes connections from the VPS only,
  over TLS, with a password. It holds no data of ours. Its only secrets are its
  own TLS key and the hash of that password, so it can be thrown away and built
  again in minutes.
- **What uses it:** the ingest worker for everything outside but Google's APIs and
  our mail server, and the API for what staff ask of other sites (Test connection,
  a link's preview). Code: `backend/src/utils/egress-proxy.ts`. There is no way
  round it: without it, nothing is asked.
- **Why, and what was decided:** `docs/external-jobs-porting/PLAN.md`.

| File                  | What it does                                                 |
| --------------------- | ------------------------------------------------------------ |
| `create-lightsail.sh` | makes the server, in the owner's AWS account                 |
| `check-address.sh`    | tells whether its address is fit to use                      |
| `setup.sh`            | turns a fresh Ubuntu 24.04 into the proxy; safe to run again |
| `test-from-vps.sh`    | tests the proxy from the VPS                                 |

## Reaching it

The VPS is the only way in, by a key of its own:

```bash
CRAWLER=1.2.3.4   # its address: infra/k8s/security/network-policies/ingest-worker-policy.yaml
ssh -i ~/.ssh/hireadda_crawler \
  -o ProxyCommand='ssh -i ~/.ssh/hireadda_deploy -W %h:%p deploy@145.223.19.154' \
  ubuntu@$CRAWLER
```

Without the key: the Lightsail console → the server → Connect using SSH.

## Setting it up

1. **Create it** with `create-lightsail.sh`. The owner pastes it into CloudShell, or,
   while AWS keeps CloudShell closed to a new account (up to two days), it runs on
   a PC with AWS's command-line tool, 2.32 or later:

   ```bash
   aws login --profile hireadda-crawler --region ap-south-1   # the owner signs in, in the browser; 12 hours at most
   AWS_PROFILE=hireadda-crawler bash infra/crawler-proxy/create-lightsail.sh
   aws logout --profile hireadda-crawler                      # after step 6
   ```

   It prints the address. The server's firewall is narrow from the start: ports 22
   and 3129, from the VPS alone, and 22 also from AWS's own console.

   If AWS answers that the account "can not create an instance using this Lightsail
   plan size", which it tells some new accounts, begin with the $7 plan (1 GB, 1 TB
   of traffic in Mumbai): enough for the pilot, too small for good (PLAN.md section
   3.3). Set `INGEST_EGRESS_PROXY_MONTHLY_GB` to `1024` meanwhile. Later `setup.sh`
   builds the $12 server and the fixed address moves to it.

2. **Check the address first,** before `setup.sh` and before anything uses it:

   ```bash
   ssh … ubuntu@$CRAWLER 'bash -s' < infra/crawler-proxy/check-address.sh
   ```

   Five sites that open only for an Indian address must open, and no blocklist may
   name it. Otherwise release the address in Lightsail, take another, and check
   again.

3. **Make the password** on your own machine, and write it to
   `infra/docker/.env` (never in git) as part of the proxy's address. Letters and
   digits only, so nothing needs escaping. This prints nothing:

   ```bash
   P=$(openssl rand -hex 24)
   printf 'INGEST_EGRESS_PROXY_URL=https://hireadda:%s@%s:3129\n' "$P" "$CRAWLER" >> infra/docker/.env
   H=$(printf '%s' "$P" | openssl passwd -6 -stdin)
   ```

4. **Set it up.** The server gets the hash, never the password:

   ```bash
   ssh … ubuntu@$CRAWLER 'cat > setup.sh' < infra/crawler-proxy/setup.sh
   printf '%s\n' "$H" | ssh … ubuntu@$CRAWLER \
     'read -r H; sudo VPS_ADDRESS=145.223.19.154 SSH_FROM=any PROXY_PASSWORD_HASH="$H" bash setup.sh < /dev/null'
   ```

   `SSH_FROM=any` leaves port 22 to Lightsail's firewall, so the browser console
   keeps working. It must end with `Ready` and the certificate in base64: that
   line is `INGEST_EGRESS_PROXY_CERT` for `infra/docker/.env`. Then restart the
   server once (`sudo reboot`) and see that it comes back by itself.

5. **Test it from outside.**
   - From the VPS, which must get through: `test-from-vps.sh` (its head says how).
   - From anywhere else, where nothing may answer:
     `nc -vz -w 5 $CRAWLER 3129` and `nc -vz -w 5 $CRAWLER 22`.

6. **Switch its metadata service off.** It hands out the server's own credentials
   and has no use here. The console can't do it; where step 1 was run:

   ```bash
   aws lightsail update-instance-metadata-options --region ap-south-1 \
     --instance-name hireadda-crawler --http-endpoint disabled
   ```

7. **Ship it.** In one release:
   - the address in the two network rules
     (`infra/k8s/security/network-policies/ingest-worker-policy.yaml` and
     `backend-policy.yaml`) and in `frontend/src/lib/crawler-addresses.ts`, which
     the `/bot` page and `/bot/ips.json` publish. A test fails until all three are
     the same;
   - `INGEST_EGRESS_PROXY_URL` and `INGEST_EGRESS_PROXY_CERT`, sealed into
     `infra/k8s/security/sealed-secrets/backend-sealed-secret.yaml`
     (`kubeseal --raw`, as every secret of the backend).

8. **Give it a name.** In Cloudflare, an `A` record `crawler.hireadda.in` to the
   address, DNS only (grey cloud). Then ask AWS for the reverse of it (the "Request
   to remove email sending limitations" form sets reverse DNS too; say that no
   mail is sent). Useful, not required.

## Living with it

- **Watching.** The ingest worker fetches a page of ours through it every minute:
  External Jobs → Overview shows it, and five failures in a row raise
  `IngestProxyDown`. Other alerts: traffic over 70% of the month's allowance, the
  certificate two weeks before it runs out. See `infra/runbooks/alerts.md`.
- **Updates** install by themselves. When one needs a restart, it happens at 3:00 am
  IST and takes about a minute, and the crawler waits meanwhile.
- **Its log,** `/var/log/squid/requests.log`: time (UTC), site, size and answer of
  every connection, for 180 days. For https it can't show pages; External Jobs →
  Crawler Log can.

### Stop the crawler, whatever the switches say

```bash
ssh … ubuntu@$CRAWLER 'sudo systemctl stop squid'
```

Nothing more leaves within seconds, and the engine can't be started until Squid
runs again. The everyday way is Stop on External Jobs → Overview.

### Change the password

Make a new one (step 3), run `setup.sh` again with its hash, seal the new
`INGEST_EGRESS_PROXY_URL`, and restart the backend and the ingest worker. Between
the two the crawler waits.

### Renew the certificate

It is made for two years. Run `setup.sh` again (step 4) with `RENEW_CERT=yes` added
and the hash the server already has (`sudo cut -d: -f2 /etc/squid/users`).
Seal the certificate it prints as `INGEST_EGRESS_PROXY_CERT`, then restart the
backend and the ingest worker.

### Take the bigger plan

Once AWS allows the 2 GB plan (or when the traffic alert asks for more). A copy of
the server keeps its certificate, password and log, and the address moves with it,
so nothing changes on our side. The crawler waits for a few minutes. Signed in as in
step 1, with `B` the plan to take (`small_3_1` is the $12 one):

```bash
export AWS_PROFILE=hireadda-crawler AWS_REGION=ap-south-1; OLD=hireadda-crawler; NEW=hireadda-crawler-2; B=small_3_1
aws lightsail create-instance-snapshot --instance-name $OLD --instance-snapshot-name $OLD-copy
aws lightsail get-instance-snapshot --instance-snapshot-name $OLD-copy --query instanceSnapshot.state   # until "available"
aws lightsail create-instances-from-snapshot --instance-names $NEW --availability-zone ap-south-1a \
  --instance-snapshot-name $OLD-copy --bundle-id $B --ip-address-type ipv4
# its firewall: the put-instance-public-ports line of create-lightsail.sh, for $NEW
aws lightsail detach-static-ip --static-ip-name $OLD-ip
aws lightsail attach-static-ip --static-ip-name $OLD-ip --instance-name $NEW
aws lightsail update-instance-metadata-options --instance-name $NEW --http-endpoint disabled
```

Then test it from outside (step 5), set `INGEST_EGRESS_PROXY_MONTHLY_GB` to the new
plan's traffic (1536 for $12), and, once the Overview shows it working, delete the
old server and the copy in the Lightsail console: both cost money.

### Move to another server

For failed hardware, Stop and Start in the Lightsail console is enough, and the
address stays. For a suspension or a host that is gone, the spare is Akamai
(Linode), Mumbai: the same `setup.sh` on its smallest Ubuntu 24.04 server.

1. Stop the engine from the Overview page.
2. Make the server with the public key `~/.ssh/hireadda_crawler.pub`, and open it
   to the VPS alone in the host's firewall. Sign in as root the first time;
   `setup.sh` makes the `ubuntu` user (`SSH_FROM=vps` where the host has no
   firewall of its own).
3. Steps 2 to 7 above, with the new address.
4. Start the engine once the Overview shows the proxy working.
5. Tell the old address goodbye: release it, and the `/bot` page no longer lists it.

If it was suspended for a complaint, answer the complaint first
(`infra/EXTERNAL-JOBS-RUNBOOK.md`, "A complaint about the crawler"). A second host
would get the same complaint.
