# Scaling plan: steps 1 to 4

**Status (7 Dec 2026, 19:00 UTC):** written 7 Dec 2026. **Steps 1, 3 and 4b are live** since 7 Dec 2026 (commit 6c0150fa), with the owner's changes to step 1: both apps scale to **3** copies, and each copy keeps its current reservation. Sections 3, 5 and 6 say how each did on the server in its first 8 hours. **Steps 2 and 4a are not built** and need your go-ahead (section 10). Two things changed since this plan was written: the website now caches pages itself (section 4), and without step 1's right-sizing the server has less room than section 8 first showed, so step 4a as planned no longer fits at the busiest moment. The re-measurement (section 9) is due around 14 Dec, a week after the changes went live.

**Why:** the site handles about 40 page requests a second today, roughly 10 times its current traffic and about 400 people browsing at once. These four steps raise that ceiling on the same 8-core server, without changing what visitors see.

---

## 1. Where we were (measured 7 Dec 2026, last 7 days, before steps 1, 3 and 4b)

| What                        | 7 Dec 2026                                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Website traffic             | 4.3 requests a second on average (~370,000 a day), 13.7 at the busiest                                                               |
| Server CPU                  | 25% busy on average, 56% at the busiest (8 cores)                                                                                    |
| Memory                      | about 13 GB of 31 GB free                                                                                                            |
| Cost of one website request | ~0.1 s of CPU in total: website 43 ms, API 17 ms per call (1.5 calls), search 11 ms, database 2.5 ms, Redis 1.5 ms, front proxy 5 ms |
| Website and API copies      | 2 each, fixed: autoscaling is set to 2 minimum and 2 maximum                                                                         |
| Pages cached by Cloudflare  | none: every page is `private, no-store` (`cf-cache-status: DYNAMIC`); only static files are cached                                   |
| Sign-in                     | about 6–8 a second across both API copies, each blocking its copy for ~0.3 s                                                         |
| Search                      | 2 nodes on the one server, 1 GB memory and 1.5 cores each; job search is most of the API's work                                      |
| Database                    | 3.1 GB; 10–23 of 100 connections in use                                                                                              |

Reserved on the server then: 5.05 of 7 cores, 19.8 of 27.1 GB (19:00 UTC: 5.3 cores and 20.1 GB; section 8).

---

## 2. The four steps at a glance

| Step                     | What changes                                                                             | Gain                                                                                                                  | Effort                                        | Risk       |
| ------------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ---------- |
| 1. Autoscaling           | Website and API up to 3 copies each, scaling on CPU (the plan said 4 for the website)    | Uses ~3 cores for pages instead of ~2 (4 website copies would have used ~4); the re-measurement gives the new ceiling | Small (manifests)                             | Low        |
| 2. Cloudflare page cache | Public pages served from Cloudflare for everyone, with a fresh security code per visitor | Most page views never reach the server: likely 2–4× the ceiling for visitors and search engines                       | Large (a Cloudflare Worker and an app change) | Medium     |
| 3. Faster sign-in        | Native password hashing off the main thread                                              | Sign-ins stop blocking other requests; 3–4× more sign-ins a second                                                    | Small (code)                                  | Low        |
| 4. Search and database   | More search memory and CPU, a third small search node, a connection pooler               | Search ceiling up ~1.3×; restarts no longer cause search errors; room for many API copies                             | Medium (manifests)                            | Low–medium |

All four together: roughly 3–4 times today's ceiling. That's an estimate; the re-measurement in section 9 replaces it with real numbers.

---

## 3. Step 1: let the website and API scale out

**Live since 7 Dec 2026 (6c0150fa), as the owner chose:** both apps 2 to 3 copies, CPU-only at 700m, scale up one copy a minute, and the `NodeCPUSustained` alert. Reservations were **not** changed: each copy keeps 500m CPU and 2 GB. With what else the server now reserves, both apps at 3 copies reserve 6.3 of 7 cores and 24.1 of 27.1 GB (section 8). A deploy at that size may wait a moment for one new pod's room, and the rollout carries on by itself. The right-sizing table below wasn't applied. **First 8 hours (to 19:00 UTC):** neither app needed a third copy (about 0.1 core per copy against the 700m trigger; the server peaked at 38% CPU), and `NodeCPUSustained` stayed quiet.

