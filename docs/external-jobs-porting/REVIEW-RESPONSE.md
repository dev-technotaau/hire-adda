# Response to the plan review: external jobs engine

> **Update, 23 Dec 2026.** The host is no longer Oracle Cloud. The owner chose a paid host, as this review had recommended; [PLAN.md](PLAN.md) section 5 has the decision: Amazon Lightsail in Mumbai, with an Akamai Cloud account as the standby. Below is the reply as sent on 24 Nov 2026, so its host sections (3.3, 5.2, 5.4 and the host lines in sections 4 to 6) no longer hold. One statement in 5.8 was wrong: for HTTPS, the proxy's log shows the site and time of a connection, not the exact URL.

24 Nov 2026. This answers "Hire Adda external jobs engine: plan review and revised recommendation", point by point, in its own numbering.

It is based on:

- the codebase;
- read-only production queries and metrics, run on 24 Nov 2026;
- Hostinger's written statements about both suspensions;
- our own incident analysis of each.

The queries behind the key figures are in the appendix.

## 1. Summary

The review finds some real gaps, and we'll take those on. Several things it flags are deliberate design choices, and where that's the case we say why. Where a point depends on how the engine works, or on why the server was suspended, several conclusions are wrong. That's understandable, since the reviewers had neither the code, the production data nor Hostinger's report. The three biggest errors:

- the 2 Nov suspension had nothing to do with crawler traffic;
- discovery is the engine's main source of jobs, not sales research;
- conditional requests, name probes and board pruning are partly already in place, or described inaccurately.

**We'll adopt:**

- Plan A approved and Plan B declined, with section 6 framed as the fix and Plan A as the second layer (3.1, 3.2).
- On the proxy:
  - keep the DNS check in the app as well (5.1);
  - no cloud role on the proxy VM, plus an outside test of the metadata block (5.2);
  - IPv6 switched off, or every rule mirrored (5.3);
  - a reverse-DNS name where Oracle sets one; useful, not required (5.4);
  - the ingest worker's existing NetworkPolicy narrowed to the proxy (5.5).
- For the eight limits: alerts on every one (5.6), tests for every one (5.7) and a requests-per-host dashboard panel; the metric already exists (5.8).
- The pilot thresholds, checked against our normal week (5.9), and stopping as the only rollback (5.10).

**Optional, as an efficiency gain:** conditional requests for Greenhouse, Lever and Ashby (3.6).

**Not adopted, with the data or the design reason in each section:**

- a paid VPS instead of Oracle Always Free (3.3): Oracle on a Pay As You Go account is enough, with a paid VPS as the fallback;
- name probes set to zero (3.4);
- discovery switched off, or the seed list deleted (3.5, 4.3);
- a board authorisation audit as a gate on restart (4.1);
- moving outbound mail to a third-party provider (4.2): our own mail server stays, and that is decided;
- removing the guessed `careers@` fallback (4.2): it is part of the notice design, and the agreed 20-a-day cap limits bounces;
- locking the origin to Cloudflare, or blocking filtered search pages in robots.txt (4.5): both are by design;
- a 1,500 cap on missing pages (6.2);
- board pruning as the main efficiency lever (4.4): it is mostly in place already.

## 2. What caused each suspension

The review didn't have these facts, and several of its points depend on them.

**2 Nov: resource abuse.** Hostinger's words: "CPU reached about 100%, and it was throttled twice before suspension." The cause, from our logs and metrics (times in IST):

- 07:32: the ingest worker hit its memory limit and crashed. From 07:34, every message commit by the backend's Kafka consumer was rejected.
- Each failed commit raised a dead-letter alert, and each alert produced another event: 1,273,017 notifications in four hours.
- 08:44: Redis filled, followed by 5.7 million out-of-memory replies. CPU idle had been near zero since 07:47.
- 11:30: Hostinger's automatic CPU limit came on.
- 13:58: the fix (commit deb649a7) went live.
- 18:47: Hostinger suspended the server.

It was a message-queue fault, fixed the same day. Board syncs use 0.13 cores on average (0.75 at most) and played no part. Neither did search-page crawling. Items 3.6, 4.4 and 4.5.4 attribute the 2 Nov suspension to those, without evidence.

**19 Nov: an external botnet report.** Hostinger's specialist confirmed an external security team's report of an "unfriendly network attack" from our IP, at about 16:27 UTC, from source port 64571 to destination port 80 (plain HTTP).

