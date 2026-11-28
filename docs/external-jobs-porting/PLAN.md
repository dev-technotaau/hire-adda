# External jobs engine: crawling from a separate IP

Proposal, 23 Nov 2026, updated on 24 Nov 2026 with the decisions from the review response (`REVIEW-RESPONSE.md`). Nothing here is built yet. Production numbers were read on 23 and 24 Nov 2026 (read-only); runs and metrics cover the period up to the engine's stop on 19 Nov.

## 1. Summary

**Goal.** Every request the external jobs engine makes to other websites and APIs leaves from a host that isn't the Hostinger VPS. Everything else stays in Hire Adda: the super-admin pages, the engine's switches, the schedules, the review queues and the published jobs.

**The plan, as decided on 24 Nov 2026.**

1. **Plan A, an egress proxy, is approved (3–5 days of work).** The ingest worker stays on the VPS exactly as it is. Its outside requests go through a locked-down forward proxy on the new host, so websites and their security teams only ever see the proxy's IP. Nothing visible changes, jobs keep updating in real time, and the proxy needs no database or Redis.
2. **Section 6 is the fix; Plan A is the second layer.** The eight changes in section 6 stop the behaviour behind the 19 Nov suspension; Plan A changes which IP the remaining requests leave from. If time runs short, section 6 ships first and the proxy follows, never the reverse.
3. **Plan B, a remote fetcher with batches every 2–3 days, is declined.** Section 4 keeps its design for reference only.
4. **Host: an Oracle Cloud Always Free VM in Mumbai or Hyderabad, on a Pay As You Go account.** The upgrade keeps Oracle from reclaiming the VM as idle, and it still costs ₹0 within the free limits. A paid VPS in an Indian region is the fallback. Cloud Run and Cloudflare Workers don't fit (section 5).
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
backend: Test connection, Check now             logs every request               government pages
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
   - a per-request access log kept for 14 days;
   - a local caching DNS resolver.