**Why.** Node.js runs a page's JavaScript on one thread, so each copy uses about one core. Two website copies use about 2 of the 8 cores, however busy the site gets. Autoscaling exists but is pinned at 2 and 2 (`infra/k8s/apps/*/hpa.yaml`), left from the 16 GB server.

**Changes:**

- Website (`frontend-hpa`): minimum 2, maximum 4. API (`backend-hpa`): minimum 2, maximum 3. The website gets more because it costs more per request (43 ms against about 26 ms of API time per page).
- Scale on CPU only, as an absolute value: add a copy when the average passes **700m** per pod. Node.js memory doesn't fall after scaling out, so a memory target kept the autoscaler stuck at its maximum before.
- Scale up by one copy a minute; scale down as today (one copy every 5 minutes).
- Right-size what each copy reserves, from what they use (limits stay as they are):

  |         | Uses       | Memory reserved   | CPU reserved    |
  | ------- | ---------- | ----------------- | --------------- |
  | Website | ~0.6 GB    | 2 GB → **1 GB**   | 500m → **300m** |
  | API     | 1.0–1.2 GB | 2 GB → **1.5 GB** | 500m → **300m** |

- New alert `NodeCPUSustained`: server CPU above 70% for 30 minutes. Hostinger throttles a server that runs hot for hours (it did on 2 Nov 2026), and today's only CPU alert waits for 85%.

**Already in place:** Argo CD ignores replica counts on the Rollouts. Live updates (Socket.IO) go through Redis. Background workers run on one elected leader, so extra API copies only serve requests. Canary deploys add one pod at a time. Database connections at 3 API copies stay under 50 of 100.

**Verify:** the autoscalers show CPU targets and scale out under load. Pods start within the budget (section 8).

**Undo:** revert the commit; Argo CD restores 2 and 2.

---

## 4. Step 2: serve public pages from Cloudflare's cache

**Not built:** it needs your go-ahead (section 10).

**Why Cloudflare doesn't cache pages today.** `src/proxy.ts` makes a fresh security code (CSP nonce) for every request, and the root layout reads it. Next.js therefore renders every page per visit and marks it `private, no-store`. Otherwise a public page's HTML is the same for every visitor: no public page reads cookies on the server, and no page response sets a cookie.

**Since 7 Dec 2026 the website caches pages itself** (the page cache from `docs/ingress-replacement/PLAN.md` Phase 2, `frontend/src/lib/page-cache`). Each website copy keeps public pages in memory and gives every answer its own fresh nonce, so a cached page skips rendering; the `x-page-cache` response header says HIT or MISS. Every request still reaches the server, and Cloudflare still passes pages through (`cf-cache-status: DYNAMIC`, checked 7 Dec, 19:00 UTC). What step 2 adds now: most page views stop reaching the server at all, and pages come from Cloudflare's servers in India.

**Options:**

|                                   | How                                                                                                      | Security                             | Verdict                                                               |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------- |
| **A. Cloudflare Worker**          | The Worker caches each page and gives every response its own fresh nonce                                 | Same as today                        | **Recommended**                                                       |
| B. Cache on our own server        | Planned in ingress-nginx, which is gone; built inside the website instead, live since 7 Dec 2026 (above) | Same as today                        | **Live**: saves rendering, but every request still reaches the server |
| C. Drop the nonce on public pages | Next.js can then cache pages itself                                                                      | Weaker: an injected script would run | Not recommended                                                       |

**How option A works:**

1. A Cloudflare Worker sits on the public page routes only: `/`, `/jobs*`, `/companies*`, `/community*`, the city and role pages, and the static marketing pages.
2. It asks the website with a secret header. With that header, `proxy.ts` renders the page with a fixed placeholder in place of the nonce. Without the header, everything works exactly as today. (This placeholder render exists since 7 Dec: the page cache fills pages with `x-page-cache-fill`, a digest of `BFF_SECRET`. Envoy strips that header from outside requests, so the Worker needs its own way in, settled when step 2 is built.)
3. The Worker stores that page in Cloudflare's cache for a set time.
4. For every visitor, it replaces each copy of the placeholder with a new random nonce, in the HTML (attributes and the page data) and in the `Content-Security-Policy` header. So every visitor still gets a unique nonce, as today.

**What is cached, and for how long:**