- **The port number points to a Kubernetes pod.** Programs on the host and the mail server use ports 32768–60999. The only pod contacting outside sites at volume was the crawler.
- **What the crawler was doing.** After about a million seed websites went in on 17 Nov, discovery contacted about 10,000 websites a day, against under 300 before. It requested 126,870 missing pages on 18 Nov and 129,830 on 19 Nov, by guessing careers-page addresses and retrying failing sites over plain HTTP.
- **Around the report's time** (16:15–16:35 UTC): 7,301 requests to 478 websites, 3,140 of them answered 404.
- **No sign of compromise** in our checks on 2 Nov and 23 Nov:
  - processes, scheduled jobs, containers and accounts were all clean;
  - the only SSH key is our deploy key;
  - all 1,288 logins since 25 Oct were key logins by the deploy user, and root logins are refused;
  - every changed system file is explained.

So section 6 addresses 19 Nov, and 2 Nov was fixed on the day.

## 3. Point by point

### 3.1 Section 6 is the fix, Plan A is containment: agree, with one correction

We agree with the framing and the order. The correction: section 6 does not cover "both suspensions". The 2 Nov one was the queue fault in section 2, fixed separately.

### 3.2 Plan B declined: agree

Plan B is off the table. A correction: we don't run a Cloudflare Tunnel today. It appeared only in the Plan B design.

### 3.3 Host: disagree; Oracle Always Free on Pay As You Go is enough

- **Our choice, as in the plan:** an Oracle Cloud Always Free VM in Mumbai or Hyderabad, on an account upgraded to Pay As You Go.
  - Oracle's Always Free resources stay free on paid accounts, so it costs ₹0 as long as we stay within the free limits.
  - The upgrade only puts a card on file, with a temporary hold of about $100 when upgrading.
- **It is enough for a proxy:**
  - Squid needs very little; even the reportedly halved free allowance (2 OCPUs, 12 GB) is far more than it uses.
  - 10 TB of outbound transfer a month is free, against about 0.4 TB at the 18–19 Nov rate, and much less at 300 new websites a day.
  - A reserved IP costs nothing, and the regions are in India.
- **The concerns in the review are covered:**
  - **Idle reclaim:** Oracle reclaims idle Always Free VMs, and a proxy looks idle. Its own reclaim notices say upgrading the account keeps them, which is why we upgrade.
  - **Capacity:** if no ARM capacity is free in the region, the free tier also includes two small AMD VMs (1 GB each). A proxy at our volume fits on one.
  - **Oracle changing its terms:** the proxy holds no data, and its config and setup script live in the repo. It moves to a paid VPS in about an hour if it ever has to.
  - **Reverse DNS:** useful, not required (5.4). On a Pay As You Go account Oracle sets one through a support ticket.
- **A paid VPS is the fallback**, at about $4–7 (₹350–600) a month in an Indian region.
- **Correction:** Contabo does have an Indian region, in Navi Mumbai, since June 2024.

### 3.4 Name probes to zero: disagree; we keep 100 per ATS a day

- **Probes can't affect the VPS under Plan A.** They leave through the proxy, so Hostinger never sees them.
- **They weren't behind the 19 Nov report.** That report was about plain-HTTP (port 80) traffic, and the vendors' APIs accept only HTTPS.
- **The vendors didn't object at a far higher volume.** In the 7 days before the stop, probes sent about 271,000 failed requests to Greenhouse, Lever and Ashby, 11,000–14,000 a day to each. None of the three slowed us down or refused us (no 429 or 403). At 100 names a day, each vendor gets at most 200 requests a day, under 2% of that.
- **Corrections to the figures in the review:**
  - six vendors are probed, not three or four: Greenhouse, Lever, Ashby, Personio, Breezy and Workable;
  - the engine does not depend on Greenhouse, Lever and Ashby: together they supply 1,861 of 41,980 live jobs (4.4%);
  - the 475,000-a-year figure multiplies by all 13 sources. Probes run only for those six vendors, and the limit counts company names, each costing up to two guesses. The ceiling is about 1,000 requests a day, at most 200 for any one vendor.
- **Safeguards:**
  - failed guesses count toward the 3,000-a-day limit on missing pages;
  - a 429 or 403 already stops a probe batch and pauses that host;
  - Workable's guesses wait 30 seconds apart;
  - if any vendor complains, probes go to zero in Settings the same day.
- **The pilot already starts with probes off.** They come back only if the thresholds hold.

### 3.5 Discovery off for phase 1, as "sales research": disagree

