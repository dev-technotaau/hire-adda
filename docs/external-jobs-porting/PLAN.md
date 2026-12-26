# External jobs engine: crawling from a separate IP

Proposal, 23 Nov 2026, updated on 24 Nov 2026 with the decisions from the review response (`REVIEW-RESPONSE.md`), and on 23 Dec 2026 with the owner's decision to host the proxy on Amazon Lightsail instead of Oracle Cloud (section 5). The owner gave the go-ahead on 26 Dec 2026, and phases 0 and 1 were built the same day: section 10 says what was built, what differs from this text, and what is left. Production numbers were read on 23 and 24 Nov 2026 (read-only); runs and metrics cover the period up to the engine's stop on 19 Nov.

## 1. Summary

**Goal.** Every request the external jobs engine makes to other websites and APIs leaves from a host that isn't the Hostinger VPS. Everything else stays in Hire Adda: the super-admin pages, the engine's switches, the schedules, the review queues and the published jobs.

**The plan, as decided on 24 Nov 2026.**

1. **Plan A, an egress proxy, is approved (3–5 days of work).** The ingest worker stays on the VPS exactly as it is. Its outside requests go through a locked-down forward proxy on the new host, so websites and their security teams only ever see the proxy's IP. Nothing visible changes, jobs keep updating in real time, and the proxy needs no database or Redis.
2. **Section 6 is the fix; Plan A is the second layer.** The eight changes in section 6 stop the behaviour behind the 19 Nov suspension; Plan A changes which IP the remaining requests leave from. If time runs short, section 6 ships first and the proxy follows, never the reverse.
3. **Plan B, a remote fetcher with batches every 2–3 days, is declined.** Section 4 keeps its design for reference only.
4. **Host: Amazon Lightsail in Mumbai, about ₹1,320 a month with GST, with an Akamai Cloud account ready as the standby.** Decided by the owner on 23 Dec 2026, in place of Oracle: a solid paid host that is hard to be suspended from. Its $12 plan has room to spare for our load; only the monthly traffic needs watching (section 3.3). Section 5 has the test that shows why the address must be Indian, the reasons for this host, the hosts compared, and our guard against each thing that gets a server suspended.
5. **No Redis or database on the new host:** the proxy holds no data.
6. **Before Plan A goes live, make the eight changes agreed on 23 Nov (section 6, about 3 days):**
   - at most 20 employer notice emails a day;
   - at most 300 new websites a day;
   - no guessed addresses or plain-HTTP retries;
   - at most 3,000 requests for missing pages a day;
   - a stop that takes effect at once;
   - the crawler's IP on `/bot`;
   - at most 100 name probes per ATS a day;
   - each hour's checks spread across the hour.

   A new IP doing what the old one did on 18–19 Nov would be reported too, and its provider could suspend it.

7. **Also before go-live (agreed 24 Nov):** tests and alerts for every limit, a requests-per-host dashboard panel, written pilot thresholds, and the proxy hardening in section 3.1 (section 7).
8. **Three additions approved by the owner on 23 Dec,** all of them for the day a host asks us to explain a request:
   - our own log of every outside request, because the proxy can't see which page an HTTPS request asked for;
   - that log and the proxy's kept for 180 days, not 14;
   - at most one request a second to any one host.

**Why the update cadence isn't the risk.** Hostinger acted on reports about the VPS's IP. On 19 Nov that IP contacted about 10,000 unrelated websites and asked for 129,830 pages that didn't exist. How often the worker writes to Hire Adda's database is invisible to Hostinger and to the security teams that report abuse. Once the requests leave from another IP, real-time updates add no suspension risk. The engine's own load on the VPS is small: 0.13 cores on average.

## 2. What the engine does today

| Per day                      | Normal (6–16 Nov)               | After ~1M seeds (18 / 19 Nov) |
| ---------------------------- | ------------------------------- | ----------------------------- |
| Runs                         | 4,700–5,150                     | 8,238 / 9,377                 |
| Items fetched                | 1.04–1.10 million               | 1.48 / 1.88 million           |
| Jobs in India, unchanged     | 75,000–83,000                   | 283,000 / 446,000             |
| New / updated / closed jobs  | 145–807 / 1,064–2,994 / 156–355 | 23,840 / 8,084 / 422 (18 Nov) |
| Response data (decompressed) | 20–24 GB                        | 25–26 GB                      |

- **On the wire:** the VPS took in 17.8 GB on 18 Nov and 18.5 GB on 19 Nov, and 3.6–5 GB a day once the engine stopped.
- **Warehouse:** 42,067 active external jobs (311 MB; an average raw payload of 4.5 KB plus a normalised one of 3.2 KB) and 6,414 closed ones.
- **Sources and seeds:** 13 active sources and 3,752 active boards. There are 986,606 discovery seeds, of which 9,987 have been checked; their table is 410 MB.
- **Runs in the week to 19 Nov:** 41,999 fetch runs, 18 discover runs, 90 expiry checks and 90 removals.
- **The ingest worker's resources:** 0.13 cores on average (0.75 at most) and 0.75 GiB of memory (1.27 GiB at most), against limits of 1 core and 2 GiB. Postgres averaged 0.07 cores.

**Code that reaches outside.** Everything goes through one client, [`ingest/http/client.ts`](../../backend/src/ingest/http/client.ts). It uses Node's fetch, keeps pacing, circuits and the robots cache in Redis, and checks for private addresses by looking names up on the VPS ([`safe-host.ts`](../../backend/src/ingest/http/safe-host.ts)). Its callers:

- **The 15 connectors**, which reach the network only through `ctx.http` and never write to the database ([`connectors/types.ts`](../../backend/src/ingest/connectors/types.ts)). Two exceptions touch the database or Redis directly:
  - `connectors/partners.ts` reads known jobs and keeps Redis markers;
  - `connectors/workable.ts` creates discovery seeds and reads boards.
- **Discovery:** `discovery/discover.ts` (website checks, name probes, careers check), `discovery/seed-websites.ts` (Wikipedia lookups) and `runner/discover-run.ts`.
- **Other readers:**
  - `reconcile/liveness.ts` (link checks and the dead-link sample);
  - `pipeline/recheck-rejected.ts`;
  - `connect-ownership.ts` (the "Connect your ATS" checks);
  - `companies/branding.ts` (logos and covers);
  - `government/watch.ts`.
- **The API process,** not the worker, runs two of them: Test connection (`testConnection` in `admin/sources.ts`) and a government watch's Check now (`checkWatch`).

## 3. Plan A: an egress proxy

```
Hire Adda VPS (Hostinger)                     Proxy host (new IP)              The internet
ingest-worker, unchanged:                     Squid forward proxy:
  schedules, switches, pipeline,   --TLS-->     accepts only the VPS's IP  -->   employer sites,
  database, Redis, search index    (auth)       refuses private addresses        ATS APIs, feeds,
backend: Test connection, Check now             logs every connection            government pages
        <------------- responses stream straight back -------------
```

### 3.1 Changes

1. **Proxy host.** Squid, with:
   - TLS to the proxy (`https_port`) and a proxy username and password;
   - a firewall that accepts only the VPS's IP;
   - CONNECT allowed only to port 443, and plain requests only to ports 80 and 443. Port 80 stays only until the 147 active boards with plain-HTTP careers URLs have been tested over HTTPS; if none needs it, the proxy allows port 443 only;
   - every private, loopback, link-local and cloud-metadata range refused after the DNS lookup, including 169.254.0.0/16, where the metadata service sits;
   - IPv6 outbound traffic switched off, or every rule above mirrored for IPv6 (`::1`, `fc00::/7`, `fe80::/10` and the IPv6 metadata address);
   - no headers that reveal the VPS (`forwarded_for delete`, `via off`), so a site never sees the VPS's IP. An HTTPS request is a sealed tunnel the proxy can't add headers to anyway; these settings cover plain-HTTP requests;
   - a log of every connection (time, site, size), kept for 180 days. An HTTPS request is a sealed tunnel, so the proxy sees which site was asked, never which page; the page is in our own request log (section 7, phase 0);
   - a local caching DNS resolver.