| Pages                                    | Kept for                            |
| ---------------------------------------- | ----------------------------------- |
| Job lists, city, role and category pages | 2–5 minutes                         |
| Job pages                                | 5–10 minutes                        |
| Company pages                            | 10–30 minutes                       |
| Static pages (about, pricing, help)      | 1 hour                              |
| Community feed                           | 1–2 minutes (once it's switched on) |

**Never cached:** `/api/*`, `/auth/*`, `/portal*`, `/go/*`, every dashboard (`/candidate`, `/employer`, `/vendor`, `/admin`, `/super-admin`), Next.js data requests (`_rsc` / `RSC: 1`), any response with `Set-Cookie`, and anything that isn't a 200.

**Cache key:** the full address, minus tracking parameters (`utm_*`, `gclid`, `fbclid`), so a shared link doesn't miss the cache.

**Trade-off:** a page can be up to its time-out old. For example, a job closed a minute ago can still show as open on its page for a few minutes, though applying through it still checks the live job. Later we could clear a page's copy when it changes (Cloudflare's purge-by-address API).

**Gain.** Search engines and visitors who aren't signed in are most of today's traffic, and they revisit the same pages. A 50–80% hit rate on popular pages is likely; rare filter combinations will mostly miss. Pages also load faster: they come from Cloudflare's servers in India.

**Build:**