- **Discovery produces boards, not sales leads.** It finds the job board or careers feed of each employer so the engine can read their open jobs.
- **Every active board was found by discovery.** Share of today's 41,980 live jobs, by how their board was found:

  | Found by                                             | Share of live jobs |
  | ---------------------------------------------------- | ------------------ |
  | The October census (an owner-approved discovery run) | 48%                |
  | Website checks                                       | 49%                |
  | Workable's own listing                               | 2%                 |
  | Name probes                                          | 0.5%               |

- **In the week since the seed lists went in (17 Nov),** website checks found 2,286 active boards. They hold 16,988 live jobs, 40% of everything we list.
- **Its inputs are not "links on sites already being visited".** A website check reads a seed company's home page and careers links to detect its ATS or careers-site feed. Section 6 item 3 removes only the guessed paths and the plain-HTTP retries.
- **The pilot already starts discovery low:** 50 new websites a day and no name probes. It rises to the 300-a-day cap only if the thresholds hold. Discovery can be switched off cleanly (section 4), but we don't plan to.
- **"Authorisation-first onboarding" isn't the engine's model** (4.1).

### 3.6 Conditional requests: already implemented

- **They are already there.**
  - The engine's HTTP client sends `If-None-Match` and `If-Modified-Since` ([`client.ts`](../../backend/src/ingest/http/client.ts) lines 354–355 and 542–543).
  - Boards store the values (`JobSourceBoard.etag`, `.lastModified`).
  - Six connector types use them: XML, RSS/Atom and JSON feeds, careers-site sitemaps, Workday, and file imports.
  - Section 4.5 of the plan listed this as state the remote fetcher would need, because the state would move with it, not because it was missing.
- **Three connectors don't use them.** Greenhouse, Lever and Ashby don't send these headers, though all three APIs return ETags (checked on 24 Nov). In 9–15 Nov they moved 21 GB, 4.3 GB and 8 GB. Adding conditional requests there is an optional efficiency gain, not a fix.
- **The largest share is careers-site pages.** Of the roughly 159 GB read in 9–15 Nov, careers-site pages were 102 GB (64%), Greenhouse 21 GB, Workable 14 GB, Oracle 8.9 GB, Ashby 8 GB and Lever 4.3 GB. That reader already uses sitemap `lastmod`; we can measure how many unchanged pages it still re-reads.
- **This is efficiency, not a suspension fix.** The 2 Nov suspension wasn't about traffic (section 2).

### 4.1 Board authorisation audit as a restart gate: disagree

- **The listing model was decided by the owner on 23 Oct 2026,** with a counsel-approved notice template:
  - jobs come from employers' own ATS feeds and careers sites;
  - each is shown as a short excerpt, with a link to apply on the employer's site;
  - the employer is notified and can opt out. An opt-out takes effect within 24 hours: the board's jobs are removed, its company page is hidden, and the domain is blocked across every source;
  - an employer can instead consent, which unlocks full descriptions and JobPosting markup.
- **How the engine reads sites:**
  - no HTML scraping, only feeds, APIs and sitemaps with structured data;
  - robots.txt is honoured;
  - the crawler identifies itself as `HireAddaBot/1.0`, with a `/bot` page and an opt-out form.
- **Google's job posting guidelines don't reach these jobs.** They govern JobPosting structured data, which is what feeds Google's job search. Our external jobs carry none unless the employer consents, and none has yet, so to Google they are ordinary pages.
- **Data:** 3,369 notices created, 812 sent, 396 delivered. Zero opt-outs recorded.
- **What the gate would mean:** turning off all 3,752 boards, since none has consented. That would end the external jobs product. It's a legal and business decision for the owner, not an infrastructure fix. Neither suspension was about content or permission.

### 4.2 The email path: disagree; it works as designed

- **Decided: outbound mail stays on our own mail server.** We won't use a third-party provider. The server is fully set up:
  - SPF, DKIM, and DMARC at p=reject;
  - DNSSEC with DANE, and MTA-STS in enforce mode;
  - matching reverse DNS.

  On 24 Nov it was on none of the five blocklists checked: Spamhaus ZEN, SpamCop, Barracuda, PSBL and SORBS.

- **The `careers@` fallback is part of the notice design.** A notice goes to a contact a super-admin set for the board, then to the company's published contact, and only then to `careers@<domain>` ([`notices.ts:56-70`](../../backend/src/ingest/notices/notices.ts#L56-L70)). When one bounces, a super-admin confirms another contact.
- **The agreed cap limits the bounces.** Of 806 notices sent to `careers@` addresses so far, 409 bounced. At most 20 notices go out a day, so even at that rate there are about 10 bounces a day at most, against 219 in the single 30 Oct burst. The 2,557 notices still queued go out at the same 20 a day.