2. **The proxy VM.** No cloud role or instance principal is attached, so the metadata service has nothing useful to give, and the metadata service is switched off where Oracle allows it.
3. **`ingest/http/client.ts`.** When `INGEST_EGRESS_PROXY_URL` is set, every request goes through an undici `ProxyAgent` (TLS to the proxy, with credentials). If the proxy can't be reached, the request fails: there is no direct fallback.
4. **`ingest/http/safe-host.ts`.** In proxy mode it keeps its DNS check as well as its syntactic checks, so a private address is refused twice: here and at the proxy. The proxy's check is the deciding one, since it resolves the very name it connects to. With discovery capped, the extra lookups are few (CoreDNS answered 5.3–5.5 million NXDOMAIN a day on 18–19 Nov, against 1.0 million on 16 Nov).
5. **Kubernetes.**
   - The proxy URL goes in a SealedSecret, set on `ingest-worker` and on `backend`. The backend needs it for Test connection and Check now; its other outside calls are unaffected, because only the engine's client uses the proxy.
   - **Required:** narrow the ingest worker's existing NetworkPolicy (`ingest-worker-netpol`, under the namespace's default-deny). Today it allows the internet on ports 80 and 443. It will allow only the proxy and the services the worker itself uses (Sentry, Firebase, R2, the IndexNow and Google endpoints), listed by their published IP ranges, since our network plugin (flannel with k3s's policy controller) matches IP ranges only, not DNS names. A bug then can't crawl directly; the code's refusal to fall back stays the first guard.
6. **The `/bot` page** lists the proxy's IP, updated if the host ever changes, so a site can confirm a request is ours. Reverse DNS (`crawler.hireadda.in`, with a matching forward record) is requested through an Oracle support ticket. It's useful, not required: every request already carries the crawler's user agent and contact address.
7. **Outside tests before go-live:** from an outside IP, confirm that the proxy refuses anyone but the VPS, refuses private ranges and the metadata endpoint, and passes no header that reveals the VPS.

### 3.2 Control and safety

- **Start, stop and pause stay instant,** because the engine still runs on the VPS. Section 6 item 5 extends the stop to discovery batches already running.
- **A second, independent kill switch.** Stopping Squid, or closing the proxy's firewall, stops every outside request at once, whatever state the engine is in.
- **No rollback; stopping is the rollback.** There's no safe older setup to fall back to: crawling straight from the VPS is what got it suspended, and a third suspension is permanent. If anything goes wrong after the restart, we stop, with either of the two stops above. The pilot thresholds in section 7 decide when.
- **The exact destination is on record.** The proxy log names the destination of every request, which this time we couldn't do for Hostinger's 16:27 UTC report.

### 3.3 Cost and limits

Responses pass through the proxy twice: in from the sites, and out again to the VPS. The VPS took in 17.8 GB on 18 Nov and 18.5 GB on 19 Nov in all, and 3.6–5 GB a day once the engine stopped; the difference, about 14 GB a day, was the crawler's share. Through the proxy that is about 14 GB a day each way, or about 420 GB a month at the 18–19 Nov rate; normal days are lower. Oracle's free tier includes 10 TB of outbound transfer a month. A host that bills transfer per GB, such as Google's free e2-micro, would charge for it.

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
  - a `fetcher` image built for arm64 as well, since Oracle's free VMs are ARM;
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

| Option                                                           | Cost                                                                                                             | Fit                                                                                                                                                                       | Fixed IP                                              | Verdict                                                              |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------- |
| **Oracle Cloud Always Free VM** (Ampere A1, Mumbai or Hyderabad) | ₹0 within the limits; 10 TB a month of outbound transfer                                                         | A1 Flex: 4 OCPU and 24 GB in Oracle's docs (one 2026 report says 2 OCPU and 12 GB; either is plenty); runs Squid, or the fetcher with Postgres and Redis                  | Yes, a reserved public IP                             | **Chosen, on Pay As You Go (24 Nov 2026)**                           |
| Local machine                                                    | Electricity                                                                                                      | Docker Desktop or WSL; needs to stay on around the clock; Cloudflare Tunnel                                                                                               | No: a home IP, often shared or changing               | A stopgap or test host only                                          |
| A small VPS elsewhere (not Hostinger)                            | About $4–7 a month                                                                                               | Like Oracle                                                                                                                                                               | Yes                                                   | Fallback, in an Indian region (for example Vultr, Linode or Contabo) |
| Google Compute Engine e2-micro (always free)                     | VM and IP free; outbound transfer past 1 GB a month billed                                                       | 1 GB of memory; only in three US regions                                                                                                                                  | Yes                                                   | Too small, and far from Indian sites                                 |
| Google Cloud Run                                                 | Free for 240,000 vCPU-seconds a month (about 2 vCPU-hours a day); always on, about $45–55 a month (us-central1)  | Built for request handling and short jobs; a paced crawler runs all day; stateless, so the database and Redis live elsewhere; can't act as a forward proxy                | Only through VPC egress and Cloud NAT, which are paid | Not recommended                                                      |
| Cloudflare Workers                                               | Free plan: 10 ms of CPU per request; paid plan from $5 a month, 30 seconds of CPU by default (5 minutes at most) | A rewrite: no BullMQ or Prisma as they are, and per-host pacing would need Durable Objects; abuse reports would go to the same Cloudflare account that serves hireadda.in | No: Cloudflare's addresses                            | Not recommended                                                      |

**Why Oracle.**

- It is free for an always-on VM with enough memory, and the free outbound transfer covers Plan A's relay traffic.
- It has regions in India. That suits Indian sites, some of which (government ones especially) may refuse foreign addresses.
- It is a different provider from both Hostinger and Cloudflare, so a report about the crawler can't touch the VPS or the website's DNS and CDN.

**Conditions.**

- **You create the account and upgrade it to Pay As You Go yourself,** since the card details are yours to enter. Oracle reclaims Always Free VMs it judges idle (95th-percentile CPU under 20% over 7 days, per its docs), and a proxy or fetcher sits well under that. Its reclaim notices say converting the account keeps the VMs. Always Free resources stay free after the upgrade; the upgrade only places a temporary card hold of about $100. Set a budget alert at ₹100.
- **Check the A1 limit and capacity in the console.** A1 capacity is sometimes unavailable in a region, so try both Mumbai and Hyderabad. If none is free, the free tier's two small AMD VMs (1 GB each) also fit a proxy at our volume.
- **Reverse DNS** comes through an Oracle support ticket on the Pay As You Go account; free-tier accounts reportedly can't open one.
- **Keep the whole setup in the repo** (Squid config or the compose file, plus a setup script), so it can move to the paid fallback or a local machine in about an hour.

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
6. **The crawler's IP on the `/bot` page,** next to the user agent (`HireAddaBot/1.0 (+https://hireadda.in/bot)`) and the opt-out form. A reverse-DNS name is requested from Oracle (3.1): useful, not required.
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

## 7. Phases

The engine stays stopped until phase 0 and phase 1 are complete.

1. **You: the Oracle account.** Create it, upgrade it to Pay As You Go, and create the VM: Ubuntu 24.04, A1 with 1 OCPU and 6 GB (or a free AMD VM if no A1 capacity is free), and a reserved IP. Request reverse DNS through a support ticket (optional).
2. **Phase 0: code, with the engine stopped (about 3 days).**
   - The eight changes in section 6, with the new-host budget as a setting and an alert at 1,500 missing pages.
   - Tests for every limit. The first two: the 301st new host in a day is refused, whichever job asks for it; and a stop issued mid-run leaves no outbound request after it.
   - Alerts: a warning at 80% of any limit, and a page when a limit is hit two days running.
   - A dashboard panel of requests per destination host per hour, with an alert when one host's hourly requests jump well above its usual level (the threshold is set from the pilot's first days). The metric, `job_ingest_http_requests_total{host,code}`, already exists.