- `infra/cloudflare/edge-cache/`: the Worker in TypeScript with its config and tests.
- The `proxy.ts` placeholder mode: it exists (the page cache's fill request, guarded by a digest of `BFF_SECRET`). What's left is a way for the Worker to ask for it through Envoy, plus tests.
- Rollout on a test hostname first, then the homepage and `/jobs`, then job pages, then the rest.

**Cost:** Workers Paid, $5 a month, which includes 10 million requests. Page traffic needs more than the free 100,000 a day.

---

## 5. Step 3: faster password checks at sign-in

**Live since 7 Dec 2026 (6c0150fa):** `backend/src/utils/password.ts` with `@node-rs/bcrypt` 2.0.0, and `bcryptjs` kept as an automatic fallback. Checked before and after: every kind of stored hash checks the same with both libraries, both ways, including `$2a$`/`$2y$` hashes, the 72-byte rule, Unicode, empty and NUL passwords, and malformed hashes (which return no). A check at cost 12 takes 206 ms instead of 298, and four run at once in 222 ms.

**Why.** Passwords are checked with `bcryptjs`, a pure-JavaScript library, at cost 12. Each check takes ~0.3 s on the API's main thread, and every other request on that copy waits meanwhile.

**Change:**

- Switch to **`@node-rs/bcrypt`**. It's a native library with ready-made builds for the Debian-based API image and Windows. It hashes in Node's thread pool, off the main thread.
- One helper, `backend/src/utils/password.ts` (`hashPassword`, `verifyPassword`), used by the ~20 places that hash or check passwords: auth, passport, MFA, re-auth, super-admin, company claims.
- The cost stays 12. **Every existing password keeps working** (same `$2a`/`$2b` format), so nobody has to reset anything.
- A test proves that hashes made by the old library check with the new one, and the other way round.

**Gain:** sign-ins stop slowing everyone else down. Each check is ~3–4× faster and up to 4 run at once per copy.

**Approved** and added on 7 Dec 2026. By 19:00 UTC both API copies were using the native library, with no fallback to `bcryptjs` since they started.

**Undo:** revert. Both libraries read the same hashes.

---

## 6. Step 4: search capacity, a third search node, a database pooler

### 4a. Search (OpenSearch)

**Not built:** it needs your go-ahead (section 10). As planned it adds 2 GB of reservations, which no longer fits at the busiest moment (section 8).

**Why.** Search is the first part to run out: 2 nodes with a 1 GB heap and a 1.5-core cap each. Restarting `opensearch-0` leaves the cluster without a manager, which caused ~36 s of search errors each time.

**Changes:**

- Each data node: heap 1 GB → **1.5 GB**, memory reserved 2 GB → **2.5 GB** (limit 3 → 3.5 GB), CPU cap 1.5 → **2** cores.
- A **third, small node** that only votes and manages the cluster, holding no data: heap 512 MB, about 1 GB of memory, a separate small StatefulSet. Either data node can then restart without search errors. It finds the cluster through the existing seed list, so the data nodes don't restart for it.
- A third _data_ node can come later, when indices reach millions of documents. It would need more server memory than is spare today.

**Order:** add the manager node first and check it has joined (3 voters). Then raise the data nodes one at a time, `opensearch-1` first.

### 4b. Database connection pooler (PgBouncer)

**Why.** Each API copy opens up to 10 database connections, out of 100 in total. Fine for 3 copies; with more copies or a second server, connections run out before the database itself does.

**Live since 7 Dec 2026 (6c0150fa)**, switched on at the owner's request. By 19:00 UTC both API copies and the worker were using it, with no fallback to direct connections since it went live:

- `infra/k8s/apps/pgbouncer`: 2 copies of PgBouncer 1.26.1 in transaction mode, at most 20 database connections each (40 in all), with a metrics exporter. No new secret: it logs in with the existing Postgres password.
- The switch, `DATABASE_POOLER_HOST: 'pgbouncer:6432'` in the backend ConfigMap, used by the API and the worker. Each process checks PgBouncer before using it, including that every query still has its 30-second limit. If PgBouncer stops answering, the process goes back to the database directly by itself and checks again later (`backend/src/config/db-pooler.ts`). Deleting the line switches it off.
- Network rules: PgBouncer accepts only the API and the worker, and reaches only Postgres.
- Alerts: PgBouncer down, queries waiting for a connection, and a process stuck on its direct fallback.
- Checked in the code: no session-level locks (the 14 advisory locks are all per transaction), no LISTEN/NOTIFY, no session settings. Migrations, backups and the exporter keep connecting directly.

**Changed from the plan:**

- Postgres memory is unchanged: raising it restarts the database, and the pooler doesn't need it.
- The API and the worker keep their direct access to Postgres: it is their fallback, and migrations use it.

---

## 7. What's not changing

- What visitors see. The security level stays the same; the cache keeps a fresh nonce per visitor.
- The database, Redis and Kafka setups, apart from the pooler (Postgres memory stayed as it was).
- Crawling and discovery: still never scaled up on this server (Hostinger suspension risk).

---

## 8. Resource budget

Reserved resources on the server (7 cores and 27.1 GB available to pods). The table first written here counted on step 1's right-sizing (−0.8 cores, −3.0 GB), which the owner chose not to apply. Since 7 Dec the server also reserves PgBouncer, a second copy of our nginx, and Envoy with its firewall in place of ingress-nginx. So this is what it reserves at 19:00 UTC on 7 Dec 2026, and what that becomes:

|                                                           | CPU reserved    | Memory reserved                 |
| --------------------------------------------------------- | --------------- | ------------------------------- |
| 7 Dec 2026, both apps at 2 copies                         | 5.3 cores (76%) | 20.1 GB (74%)                   |
| Both apps at their maximum, 3 copies (500m and 2 GB each) | 6.3 cores (90%) | 24.1 GB (89%)                   |
| One extra pod during a deploy                             | 6.8 cores (97%) | 26.1 GB (96%)                   |
| Step 4a as planned (+0.1 cores, +2.0 GB)                  | 6.9 cores (99%) | **28.1 GB (104%): doesn't fit** |

Today's reservations fit, close to the server's limit: a deploy that starts while both apps are at 3 copies may wait for room, and if both apps deploy at once then, the second extra pod waits until room frees up. Step 4a needs room first: step 1's right-sizing (−3.0 GB), or less for 4a. The manager node alone (+1.0 GB) would come to exactly 27.1 GB at the busiest moment. Growth past this needs a second server: the database and search would move first.

---

## 9. Order, and how we'll know it worked

1. **Steps 1 and 3** together: live since 7 Dec 2026, with step 4b.
2. **Step 4a**, during a quiet hour, once there is room for it (section 8).
3. **Step 4b**: live since 7 Dec 2026, with steps 1 and 3 (the owner's call).
4. **Step 2**, the largest: test hostname first, then section by section.

After each step:

- Re-run the same 7-day measurement (CPU per request, peak load, latency) and compare with section 1. For steps 1, 3 and 4b it's due around 14 Dec 2026.
- For step 2, check Cloudflare's cache hit rate for pages.
- Optional: a load test against a staging copy, never production.

---

## 10. What I need from you

- **Step 2:**
  - choose option A;
  - start Cloudflare Workers Paid ($5 a month);
  - deploy the Worker with one command, or create a scoped API token so CI can deploy it.
- **Step 4a:** confirm the small manager-only node (a third data node later), and how to make room for it: step 1's right-sizing, or a smaller 4a (section 8).
- No `kubectl` or `helm` commands should be needed: Argo CD applies everything from git.