2. **The proxy server.** No cloud role is attached, so the metadata service has nothing useful to give, and it is switched off altogether (Lightsail has a setting for that). SSH is by key only, from the VPS and the provider's own console. Security updates install by themselves. The server sends no mail: outbound traffic is limited to web ports and DNS.
3. **`ingest/http/client.ts`.** When `INGEST_EGRESS_PROXY_URL` is set, every request goes through an undici `ProxyAgent` (TLS to the proxy, with credentials). If the proxy can't be reached, the request fails: there is no direct fallback.
4. **`ingest/http/safe-host.ts`.** In proxy mode it keeps its DNS check as well as its syntactic checks, so a private address is refused twice: here and at the proxy. The proxy's check is the deciding one, since it resolves the very name it connects to. With discovery capped, the extra lookups are few (CoreDNS answered 5.3–5.5 million NXDOMAIN a day on 18–19 Nov, against 1.0 million on 16 Nov).
5. **Kubernetes.**
   - The proxy URL goes in a SealedSecret, set on `ingest-worker` and on `backend`. The backend needs it for Test connection and Check now; its other outside calls are unaffected, because only the engine's client uses the proxy.
   - **Required:** narrow the ingest worker's existing NetworkPolicy (`ingest-worker-netpol`, under the namespace's default-deny). Today it allows the internet on ports 80 and 443. It will allow only the proxy and the services the worker itself uses (Sentry, Firebase, R2, Cloudinary for logos and covers, our mail server for the notices, and the IndexNow and Google endpoints), listed by their published IP ranges, since our network plugin (flannel with k3s's policy controller) matches IP ranges only, not DNS names. A service that publishes no ranges can be reached through the proxy too. (Cloudinary and the mail server were missing from this list until 23 Dec; as first written, the rule would have stopped new logos and the notices.) A bug then can't crawl directly; the code's refusal to fall back stays the first guard.
6. **The `/bot` page** lists the proxy's IP, updated if the host ever changes, so a site can confirm a request is ours. `/bot/ips.json` gives the same list to machines, as Common Crawl does for its crawler. Reverse DNS gives the address a name, `crawler.hireadda.in`, for anyone who looks it up. AWS's guidelines suggest it. It's useful, not required: every request already carries the crawler's user agent and contact address. On Lightsail it is a request to AWS, not a setting: a [form](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-configuring-reverse-dns.html) sent from the account's main login, after the name's forward record exists. The form is written for email servers, so we say plainly that this one is for a crawler and sends no mail. If AWS declines, nothing changes.
   - **One fixed IP, never rotating ones.** One is enough: in November the VPS's single address carried about 160,000 requests on a normal day, and Hostinger raised no complaint about traffic at that level. Lightsail attaches one fixed IP to a server and allows five in a Region ([limits](https://docs.aws.amazon.com/general/latest/gr/lightsail.html)). Rotating addresses are how crawlers hide. Sites couldn't check that a request is ours, we couldn't publish the list AWS and Cloudflare ask for, and security teams would see many strange addresses instead of one with a name. A site that slows us down gets fewer requests, and a site that refuses us is left alone.
7. **Outside tests before go-live:** from an outside IP, confirm that the proxy refuses anyone but the VPS, refuses private ranges and the metadata endpoint, and passes no header that reveals the VPS.
8. **Watching the proxy.** Once a minute a check fetches a page of ours through it, and five failures in a row raise an alert. Others warn when 70% of the month's traffic allowance is used, and two weeks before the proxy's TLS certificate runs out.

### 3.2 Control and safety

- **Start, stop and pause stay instant,** because the engine still runs on the VPS. Section 6 item 5 extends the stop to discovery batches already running.
- **A second, independent kill switch.** Stopping Squid, or closing the proxy's firewall, stops every outside request at once, whatever state the engine is in.
- **No rollback; stopping is the rollback.** There's no safe older setup to fall back to: crawling straight from the VPS is what got it suspended, and a third suspension is permanent. If anything goes wrong after the restart, we stop, with either of the two stops above. The pilot thresholds in section 7 decide when.
- **Every destination is on record.** The proxy's log gives the site and time of each connection, and our own request log the page and the answer. For Hostinger's 16:27 UTC report we had neither. (Until 23 Dec this plan counted on the proxy's log alone, which for HTTPS shows no pages.)

### 3.3 Cost, size and limits

**Lightsail's $12 plan is enough.** Checked on 23 Dec 2026 against what the engine sent in November. Only the monthly traffic comes anywhere near a limit.

|                                | What the proxy needs                                                                                   | What the $12 plan gives                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Processor                      | About 25 minutes on a normal day and 50 on the worst, counted cautiously                               | 9.6 hours a day of steady use (2 virtual processors at 20%), with bursts above it |
| Memory                         | About half a gigabyte with the operating system (estimate). Squid keeps no cache                       | 2 GB                                                                              |
| Disk                           | At most 13 GB for 180 days of logs, or about 1.3 GB compressed                                         | 60 GB                                                                             |
| Speed                          | 1.3 Mbps each way on average                                                                           | Over 1,000 Mbps each way, measured on this plan in the US in February 2026        |
| Requests                       | 2 a second on a normal day, 5 in the busiest hour of the worst day. The engine runs at most 16 at once | No limit published                                                                |
| **Traffic a month, both ways** | **0.7–1 TB**                                                                                           | **1.5 TB in Mumbai** (half the allowance elsewhere)                               |

The requests come from our metrics as read on 23 Nov: 159,662 on 16 Nov, a normal day, and 354,584 on 19 Nov, the worst, with 19,182 in its busiest hour.

**Why so little processor time.** The proxy is on all day but mostly waits: it passes sealed data along and never reads it. The crawling itself stays on the VPS, where it uses 0.13 of a processor on average, about three hours a day. On 23 Dec we sent 6,000 requests of November's average size through a test relay on a PC, with a new connection each time: 2.2 thousandths of a second each. The table assumes a server four times slower than that PC.

**Where the traffic figure comes from.** Responses pass through the proxy twice: in from the sites, and out again to the VPS. The VPS took in 17.8 GB on 18 Nov and 18.5 GB on 19 Nov in all, and 3.6–5 GB a day once the engine stopped; the difference, about 14 GB a day, was the crawler's share. That is 0.84 TB a month through the proxy, 56% of the allowance. Days before 17 Nov were somewhat lower. A restart could run a little higher, because the engine will then read every board found on those two days.

**Growth is what to watch.** At the full 300 new websites a day, the new boards would add roughly 0.05–0.2 TB each month. That is an estimate from two days in November. At that pace the spare room lasts from about three months to a year. An alert at 70% of the allowance gives warning. Then, cheapest first:

1. Make the two savings in section 7, item 6: conditional requests, and fewer re-reads of unchanged careers pages.
2. Pay for the extra. Amazon charges $0.13 for each GB sent above the allowance; none of its pages we read mentions slowing or cutting off. At twice November's worst rate that is about $9 more a month.
3. Take the $24 plan, with 2 TB. The setup script builds the new server and the fixed IP moves to it, so only the crawler pauses, for minutes.
4. At three times November's worst rate, Lightsail would cost about $44 a month and Akamai still $12, because Akamai counts only what is sent out and includes 2 TB of it. The standby would then be the better home.

**The $7 plan is too small:** its 1 TB would be 84% used at November's worst rate.

### 3.4 What people would notice

Nothing. Only the crawler's IP changes.

## 4. Plan B: a remote fetcher with batches every 2–3 days

**Declined on 24 Nov 2026.** The design is kept below for reference only.

```
Hire Adda VPS                                      Fetcher host (new IP)
  admin pages, switches, schedules,    --instant-->  control API: engine state, lease,
  pipeline, publishing, search index                 config, orders, Test / Check now
  fetcher-import (every 2-3 days)      --pull----->  sealed batch of results, run status
  Hire Adda always opens the connection              fetcher: connectors, discovery, link
                                                     checks, government watch, logos  --> internet
                                                     Postgres: state and outbox
                                                     Redis: queues, pacing, robots, circuits
```

### 4.1 Rules

- **Hire Adda always opens the connection.** The fetcher never connects to Hire Adda and holds no Hire Adda database or Redis credentials. The VPS opens no new port.
- **Decisions stay in Hire Adda:** what runs when (the dispatcher), what counts as a job, dedupe, review, publishing, closing, search indexing, notices and SEO pings.
- **The fetcher only fetches.** It runs the connectors and the other outside readers, and keeps what it found until Hire Adda collects it.

### 4.2 What moves and what stays

| Moves to the fetcher                                                      | Stays in Hire Adda                                                                |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Connectors' fetch, board listing and connection tests                     | The dispatcher and the schedules: it sends orders instead of queuing runs locally |
| Website checks, name probes, Wikipedia lookups, careers checks            | The pipeline: normalising, dedupe, scope rules, review, publishing                |
| Link checks, the dead-link sample, rejected re-reads                      | Closing by absence, the held-run guard, time-to-live, restoring after a sync      |
| "Connect your ATS" checks, the government watch, logo and cover downloads | OpenSearch, notices to employers (mail), IndexNow and Google pings                |
| robots.txt, pacing, circuits, the crawler identity                        | Every admin page, every switch, the audit trail, analytics                        |

### 4.3 Hire Adda to the fetcher, instant

| Call                             | What it does                                                                                                                                                                 |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUT /v1/engine`                 | Start, pause, resume or stop. On stop, every request in flight is aborted and the queued orders are cancelled within seconds.                                                |
| `POST /v1/lease`                 | Sent every 5 minutes and valid for 30. Without a valid lease the fetcher runs nothing, so it stops within 30 minutes if Hire Adda goes down or the link breaks.              |
| `PUT /v1/config`                 | Sources, boards, operations, policies, the blocklist and credentials, pushed on every change, with a full resync daily.                                                      |
| `POST /v1/orders`, `/cancel`     | The runs, checks and lookups the dispatcher decides are due.                                                                                                                 |
| `GET /v1/orders/:id`, `/result`  | The person lane: Test connection, dry run, Run now, Check now, an admin's link check, "Connect your ATS", a newly connected board's first run. Results come back in minutes. |
| `GET /v1/status`, `GET /metrics` | Live state for the admin pages and the source-health alerts (polled every 10 minutes), and scraping by the VPS's Prometheus.                                                 |

Requests are HMAC-signed (timestamp, body hash, a 5-minute window). They travel over a Cloudflare Tunnel with an Access service token, so the fetcher opens no inbound port. The same setup works if the fetcher runs on a local machine. A few employer feeds need credentials; they go with the config and are kept encrypted on the fetcher.

### 4.4 The fetcher to Hire Adda, every 2–3 days

- **Collecting.** Hire Adda's `fetcher-import` job asks the fetcher to seal a batch, downloads it in gzipped NDJSON parts and applies one part at a time, then acknowledges it. The fetcher deletes only what Hire Adda has acknowledged. A failed import resumes at the last part it applied; every event has an id, so applying one twice is harmless.
- **Change detection on the fetcher.** Without it, a batch would hold about 3 million items.
  1. Jobs outside India are dropped using the pipeline's own check (`locationsInIndia`, [`pipeline/normalise.ts`](../../backend/src/ingest/pipeline/normalise.ts)) and counted in the run's figures.
  2. Each remaining raw item is hashed. An item unchanged since the last batch travels as a "still listed" marker; `RawJob.listedOnly` already exists, and `ItemProcessor.keepListed` keeps those jobs live. A changed or new item travels in full.
  3. For every tracked job, the fetcher counts how many complete runs in a row missed it. Closing by absence then keeps today's timing, instead of waiting one batch per missed run.
- **One run per board.** Each board sends its latest complete run in the window, plus summaries of all its runs for the history and health pages.
- **Other results:** boards found, website-check outcomes, name probes, seed websites, link checks, rejected re-reads, government notice links, logo and cover images, host circuits and blocks.
- **Size.** For three normal days, about 35–60 MB, or 10–20 MB gzipped:
  - about 5,000 full items (around 23 MB);
  - about 42,000 markers (around 3 MB);
  - about 15,000 run summaries (around 5 MB);
  - images.
- **Applying.** Each board's run is replayed through the existing `fetchRun` ([`runner/execute.ts`](../../backend/src/ingest/runner/execute.ts)), with a replay connector that yields the stored items. Normalising, the held-run guard, applying changes, closing by absence and the board updates run unchanged. Only the source of the items changes. The import runs at 04:00 IST, after the 02:00 and 02:30 backups and before the 07:30 one, with a pause between parts.
- **The first batch.** Seed the fetcher's hashes from the raw payloads of the 42,067 live jobs first, so the first batch isn't every job at once.

### 4.5 Does the fetcher need Redis and a database?

**A database, yes.** Between batches it must keep:

- the config Hire Adda pushed;
- its queue of orders;
- per board: ETag and Last-Modified, the hash of every item and the missed-run counts;
- per host: robots rules and circuits;
- the run records;
- the outbox, for up to 3 days plus however long Hire Adda takes to acknowledge it.

That is a few hundred MB at most. Postgres 16 suits it, with its own small Prisma schema; SQLite would also do on one VM.

**Redis, yes on a VM,** because it lets the fetcher reuse the engine's existing code unchanged: BullMQ queues, pacing (`http/pacing.ts`), circuits (`http/circuit.ts`) and the robots cache (`http/robots.ts`). On a serverless host Redis would have to go, with queues and pacing rebuilt on the database.

### 4.6 Changes in Hire Adda

- **`ingest/runner/execute.ts`:** split `fetchRun` into capturing (the fetcher) and processing (Hire Adda), and add the replay connector. `runner/finalize.ts` takes the fetcher's missed-run counts when closing by absence.
- **`ingest/scheduler/dispatcher.ts`:** in remote mode, send orders instead of queuing runs. Run rows carry the order id in a new nullable column, `JobIngestRun.remoteOrderId` (an additive migration). Stuck-run and lost-run housekeeping skips those rows.
- **`ingest/engine.ts`:** push every state change to the fetcher, and send the lease every 5 minutes.
- **Test connection and Check now** (`admin/sources.ts`, `government/watch.ts`) call the person lane.
- **`connectors/partners.ts` and `connectors/workable.ts`:** read known jobs and boards from the fetcher's own state, and report new seeds as events instead of writing them.
- **Housekeeping:** silent-source, SLA and freshness checks read the fetcher's live status. Discovery, link checks, the government watch, the dead-link sample, branding, rejected re-reads and connect checks become order producers. Add `fetcher-import` and `fetcher-lease`.
- **Time-to-live:** the import records when the fetcher saw each job, not when Hire Adda imported it. Every time-to-live must be longer than the batch interval.
- **On the VPS,** `INGEST_FETCH_MODE=remote` makes the engine's HTTP client refuse every request, so nothing can crawl from the VPS by mistake.
- **New code:**
  - `backend/src/fetcher/`, the service, built from the same repo so it shares the connectors and the HTTP client;
  - a `fetcher` image (for arm64 too, if its host is ARM);
  - `infra/fetcher/docker-compose.yml`, with the fetcher, Postgres, Redis and cloudflared.
- **Admin pages:** Overview shows the fetcher's live state, and Runs merges live status into runs that haven't been imported yet. Settings gets the batch interval (2 or 3 days) and the import time.

### 4.7 What people would notice

- **Staleness.** New and updated external jobs appear up to 2–3 days later than today. Closed ones stay listed up to 2–3 days longer.
- **Run history.** Run counts arrive with each batch; in between, the pages show the fetcher's live status.
- **Government notice flags** arrive up to 2–3 days late, against today's target of entering them within one business day. A small daily pull of just these results and of closures would keep both close to today.
- **No change for anything a person waits on.** Test connection, dry runs, Run now, Check now and "Connect your ATS" go through the person lane.

### 4.8 Effort

| Work                                                                                                    | Days                  |
| ------------------------------------------------------------------------------------------------------- | --------------------- |
| Split fetching from processing: capture format, replay connector, missed-run counts, the two connectors | 6–8                   |
| Fetcher service: control API, lease, orders, outbox, change detection, schema, metrics, arm64 image     | 6–8                   |
| Hire Adda side: dispatcher remote mode, control client, import, person lane, live status, housekeeping  | 5–7                   |
| Host, tunnel, secrets, backups, alerts                                                                  | 2–3                   |
| Shadow run, pilot, tuning                                                                               | about a week, elapsed |

## 5. Where to host it

**Decided by the owner on 23 Dec 2026.** The host is **Amazon Lightsail in Mumbai**, on the $12 plan, with an **Akamai Cloud account (formerly Linode) as the standby**. The owner had ruled out Oracle Cloud and asked for a paid host that is solid and hard to be suspended from. Prices and policies were checked on 23 Dec 2026, at ₹93 to the dollar.

**No honest host promises never to suspend.** Every one keeps the right in its terms. Hosts that advertise ignoring complaints end up on blocklists, and employers' sites would then refuse the crawler. What we can do is choose a host that says how it judges a complaint and gives time to answer, remove the usual reasons for a suspension (5.5), and make one harmless if it ever comes: the website stays on its own server, external jobs stay listed, and the standby can be running in about an hour.

### 5.1 Does the host have to be in India?

**Yes. This was tested on 23 Dec 2026, because the plan had only guessed it** ("may refuse foreign addresses"). We opened 236 sites from servers in India and the US, and most of them from Singapore too, and checked the first differences from Germany and the UK.

| Sites                                                      | Tested | Opened only for an Indian address                                                                                                                                                        | Opened only from abroad |
| ---------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Government and public sector                               | 22     | 3: SSC, Indian Railways, DRDO                                                                                                                                                            | 0                       |
| Indian employers, picked at random from our October census | 140    | 9: City Union Bank, Shoppers Stop, RVNL, United India Insurance, Jio Payments Bank, the Rail Wheel Plant, the Modern Coach Factory, the Greater Hyderabad Municipal Corporation, BHAVINI | 0                       |
| Global employers, picked at random                         | 64     | 0                                                                                                                                                                                        | 0                       |
| The big job platforms                                      | 10     | 0                                                                                                                                                                                        | 0                       |

- **A foreign host would lose sites we can read today:** about one Indian employer in 16, and one government site in seven. The VPS is in Mumbai, so the crawler has always had an Indian address.
- **It would gain nothing.** Amazon's complaint desk, rules and price are the same in every country, and we don't need the larger traffic allowance it gives abroad (3.3). Requests to Indian sites would also go abroad and back: Amazon's US servers are about 240 ms from the VPS, its Mumbai ones about 6.
- **No site refused India itself, but some judge the hosting company.** Five of the sites refused one small Indian host's machine while letting an American one in. All five open for Amazon in Mumbai. Four of them refuse Akamai's Mumbai address as well: AIS Glass, Atul, Bharat Petroleum and Mahanadi Coalfields. That is one more reason for Amazon as the host, and a small cost of ever moving to the standby.
- **For most jobs the country makes no difference.** The big job platforms hold 78% of our live external jobs (counted on 24 Nov), and they treat every country alike.
- **What counts is the country an address is listed under, not where the server stands.** One test machine in Mumbai has an address that MaxMind, a location database many websites use, lists as American, and the India-only sites refused it like any foreigner. MaxMind lists all 57 of Amazon's Mumbai ranges as Indian, and all 40 of Akamai's Indian ranges we looked up.
- **So a new address takes a test before it is used:** it must open SSC, Indian Railways, RVNL, City Union Bank and Shoppers Stop. If it can't, we take another. The standby's addresses, in Mumbai and Chennai, already pass.

### 5.2 Why Amazon Lightsail

- **It says in writing how it treats a complaint,** more fully than any other host we checked.
  - It sends a notice and gives 24 hours to answer. More time can be asked for ([abuse notices](https://repost.aws/articles/ARi420OrIGR0y_9pOOker1QQ/abuse-notice-faqs)).
  - It suspends when a customer is "unable or unwilling" to fix the problem, and aims for "the least invasive suspension action possible", on the one resource concerned ([abuse reports](https://repost.aws/articles/ARDaJQbZSdSdKpFjrFMNmgzQ/abuse-reporting-faqs)).
- **It judges a crawler by robots.txt.** A site owner is told to set up robots.txt first, and AWS checks that file before treating the crawler as abusive ([guidance](https://repost.aws/knowledge-center/report-aws-resource-crawling), an older page, still published). Our crawler checks robots.txt before every request and on every redirect, for the job platforms' APIs too.
- **Its rules for automated requests describe our crawler.** Be identifiable, publish your addresses, offer an opt-out, respect robots.txt, and send at most one request a second to a destination ([guidelines](https://repost.aws/articles/ARCz_zlQsaSemhaszZ5--YlA)). Two are left to do: the address goes on the `/bot` page (section 3.1), and four platforms still get two requests a second (section 6).
- **The best-known polite crawler runs there.** Every address [Common Crawl publishes](https://index.commoncrawl.org/ccbot.json) for its crawler is in Amazon's [published ranges](https://ip-ranges.amazonaws.com/ip-ranges.json).
- **The price is flat.** $12 a month for 2 GB of memory, 60 GB of disk and 1.5 TB of traffic in Mumbai ([prices](https://aws.amazon.com/lightsail/pricing/)). That is ₹1,116, or about ₹1,320 with GST. A static IP is included.
- **Nothing else in Amazon fits better.**
  - **EC2,** Amazon's full server service, would cost $43–49 a month for the same work, because it charges for nearly every GB sent. The complaint desk is the same, and so is the promise for one server, 99.5% uptime ([Lightsail](https://aws.amazon.com/lightsail/sla-lightsail-instances-and-block-storage), [EC2](https://aws.amazon.com/compute/sla/)). It adds an outbound firewall, reverse DNS we set ourselves, and moving itself off failed hardware.
  - **Amazon's managed proxy,** part of AWS Network Firewall, starts at about $288 a month before traffic, at US prices ([prices](https://aws.amazon.com/network-firewall/pricing/)).
- **AWS India bills in rupees, with GST.** With your GSTIN on the account the GST can be claimed back. UPI AutoPay or a card pays bills up to ₹15,000 by itself ([payment methods](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/edit-aispl-payment-method.html)).

**Its weak points, and what we do about them:**

- **Account checks and billing.** Most of the AWS suspensions we found customers describing in 2025–26 came from an unfinished identity check or a billing dispute, not from abuse reports. The accounts are set up to avoid both (5.6).
- **Abuse cases are handled by email only.** Paid support plans don't cover them. That is one reason the standby is a host with people on the phone.
- **It doesn't move itself off failed hardware,** as EC2 does. Stopping and starting it from the console does that, and the fixed IP stays. Our own check raises the alert (3.1, item 8). Meanwhile the crawler waits, and the website and the listed jobs carry on.
- **The AI programme plans to use Amazon Bedrock.** The proxy gets an AWS account of its own, with its own login, joined to no other. AWS says it acts on the resource concerned; we found nothing either way about a customer's other accounts.
- **One clause to respect.** Lightsail's terms forbid using it to avoid other AWS services' data fees, and give proxying as the example ([section 51.3](https://aws.amazon.com/service-terms/)). Ours carries traffic for a server outside AWS, so it doesn't apply. Nothing hosted on AWS may ever be sent through it.

### 5.3 The standby: Akamai Cloud

- **An account, not a second running server.** It is opened, checked and paid a little in advance, so it costs almost nothing until it is needed. Opening and verifying an account is the slow part of moving host; the server itself comes from the same setup script.
- **It suits the job.** Mumbai and Chennai; $12 a month for 2 GB and 2 TB outbound, then $0.005 a GB ([prices](https://www.akamai.com/cloud/pricing/cpu)); a free firewall for both directions; reverse DNS we set ourselves; and support by phone or ticket day and night at no extra cost ([support](https://techdocs.akamai.com/cloud-computing/docs/help-and-support)).
- **How it treats a complaint.** By its staff's own posts (2020–2023), it opens a ticket, usually gives 24 hours, then limits the server's network until the ticket is answered, and gives more time when asked. Its policy of 1 August 2026 is less exact: it can act at once, and gives notice "where appropriate". That is why it is second, not first.
- **Hire Adda uses it for nothing else,** so a problem there can't reach anything.
- **It is for a host that fails, never for escaping a complaint.** The cause is fixed first, or the second host gets the same complaint.

### 5.4 The hosts compared

| Host                           | In India, price a month                        | What happens when a complaint comes                                                                                                                           | Verdict                                              |
| ------------------------------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| **Amazon Lightsail**           | Mumbai; $12 flat, 1.5 TB                       | 24 hours to answer, more on request; acts on the one resource; checks robots.txt for crawlers                                                                 | **Chosen**                                           |
| **Akamai Cloud (Linode)**      | Mumbai, Chennai; $12, 2 TB out                 | A ticket, usually 24 hours, then the network is limited; phone support day and night                                                                          | **Standby**                                          |
| Amazon EC2                     | Mumbai; $43–49, mostly traffic at $0.1093 a GB | The same desk as Lightsail. Adds an outbound firewall, self-service reverse DNS and moving itself off failed hardware                                         | No: about four times the price for our traffic (3.3) |
| DigitalOcean                   | Bengaluru                                      | Allows crawling that doesn't impair a site, but promises no notice. In 2019 its automation locked out a paying company                                        | No                                                   |
| Vultr                          | Mumbai, Delhi, Bengaluru                       | Can suspend "at any time, with or without notice", as a December 2026 comparison quotes it. Its own pages refused our reader                                  | No                                                   |
| OVHcloud                       | VPS from ₹420, unlimited traffic               | Can suspend without notice in an emergency, and its automatic scan detection can take a server offline (same comparison). Indian customers report such blocks | No: automatic blocking is the risk we are leaving    |
| Hetzner                        | No Indian region                               | Automatic scan detection locks servers. On 9 Dec 2026 a monitoring company said its machines had been locked for it and not restored                          | No                                                   |
| Contabo                        | Navi Mumbai                                    | 24 hours, then suspension. One customer's new server was suspended over an old complaint about its recycled IP                                                | No                                                   |
| E2E Networks                   | Indian company                                 | "Zero-tolerance policy on abuse", and bans hiding an end user's IP address, which a proxy could be taken for                                                  | No                                                   |
| Google Cloud                   | Mumbai, Delhi                                  | It already runs our resume parsing and push notifications: a complaint could reach them                                                                       | No                                                   |
| Microsoft Azure                | Several Indian regions                         | Customers report whole subscriptions switched off without warning                                                                                             | No                                                   |
| Oracle Cloud Always Free       | Mumbai, Hyderabad; ₹0                          | Chosen on 24 Nov, dropped on 23 Dec 2026 by the owner                                                                                                         | Dropped                                              |
| Rented proxy or "ignore" hosts | Varies                                         | Shared or anonymous addresses, often on blocklists, that we couldn't publish as ours                                                                          | No                                                   |

Ruled out in November, and still: Google Cloud Run (built for short jobs, can't act as a forward proxy), Cloudflare Workers (a rewrite, and complaints would reach the Cloudflare account that serves hireadda.in) and a machine at home (no fixed IP).

### 5.5 What gets a server suspended, and our guard

| Reason                                       | Guard                                                                                                                                                                                                                                                       |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A complaint nobody answers in time           | AWS writes to the account's own email address. That must be a mailbox outside our mail server, which runs on the Hostinger VPS: if the VPS were down, the notice would be lost with it. `abuse@hireadda.in` is the second contact, and two people read both |
| We can't show what the crawler did           | Our own log of every request, and the proxy's log of every connection, kept for 180 days. Complaints can come weeks later, and CERT-In's 2022 directions ask for 180 days of logs. Our central logs last 30 days at most, and hold only counts per site     |
| The crawler looks like a scanner             | The limits in section 6, which hold it at the level nobody complained about                                                                                                                                                                                 |
| A payment fails                              | UPI AutoPay or a card that pays by itself, with a second method saved. The standby is paid in advance                                                                                                                                                       |
| The identity check is unfinished, or undone  | Finished before anything is built. Changing the name or document later starts the check again, so the details stay as they are                                                                                                                              |
| The server is broken into, or becomes public | The hardening in section 3.1, tested from outside                                                                                                                                                                                                           |
| The IP address has a past                    | Before first use, look it up on the blocklists (Spamhaus, AbuseIPDB and those we check for mail). If it is listed, take another                                                                                                                             |

**When a notice comes:**

1. Stop the engine from the Overview page.
2. Find the requests by time and site in the two logs.
3. Answer in the same email thread the same day, and always within 24 hours: who we are, what the crawler does, what happened and what has changed. A ready-made answer is kept in the external jobs runbook.
4. If the site's owner objects, block the site. The `/bot` opt-out does that.
5. Start again only when the cause is fixed.

### 5.6 Setting up the accounts

Only you can do these, because they need your documents and card.

**AWS (the host)**

1. **Sign up with an Indian billing address,** as an account used for nothing else and joined to no other. Use an email address that isn't on our own mail server.
   - **Choose the paid plan, never the free plan.** A free-plan account closes by itself after six months, or as soon as its credit is used up, and the server goes with it ([account plans](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)).
   - Both plans give someone who has never had an AWS account $100 of credit. That would pay for about the first six to eight months of the server. AWS's pages disagree on when it runs out (6 or 12 months) and say nothing about accounts in India, so count it as a bonus.
2. **Finish the identity check first.** AWS India checks every customer before anything can be used. For a person it takes a PAN card; for a business, a PAN card and a certificate of incorporation. A proprietorship has no such certificate, so use the proprietor's PAN, with the name typed exactly as on the card. AWS's page doesn't mention proprietorships, so if the form insists on a certificate, ask AWS Support before going on.
3. **Add your GSTIN** under Tax settings, so the GST can be claimed.
4. **Turn on UPI AutoPay or a card,** and save a second payment method.
5. **Set the operations and security contacts** to `abuse@hireadda.in`, turn on two-step sign-in for the main login, and add a budget alert at ₹2,000 a month.
6. **Create the server:** Lightsail, Mumbai, Ubuntu 24.04, the $12 plan with a public IPv4 address, plus a static IP. The setup script does the rest.
7. **Optional: ask for the reverse DNS name** (3.1, item 6). Only the main login can send that form.

**Akamai Cloud (the standby)**

8. **Open an account, finish its checks, add a card and pay in a small credit.** Create no server; the script is tried there once during phase 1 and the server deleted.

## 6. Before Plan A goes live (agreed 23 Nov 2026)

Before 17 Nov the crawler touched fewer than 300 websites a day, and the whole engine, board syncs included, got 2,018–5,700 missing-page answers a day (6–16 Nov). Hostinger raised no complaint about traffic at that level; its 2 Nov action was about CPU, from a message-queue fault fixed that day. These eight changes are the fix for the 19 Nov suspension: they keep the engine at that level and keep its email from the VPS small. They take about 3 days.

1. **Employer notice emails: at most 20 a day.**
   - When a board is approved, the employer gets a notice from Hire Adda's mail server, on the VPS's IP under either plan.
   - `noticeRecipient` ([`notices/notices.ts:56-70`](../../backend/src/ingest/notices/notices.ts#L56-L70)) picks a super-admin's contact for the board, then the company's published contact, then a guessed `careers@<domain>`.
   - On 30 Oct, 444 went out in ten minutes and 219 bounced. On 18 and 19 Nov, 153 and 87 went out as discovery grew.
   - Today sends are limited to 6 a minute (`INGEST_NOTICES_PER_MINUTE`, [`ingest/workers.ts`](../../backend/src/ingest/workers.ts)), with no daily limit. Spam complaints about the VPS's IP are an abuse risk of their own.
   - **The change:** at most 20 notices per IST day, oldest first, on top of the 6-a-minute limit. The rest wait for the next day.
   - **Why 20:**
     - Before 17 Nov there were 1–16 notices a day.
     - On 18–19 Nov there was about one notice per 60–140 websites checked, so 300 new websites a day should add 2–5.
     - At the 30 Oct bounce rate (219 of 444), 20 a day means about 10 bounces a day at most, against 219 in that one burst.

2. **At most 300 new websites a day.**
   - Settings allow 60,000 website checks a day today (`discoveryWebsitesPerDay`) and 24,000 name probes per ATS (`discoveryNameProbesPerDay`). That is how 18–19 Nov reached about 10,000 sites a day once the seed lists went in.
   - Lower the website checks to 300.
   - The engine's HTTP client also counts every host the engine has never contacted against one daily budget of 300. That covers website checks, newly approved careers-site boards and lookups, so no job can go past it.
   - The budget is a Settings value like the other limits (decided 24 Nov 2026). The super-admin sets limits on purpose, every change is recorded in the audit log, and the alerts in section 7 flag any limit being reached.
3. **No guessed careers-page addresses and no plain-HTTP retries.**
   - Drop the guesses: `/careers`, `/jobs`, `careers.<domain>` and `jobs.<domain>` ([`fingerprint.ts:392-395`](../../backend/src/ingest/discovery/fingerprint.ts#L392-L395)). A careers page is then found only from links on the site.
   - Drop the plain-HTTP retries of sites that fail over HTTPS ([`fingerprint.ts:222-237`](../../backend/src/ingest/discovery/fingerprint.ts#L222-L237)). The retry at the www or bare name over HTTPS stays.
4. **At most 3,000 requests for missing pages a day.**
   - The engine's HTTP client counts discovery's 404 and 410 answers each IST day. At 3,000, discovery waits for the next day, and the Overview says so. An alert fires at 1,500 (decided 24 Nov 2026).
   - Board syncs aren't counted, because a 404 there means a job closed.
   - Why 3,000 and not 1,500: on 6–16 Nov the whole engine got 2,018–5,700 a day, and with name probes kept, discovery alone should run at about 1,000 a day. A 1,500 cap would stop discovery on ordinary days; 19 Nov was 129,830.
5. **A stop that interrupts discovery straight away.**
   - Website checks, name probes and Wikipedia lookups ask the engine switch before each website, and abandon requests in flight. The government watch and the dead-link sample already ask before each page (since 1c73cd07).
   - On 20 Nov the server came back at 01:52 IST with the engine still running. The stop at 01:55 cancelled board syncs at once, but the discovery batches that had resumed ran on: website checks 34 minutes past the stop, name probes 58 minutes.
6. **The crawler's IP on the `/bot` page,** next to the user agent (`HireAddaBot/1.0 (+https://hireadda.in/bot)`) and the opt-out form. A reverse-DNS name is requested from the host (3.1): useful, not required.
7. **At most 100 name probes per ATS a day,** down from 24,000 (Settings: `discoveryNameProbesPerDay`).
   - A probe guesses a company's board name on an ATS's public API, and most guesses get a 404.
   - In the hour after the 20 Nov restart, probes sent about 5,700 requests to the Greenhouse, Ashby and Lever APIs.
   - Kept at 100 rather than zero (decided 24 Nov 2026). In the week before the stop the three vendors answered about 271,000 failed guesses (11,000–14,000 a day each) and never slowed or refused us; 100 names a day is at most 200 requests a day per vendor. Probes have found 542 boards so far, which hold 225 live jobs.
   - Safeguards:
     - failed guesses count toward the 3,000-a-day limit in item 4;
     - a vendor that slows us down (429) or refuses us (403) already stops that batch and opens its host's circuit, and Workable's guesses wait 30 seconds apart;
     - if a vendor ever objects, name probes go to zero in Settings the same day.
8. **Each hour's checks spread across the hour.**
   - The hourly batch (a twenty-fourth of the day's limit) paces its websites evenly instead of checking them all at once. On 19 Nov one batch checked 1,168 websites in 15 minutes.
   - At 300 a day, that is about one website every 5 minutes.

**A ninth, approved on 23 Dec 2026: at most one request a second to any one host.** AWS asks this of anyone sending automated requests to many hosts (section 5.2). The engine already keeps to it, except on four shared job platforms, Greenhouse, Ashby, Personio and Breezy, where it sends two ([`http/pacing.ts`](../../backend/src/ingest/http/pacing.ts)). It is a change to four numbers.

## 7. Phases

The engine stays stopped until phase 0 and phase 1 are complete.

1. **You: the two accounts,** as in section 5.6. The AWS identity check comes first, since nothing can be created before it passes.
2. **Phase 0: code, with the engine stopped (about 3.5 days).**
   - The eight changes in section 6, with the new-host budget as a setting and an alert at 1,500 missing pages.
   - Approved on 23 Dec: one line for every outside request (time, page, answer, size), bundled each day into private storage and kept for 180 days, about 1–2 GB in all. And one request a second at most to any one host.
   - Tests for every limit. The first two: the 301st new host in a day is refused, whichever job asks for it; and a stop issued mid-run leaves no outbound request after it.
   - Alerts: a warning at 80% of any limit, and a page when a limit is hit two days running.
   - A dashboard panel of requests per destination host per hour, with an alert when one host's hourly requests jump well above its usual level (the threshold is set from the pilot's first days). The metric, `job_ingest_http_requests_total{host,code}`, already exists.
3. **Phase 1: the proxy, in parallel with phase 0 (1–2 days).**
   - The proxy and its server as in section 3.1, built by one script in the repo that works on both hosts; proxy mode in the HTTP client with the DNS check kept; and the narrowed NetworkPolicy.
   - Before the new IP is used, look it up on the blocklists and check that it opens the five India-only sites in section 5.1. If it fails either, take another.
   - Run the script once on the standby, test that server from outside, then delete it.
   - Test the 147 boards with plain-HTTP careers URLs over HTTPS, to decide whether port 80 stays open on the proxy.
   - Deploy with the engine still stopped. Confirm through the proxy's log that Test connection goes out via the proxy, and that the VPS makes no direct request.
   - Run the outside tests in section 3.1 item 7.
   - Already done: the port audit (24 Nov 2026). From outside, only SSH, mail and the web answer.
4. **Pilot: one week.** Board syncs, plus discovery at 50 new websites a day and no name probes, against the thresholds below. Any abort reading means a full stop.
5. **Raise the limits** step by step if the thresholds hold: up to 300 new websites a day and 100 name probes per ATS.
6. **Optional, after the pilot: efficiency gains, not fixes.**
   - Conditional requests (`If-None-Match`) for Greenhouse, Lever and Ashby, whose APIs return ETags.
   - Measure how many unchanged pages the careers-site reader still re-reads. It already uses sitemap `lastmod`, and careers-site pages were 102 GB of the roughly 159 GB read in 9–15 Nov.
   - Check whether the highest-volume APIs (Oracle Recruiting, Greenhouse, Workable) can filter jobs by location on their side, so fewer jobs from outside India arrive at all.
   - Apply for Cloudflare's list of verified bots ([policy](https://developers.cloudflare.com/bots/concepts/bot/verified-bots/)). It asks for a public list of the bot's addresses, a page that describes it, robots.txt obeyed and reasonable request rates, all of which we would then have. Each site still decides, but it can tell the crawler is really ours.

**Pilot thresholds** (agreed 24 Nov 2026, written down before the pilot starts):

| Signal              | Pass                  | Abort                          |
| ------------------- | --------------------- | ------------------------------ |
| 404 and 410 answers | under 5% of requests  | over 15%                       |
| 429 answers         | none sustained        | the same host two days running |
| 403 answers         | under 5 hosts         | over 20 hosts                  |
| New hosts a day     | at or under the limit | over the limit at all          |
| Abuse reports       | none                  | any                            |

For comparison, on a normal week (6–16 Nov), 404s were 1.3–3.5% of requests, 1–3 hosts a day answered 403, and one host answered 429, on one day.

## 8. Risks

- **The new provider acts on a report.** The engine then stops, and jobs stay up (they never close because a source isn't syncing). Mitigations: section 6, the guards and the five steps in section 5.5, both logs to answer the report, and the standby account.
- **A misconfigured proxy becomes an open proxy for others.** Mitigations: the IP allowlist, TLS and credentials, tested from outside.
- **A forged request reaching the cloud metadata service.** On a cloud VM, a request routed through the proxy to 169.254.169.254 could reach instance credentials, which wasn't possible on the VPS. Mitigations: no cloud role on the server, the range refused by Squid and tested from outside, and the service switched off.
- **No rollback.** There's no older setup to return to. Stopping is the rollback (section 3.2), and the pilot thresholds decide when.
- **WAFs block cloud ranges more often.** Expect more 403s and challenges from some sites. The circuits already stop at a host's first refusal.
- **A new address won't bring Workday back.** Workday (8% of our live external jobs) has answered the crawler with challenge pages since 16 Nov 2026. On 23 Dec it gave the same answer to servers of nine hosting companies, Amazon and Akamai among them. An ordinary Indian home connection gets it too (54 of 55 requests on 17 Nov, two of three sites on 23 Dec), so it is refusing the kind of program, not the address. The crawler never works around a challenge: it rests and asks again later, and those jobs stay up. The honest way in is Cloudflare's list of verified bots (section 7, item 6).
- **The AWS account is locked over identity or billing.** Mitigations: section 5.6, and the standby.
- **AWS is shared with the AI programme later.** Mitigation: separate accounts (section 5.2). If the owner would rather keep AWS for AI alone, the two hosts can swap places; nothing else in the plan changes.
- **Employer notices.** They go from Hire Adda's mail server, so section 6, item 1 limits them before discovery grows again.

## 9. Decisions

**Decided on 23 Nov 2026:** the eight changes in section 6, including:

- at most 20 employer notices a day;
- at most 3,000 requests for missing pages a day;
- at most 100 name probes per ATS a day;
- each hour's checks spread across the hour.

**Decided on 24 Nov 2026, with the review response:**

- Plan A approved; Plan B declined.
- Section 6 is the fix and Plan A the second layer; if time runs short, section 6 ships first.
- Host: Oracle Always Free on a Pay As You Go account, with a paid VPS in an Indian region as the fallback. **Replaced on 23 Dec 2026, below.**
- Name probes stay at 100 per ATS a day, and the missing-page limit at 3,000, with an alert at 1,500.
- The new-host budget is a Settings value, like every other limit.
- Before go-live:
  - tests and alerts for every limit;
  - the requests-per-host panel, with its alert;
  - the pilot thresholds in section 7;
  - the proxy hardening in section 3.1: IPv6, the metadata service, the outside tests, the narrowed NetworkPolicy and the DNS check kept.
- Reverse DNS: requested from the host; useful, not required.
- Optional after the pilot: conditional requests for Greenhouse, Lever and Ashby; measuring careers-site re-reads; checking for location filters on the API side.
- Outbound mail stays on our own mail server. The notices' `careers@` fallback stays too, limited by the 20-a-day cap.
- Spend: none expected. **Replaced on 23 Dec 2026, below.**

**Decided on 23 Dec 2026 (owner):**

- A paid host, not Oracle.
- Amazon Lightsail in Mumbai as the host: the $12 plan, about ₹1,320 a month with GST.
- An Akamai Cloud account as the standby, with a small credit and no server.
- Our own log of every outside request.
- That log and the proxy's kept for 180 days.
- At most one request a second to any one host.

Nothing in this plan is waiting for a decision.

## 10. What was built (26 Dec 2026)

The engine has stayed STOPPED throughout. It starts again only after the outside tests below, by the owner, for the one-week pilot.

**Phase 0, the code.** All nine changes of section 6 and the request log. The eight limits are Settings values with ceilings far below November's numbers, so production's stored 60,000 website checks and 24,000 name probes no longer count, and the pilot's 50 and 0 apply by themselves.

**Phase 1, the proxy.** `infra/crawler-proxy`: one script for the server, one to create it on Lightsail, one that checks its address, one that tests it, and a guide. In the code, `backend/src/utils/egress-proxy.ts`.

**Where it differs from the text above:**

- **Discovery is spread over the whole day,** not within each hour: every five minutes it takes what is due by the clock (8 in section 6). Nothing is caught up in a burst after a stop.
- **Website checks may use three quarters of the 300 new websites** (225). The rest is for boards, logos and people, so an ordinary day stays under the 80% alert.
- **Guessed domain endings went too:** a dead `acme.in` was also tried at `.com`, `.net` and others. Only Wikipedia is asked now.
- **The worker's outside services** were traced from the code: it doesn't use Sentry. It reaches Google's APIs directly by Google's published ranges, our mail server directly, and R2, Cloudinary and IndexNow through the proxy, because they publish no ranges we could use. BigQuery answers at Google Cloud's addresses, which any customer can rent, so the engine's nightly figures go there by Kafka and the API.
- **The client opens its own tunnel** instead of using undici's `ProxyAgent`, to tell a fault of the proxy from a fault of the site (a site is never blamed for ours), and to count the traffic.
- **The community feed's link previews** leave by the proxy too: they use the crawler's name, and `/bot` says where that name comes from.
- **Employer notices raise no alert at their limit:** 2,557 wait, so they fill every day for months.
- **More than was asked:** the engine can't be started while the proxy doesn't work; External Jobs → Crawler Log finds requests by site and time; the Overview shows the proxy and each limit; a test fails if the worker's network rule is ever widened, or if the proxy's address differs between the rules and `/bot`.
- **The request log lives in `crawler-log/`,** not under `ingest/`, whose files the private bucket deletes after 30 days.

**The server, 27 Dec 2026.** Amazon Lightsail, Mumbai, at 13.234.174.166.

- **On the $7 plan for now** (1 GB, 1 TB a month). AWS refused the new account the $12 one ("your account can not create an instance using this Lightsail plan size"). It is enough for the pilot: at November's worst rate the crawler would use 84% of its traffic. The owner asks AWS to lift the limit; the server then moves up with its address (`infra/crawler-proxy/README.md`, "Take the bigger plan").
- **The address is fit:** all five India-only sites open, and none of five blocklists names it (Spamhaus included, each asked with a control).
- **Tested from outside:** from the VPS it works with our password, and refuses no password, a wrong one, private addresses, the metadata service, other ports and mail; a site is told nothing of the VPS. From anywhere else no port answers. After a restart everything came back by itself. Our own client code, run against it, told each failure rightly.
- **The metadata service is off.**
- **Port 80 stays open on the proxy.** 18 boards have a plain-http address in their settings. Asked once each over https from the new server, seven answered and one refused us; three answer only over plain http (`educomp.com`, `compuageindia.com`, `rubybus.co.in`), and six addresses don't answer anyone, a home connection included. Discovery never uses plain http all the same.

**Left, in order:** deploy with the engine stopped; confirm that Test connection leaves by the proxy and that the VPS asks nobody directly; the pilot (section 7), started by the owner. Then, whenever convenient: the $12 plan; the standby's account, tried once; the name `crawler.hireadda.in`.

## Sources

Checked on 23 Dec 2026 unless marked. AWS's re:Post pages were read through a search index, because the site refuses automated readers.

- **AWS on abuse:** [abuse notice FAQs](https://repost.aws/articles/ARi420OrIGR0y_9pOOker1QQ/abuse-notice-faqs), [abuse reporting FAQs](https://repost.aws/articles/ARDaJQbZSdSdKpFjrFMNmgzQ/abuse-reporting-faqs), [answering a report](https://repost.aws/knowledge-center/aws-abuse-report), [reporting a crawler](https://repost.aws/knowledge-center/report-aws-resource-crawling), [guidelines for scanning](https://repost.aws/articles/ARCz_zlQsaSemhaszZ5--YlA), [Lightsail abuse notices](https://repost.aws/articles/ARjMRraRdSQiqGtSzR2UD9Kg/how-to-respond-and-prevent-lightsail-abuse-notifications), [customer agreement](https://aws.amazon.com/agreement/).
- **Lightsail:** [prices](https://aws.amazon.com/lightsail/pricing/), [traffic allowance and overage](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-data-transfer-allowance.html), [service terms, section 51.3](https://aws.amazon.com/service-terms/), [reverse DNS](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-configuring-reverse-dns.html), [firewall](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-firewall-and-port-mappings-in-amazon-lightsail.html), [metadata setting](https://docs.aws.amazon.com/cli/latest/reference/lightsail/update-instance-metadata-options.html), [processor baseline](https://docs.aws.amazon.com/lightsail/latest/userguide/baseline-cpu-performance.html), [uptime promise](https://aws.amazon.com/lightsail/sla-lightsail-instances-and-block-storage), [moving a fixed IP](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-networking.html), [failed status checks](https://repost.aws/knowledge-center/lightsail-instance-failed-status-check), [a speed test of the $12 plan](https://www.vpsbenchmarks.com/trials/amazon_lightsail_2gb-2cores_private_22Feb2026/network_transfers).
- **EC2:** [uptime promise](https://aws.amazon.com/compute/sla/), [automatic recovery](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-recover.html).
- **AWS India:** [identity check](https://docs.aws.amazon.com/accounts/latest/reference/manage-accounts-india-in-aws-settings.html), [payment methods](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/edit-aispl-payment-method.html), [GST](https://aws.amazon.com/tax-help/india/). EC2 and traffic prices are from AWS's public price list for Mumbai.
- **Reported AWS suspensions:** [during an identity check](https://repost.aws/questions/QUIL_gKn0UQ5yn6ZdUrhvyDA/aws-account-suspended-during-identity-verification-and-production-is-unavailable), [over a bill](https://news.ycombinator.com/item?id=47115221). Customers' own accounts.
- **Akamai Cloud:** [acceptable use policy, 1 August 2026](https://www.akamai.com/legal/acceptable-use-policy), [prices](https://www.akamai.com/cloud/pricing/cpu), [support](https://techdocs.akamai.com/cloud-computing/docs/help-and-support), [firewall](https://techdocs.akamai.com/cloud-computing/docs/cloud-firewall), [paying in advance](https://techdocs.akamai.com/cloud-computing/docs/billing-faqs), staff on abuse tickets ([1](https://www.akamai.com/cloud/community/questions/24133/brute-force-attack-ticket), [2](https://www.akamai.com/cloud/community/questions/19930/need-help-with-restrict-network), [3](https://news.ycombinator.com/item?id=33634111)).
- **Other hosts:** [DigitalOcean's policy](https://www.digitalocean.com/legal/acceptable-use-policy) and its [2019 lock-out](https://www.digitalocean.com/blog/an-update-on-last-weeks-customer-shutdown-incident/); [a comparison of five hosts' rules](https://devtoolpicks.com/blog/vps-abuse-lock-rules-hetzner-digitalocean-vultr-ovh-linode) (14 Dec 2026); [the Hetzner case](https://cloudnews.tech/better-stack-leaves-hetzner-own-cloud-locked-servers/); [Contabo's 24 hours](https://help.contabo.com/support/solutions/articles/103000271238-are-there-any-restrictions-on-the-content-allowed-on-my-server-) and [reviews](https://www.g2.com/products/contabo/reviews); [OVHcloud India reviews](https://www.trustpilot.com/review/ovhcloud.com/location/india); [E2E's policy](https://www.e2enetworks.com/policies/policy-faq); [an Azure subscription switched off](https://learn.microsoft.com/en-us/answers/questions/6056736/azure-subscription-disabled-for-suspicious-activit).
- **Why an Indian address (5.1):** our own tests on 23 Dec 2026, one request to each site, through [Globalping](https://globalping.io) (Amazon's and Akamai's servers) and [check-host.net](https://check-host.net); the country each host publishes for its addresses ([Amazon](https://ip-ranges.amazonaws.com/geo-ip-feed.csv), [Akamai](https://geoip.linode.com/)); and MaxMind's location database, read through [RIPEstat](https://stat.ripe.net).
- **Logs:** [CERT-In Directions, 28 Apr 2022](https://www.cert-in.org.in/PDF/CERT-In_Directions_70B_28.04.2022.pdf).
- **From November:** [Cloud Run pricing](https://cloud.google.com/run/pricing) and [static outbound IP](https://docs.cloud.google.com/run/docs/configuring/static-outbound-ip), [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits), [Compute Engine free tier](https://cloud.google.com/free/docs/compute-getting-started).