3. **Phase 1: the proxy, in parallel with phase 0 (1–2 days).**
   - The proxy and its VM as in section 3.1, proxy mode in the HTTP client with the DNS check kept, and the narrowed NetworkPolicy.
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

- **The new provider acts on a report.** The engine then stops, and jobs stay up (they never close because a source isn't syncing). Mitigations: section 6, the per-request log to answer the report, and the setup in the repo to move host quickly.
- **A misconfigured proxy becomes an open proxy for others.** Mitigations: the IP allowlist, TLS and credentials, tested from outside.
- **A forged request reaching the cloud metadata service.** On a cloud VM, a request routed through the proxy to 169.254.169.254 could reach instance credentials, which wasn't possible on the VPS. Mitigations: no cloud role on the VM, the range refused by Squid and tested from outside, and the service switched off where Oracle allows it.
- **No rollback.** There's no older setup to return to. Stopping is the rollback (section 3.2), and the pilot thresholds decide when.
- **WAFs block cloud ranges more often.** Expect more 403s and challenges from some sites. The circuits already stop at a host's first refusal.
- **Oracle's free tier changes.** It changed in 2026, and capacity can run out. The paid fallback is about $4–7 a month.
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
- Host: Oracle Always Free on a Pay As You Go account, with a paid VPS in an Indian region as the fallback.
- Name probes stay at 100 per ATS a day, and the missing-page limit at 3,000, with an alert at 1,500.
- The new-host budget is a Settings value, like every other limit.
- Before go-live:
  - tests and alerts for every limit;
  - the requests-per-host panel, with its alert;
  - the pilot thresholds in section 7;
  - the proxy hardening in section 3.1: IPv6, the metadata service, the outside tests, the narrowed NetworkPolicy and the DNS check kept.
- Reverse DNS: requested from Oracle; useful, not required.
- Optional after the pilot: conditional requests for Greenhouse, Lever and Ashby; measuring careers-site re-reads; checking for location filters on the API side.
- Outbound mail stays on our own mail server. The notices' `careers@` fallback stays too, limited by the 20-a-day cap.
- Spend: none expected. Oracle's free limits cover the proxy, and the upgrade only places a temporary card hold of about $100.

Nothing is left open.

## Sources

- [Cloud Run pricing](https://cloud.google.com/run/pricing): free tier and rates, jobs billed as CPU always allocated.
- [Cloud Run static outbound IP](https://docs.cloud.google.com/run/docs/configuring/static-outbound-ip) and [Cloud NAT pricing](https://cloud.google.com/nat/pricing).
- [Oracle Cloud Free Tier](https://cloud.oracle.com/free) and [Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm): A1 hours, 10 TB outbound, idle reclamation.
- Reported 2026 A1 cut: [fullmetalbrackets.com](https://fullmetalbrackets.com/blog/oci-free-tier-breakdown), [InfoQ](https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/).
- [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits).
- [Compute Engine free tier](https://cloud.google.com/free/docs/compute-getting-started).
- [Oracle: reverse DNS for OCI public IPs](https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/reverse_dns.htm).
- [Contabo: India location](https://contabo.com/en/locations/india/).