### 4.3 Delete the unprocessed discovery seeds: disagree

- **The seeds have value.** They are what discovery reads, and in one week they found the boards behind 40% of today's live jobs (3.5).
- **"Nine years" ignores the order.** Checking goes India first (an owner decision of 5 Nov 2026). Of 448,457 India seeds, 7,474 have been checked; the global list comes after. At 300 a day the India list takes about four years, and its yield comes early in that.
- **Raising a limit is a deliberate act, by design.** The engine's limits are super-admin settings, and they stay that way:
  - the super-admin sets them on purpose, for the business;
  - every settings change is recorded in the audit log;
  - the alerts in 5.6 flag any limit being reached.

  The 300-new-hosts-a-day budget in section 6 item 2 will be one of those settings.

- **Deleting about 976,000 rows of the owner's curated list can't be undone,** and we won't do it.

### 4.4 Prune boards by India yield: already in place

- **Boards with no India jobs already rest.** Since 5 Nov, a board whose last three runs found no job in India, and that has no open job, is read weekly instead of on its schedule ([`quiet-board.ts`](../../backend/src/ingest/runner/quiet-board.ts)).
- **Boards with no live job are a small share.** In 9–15 Nov they accounted for 5% of the items fetched (387,000 of 7.44 million) and 3% of the data (4.3 of about 153 GB).
- **Most items from outside India come from boards that also list Indian jobs,** so they can't be pruned:
  - Oracle Recruiting: 2.82 million items, 20% in India;
  - Greenhouse: 1.68 million, 9% in India;
  - Workable: 1.46 million, 23% in India.

  The real levers are conditional requests (3.6), and a location filter on the API side where the API offers one (to check).

- **Not linked to 2 Nov** (section 2).

### 4.5 Host and inbound security

- **4.5.1 Ports: checked from outside on 24 Nov.** None of these answers:
  - Redis, PostgreSQL and Kafka;
  - OpenSearch (9200, 9300);
  - the k3s API (6443), the kubelet (10250) and etcd (2379);
  - the monitoring ports (9100, 9090, 3000).

  Only SSH (rate-limited), mail and the web answer. The firewall denies everything else. Inside the cluster, a namespace-wide default-deny policy and 15 per-service policies apply.

- **4.5.2 Origin reachable directly: by design.**
  - The same server and ingress also serve `mail.hireadda.in`. That name must stay DNS-only, because mail can't run through Cloudflare's proxy, and its webmail is reached directly on port 443. So the origin has to accept direct web traffic.
  - The IP isn't secret anyway: it is the mail server's published address (the MX target).
  - Direct requests still go through our own ingress, with the same rate limits and WAF rules as requests that come through Cloudflare. The ingress trusts the visitor-IP header only from Cloudflare's ranges, so a direct caller is rate-limited on its own address.
- **4.5.4 Filtered search pages: by design.**
  - Every filtered `/jobs` URL renders the same cached page and names `/jobs` as its canonical page. The filtering itself runs in the browser, through the rate-limited API. So bots walking filter combinations cost almost nothing, and place landing pages cover the combinations worth indexing.
  - A robots.txt block would stop search engines from reading that canonical tag, so we won't add one. robots.txt already blocks tracking parameters and commercial scrapers.
  - Rate limiting is in place: 10 requests a second per client at the ingress, plus per-IP limits in the app. The daily scraper already gets 429 and 503 answers.
  - None of this played a part on 2 Nov.

### 5.1 Keep the DNS check in the app: agree

With discovery capped, the extra lookups are few. The proxy's check remains the deciding one, since it resolves the very name it connects to.

### 5.2 Metadata endpoint: agree, and mostly covered already

The plan's Squid rules already refuse link-local addresses (169.254.0.0/16, where the metadata service sits) and cloud-metadata ranges. We'll add three things:

- no cloud role or instance principal on the VM;
- the metadata service switched off where the provider allows it;
- a test of the block from outside.

### 5.3 IPv6: agree

IPv6 outbound traffic is switched off on the proxy, or every rule gets its IPv6 equivalent.

### 5.4 Reverse DNS: partly agree; useful, not required

- **We'll ask for one.** We'll request `crawler.hireadda.in` with a matching forward record; on Oracle that goes through a support ticket (3.3).
- **It isn't a requirement for us.** The crawler already identifies itself in every request: its user agent (`HireAddaBot/1.0 (+https://hireadda.in/bot)`), its contact address, and the `/bot` page, which will list the proxy's IP and is updated if the host ever changes.

### 5.5 NetworkPolicy: agree, and it already exists

The ingest worker already has an enforced NetworkPolicy, under a namespace-wide default-deny. Today it allows the internet on ports 80 and 443. Under Plan A we narrow that to the proxy plus the few services the worker itself uses: Sentry, Firebase, R2 and the indexing APIs.

A correction: our network plugin (flannel, with k3s's policy controller) matches IP ranges only, not DNS names.

### 5.6 Alerts on the caps: agree

A warning at 80% of any cap, and a page when a cap is hit two days running.

### 5.7 Tests for the caps: agree

Every engine change ships with tests; the 23 Nov switch change shipped with ten. The new-host budget and the instant stop get the two tests the review names.

### 5.8 Requests per destination: the metric exists; we'll add the panel

- `job_ingest_http_requests_total` counts every engine request by destination host and status. We rebuilt 19 Nov from it, host by host: 478 websites and 7,301 requests in 16:15–16:35 UTC.
- What was missing was a per-request log (exact URL and time), which the proxy's log now provides.
- We'll add a top-hosts-per-hour panel and its alerts.

### 5.9 Pilot thresholds: agree; we'll adopt them

On a normal week (6–16 Nov), every reading falls in the review's pass column:

- missing pages were 1.3–3.5% of requests;
- 1–3 hosts a day answered 403;
- one host answered 429, on one day.

We'll define "any host repeatedly" as 429s from the same host two days running.

### 5.10 No rollback: agree; the plan already has two independent stops

The rollback is stopping, and the plan already provides two separate ways to stop (plan section 3.2):

- **The engine switch.** Stop on the super-admin Overview page halts all engine work. With section 6 item 5 it also interrupts a discovery batch already running, between one website and the next.
- **The proxy.** Stopping it, or closing its firewall, cuts off every outside request at once. It works even if the engine misbehaves, because the engine can't fall back to going direct.

Our agreement covers the rollback point only. It isn't another argument for switching discovery off (3.5): discovery runs under the same limits, through the same proxy, and stops the same way as board syncs.

### 6. Corrections to the write-up

1. **The bandwidth figures do reconcile.** 17.8 and 18.5 GB are the server's total inbound traffic on 18 and 19 Nov. After the engine stopped, inbound was 3.6–5 GB a day. The difference, about 14 GB, is the crawler's share, which is what passes through the proxy. We'll show the subtraction in the plan.
2. **A 1,500 cap: disagree.**
   - The plan's "about 2,000 a day" understates the baseline. On 6–16 Nov the whole engine got between 2,018 and 5,700 missing-page answers a day, with no complaint.
   - With name probes kept, discovery alone should run at about 1,000 a day, so a 1,500 cap would stop discovery on ordinary days.
   - We keep the cap at 3,000 (19 Nov was 129,830) and alert at 1,500.
3. **Port 80: partly agree.** 147 active boards have plain-HTTP careers URLs. We'll test them over HTTPS, and if none needs port 80, the proxy will allow port 443 only. Until then plain HTTP stays allowed, with the forwarding headers stripped.
4. **The VPS IP in the document.** It's fine to remove from copies that circulate, but it isn't secret: it is our mail server's published address.
5. **Lease window: moot,** with Plan B declined. In that design a stop took effect at once; the lease only covered Hire Adda becoming unreachable.

## 4. Answers to the three questions in section 8

1. **Does the engine send conditional requests?** Yes, for six connector types (3.6). Greenhouse, Lever and Ashby don't use them; adding them there is an optional efficiency gain.
2. **Can discovery be switched off cleanly?** Yes. Website checks, name probes and Wikipedia lookups are separate scheduled jobs, and each stops when its Settings value is 0, without touching board syncs. We don't plan to switch it off (3.5).
3. **Does the preferred provider support a custom PTR record?** Oracle, our choice: yes, through a support ticket on a Pay As You Go account (free-tier accounts reportedly can't open one). We treat it as optional (5.4). Vultr and Linode set it self-service, if the fallback is ever needed.

## 5. Sequence

**Phase 0: code changes, with the engine stopped.**

1. The eight changes in section 6 as agreed:
   - name probes at 100 per ATS a day;
   - missing pages capped at 3,000 a day, with an alert at 1,500;
   - the new-host budget as a setting, like the other limits.
2. Tests for every cap, the new-host budget and the instant stop first. Alerts on every cap.
3. A requests-per-host-per-hour panel.

**Phase 1: the proxy, in parallel with phase 0.**

- The Oracle VM on the Pay As You Go account (3.3), with IPv6 handled (5.3), no cloud role (5.2), and reverse DNS requested (5.4).
- Proxy mode in the HTTP client, with the DNS check kept (5.1).
- The narrowed NetworkPolicy (5.5).
- Outside tests that the proxy refuses anyone but the VPS, private ranges and the metadata endpoint.

The port audit is already done (24 Nov).

**Optional, after the pilot:** conditional requests for Greenhouse, Lever and Ashby.

**Pilot: one week.**

- The thresholds in 5.9.
- Board syncs, plus discovery at 50 new websites a day and no name probes.
- If the thresholds hold, step up to 300 new websites a day and 100 probes per ATS.

**The engine stays stopped until phase 0 and phase 1 are complete.**

## 6. The review's additions to the decided list

| The review's addition                                                           | Our answer                                                                                                                                      |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Name probes to zero                                                             | No: 100 per ATS a day (3.4)                                                                                                                     |
| Missing-page cap at 1,500                                                       | No: a cap of 3,000, with an alert at 1,500 (6.2)                                                                                                |
| Conditional requests on board syncs                                             | Already in place for six connector types. For Greenhouse, Lever and Ashby, an optional efficiency gain (3.6)                                    |
| Guessed email fallback removed, mail moved off the VPS                          | No: the `careers@` fallback is part of the notice design, and the 20-a-day cap limits bounces. A mail provider: no, our mail server stays (4.2) |
| Discovery off for phase 1                                                       | No: the pilot starts at 50 new websites a day (3.5)                                                                                             |
| Engine stopped until phases 0 and 1, the authorisation audit and the port audit | Until phases 0 and 1. The port audit is done. The authorisation audit isn't a gate (4.1)                                                        |

**Host (the review's section 9):** Oracle Always Free on a Pay As You Go account, with a paid VPS as the fallback (3.3).

**Spend:** none expected. Oracle's free limits cover the proxy, and upgrading only places a temporary card hold of about $100. No email provider.

## Appendix: queries behind the key figures

All database queries run read-only, as `BEGIN READ ONLY; … ROLLBACK;`.

- **129,830 missing pages on 19 Nov (IST day).** Prometheus, evaluated at `2026-11-19T18:30:00Z`:

  ```
  sum(increase(job_ingest_http_requests_total{code="404"}[1d]))
  ```

- **Websites contacted per day.** A lower bound, since a host seen only once in a new series counts as 0:

  ```
  count(sum by (host) (increase(job_ingest_http_requests_total[1d])) > 0)
  ```

- **3,752 active boards:**

  ```sql
  SELECT count(*) FROM "JobSourceBoard" WHERE status = 'ACTIVE';
  ```

- **Live jobs by how their board was found:**

  ```sql
  SELECT coalesce(b."discoveredVia", '(none)') AS found_via,
         count(l.id) FILTER (WHERE l.state = 'ACTIVE') AS live_jobs
  FROM "JobSourceBoard" b LEFT JOIN "ExternalJobLink" l ON l."boardId" = b.id
  WHERE b.status = 'ACTIVE' GROUP BY 1 ORDER BY 2 DESC;
  ```

- **Conditional requests.** In the code: [`client.ts`](../../backend/src/ingest/http/client.ts) lines 354–355 and 542–543, and `JobSourceBoard.etag` and `.lastModified`. 304 answers per day:

  ```
  sum(increase(job_ingest_http_requests_total{code="304"}[1d]))
  ```

- **Notices by recipient source and status:**

  ```sql
  SELECT "recipientSource", status, count(*) FROM "EmployerNotice" GROUP BY 1, 2;
  ```

- **Volume by source, 9–15 Nov:**

  ```sql
  SELECT s.key, sum(r.fetched), sum(r."inScope"), pg_size_pretty(sum(r.bytes)::bigint)
  FROM "JobIngestRun" r JOIN "JobSource" s ON s.id = r."sourceId"
  WHERE NOT r."dryRun" AND r."startedAt" >= '2026-11-08 18:30' AND r."startedAt" < '2026-11-15 18:30'
  GROUP BY 1;
  ```

**Provider facts:**

- [Oracle: reverse DNS for OCI public IPs](https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/reverse_dns.htm)
- [Contabo: India location](https://contabo.com/en/locations/india/)
