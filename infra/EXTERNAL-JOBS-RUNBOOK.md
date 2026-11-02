# External jobs engine — runbook

How to switch on, run and look after the external jobs engine: jobs read from employers' careers sites and applicant tracking systems, partner feeds, the push API and official notices, and shown on Hire Adda with the employer's apply link. Design and rules: `external-jobs-free-routes-scope.md`. The console is **Super Admin → External Jobs**.

## What runs where

| Part                                       | Where                                                           | What it does                                                                                                                                                                |
| ------------------------------------------ | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API (`backend` Rollout)                    | `hire-adda` namespace                                           | Public routes (`/go/job/{id}`, "Report this job", `/bot` opt-out, notice links, "Applied elsewhere"), the console API, the push API (`/api/v1/partner`), "Connect your ATS" |
| Ingest worker (`ingest-worker` Deployment) | `hire-adda` namespace, same image, `node dist/ingest-worker.js` | Every engine queue: dispatch, fetch, process, reconcile, liveness checks, employer notices, housekeeping. One replica; metrics and `/healthz` on port 9464                  |
| Search                                     | OpenSearch                                                      | Fed only by the live search sync (database triggers → `SearchSyncQueue`). The engine never writes to the index                                                              |

The worker waits for its migration (`20261022120000_external_jobs`) before it starts, so a deploy that rolls the image before CD's migration finishes is harmless.

Every run starts on the `ingest-sync` queue (4 slots, `INGEST_SYNC_CONCURRENCY`). A run whose board's last run took 5 minutes or more moves to `ingest-sync-slow` (3 slots, `INGEST_SLOW_SYNC_CONCURRENCY`), as does the first run of a board whose connector reads job by job. There one source may hold 2 slots, so no source can hold up the others, whichever it is, and nothing needs setting per source (`ingest/scheduler/lanes.ts`). A long run someone is waiting for (Run now on up to 3 boards, a re-run, a dry run) goes to `ingest-sync-person` instead (3 slots, `INGEST_PERSON_SYNC_CONCURRENCY`). The schedule and bulk actions never use it, so such a run starts at once unless people already have 3 long runs going. Run now on more boards than that goes ahead of the schedule in the shared queues. Run now on a board whose scheduled run is still queued makes that run theirs in the same way. Employer notices go out at `INGEST_NOTICES_PER_MINUTE` (6), so a batch approval spreads over time.

## Listed until the employer opts out (owner decision, 23 Oct 2026)

An external job and its company work like an employer's own on Hire Adda until the employer opts out:

- **Jobs are indexed when published**, if they pass the quality gate (enough description, not snippet-only, quality score, scam score under 30, company resolved), within each source's and the global daily quota of new indexable pages. They go in the sitemaps and to IndexNow, and pages with JobPosting markup to Google's Indexing API. Jobs over the quota wait for the next day's promotion.
- **JobPosting markup needs the full description.** A public-careers-API job shows a snippet until counsel allows full text (Settings → `publicApiFullText`) or the employer consents, so it is indexed without markup.
- **Unclaimed company pages** are indexed and listed in the directory, the sitemaps and the featured companies (after employers on Hire Adda, unless the homepage mode is mixed). Reviews are on, as on any company page (Settings → Reviews on unclaimed company pages).
- **Boards go live when approved.** A public-API board's employer is sent the notice once its first job is live, linking to the Jobs tab of its company page (listed now; opt out or consent with one click). A board that lists nothing, for want of India jobs, sends none, and a board that posts for other employers gets no company of its own. A route or source can still set a notice period (policy → Boards) to wait first.
- **Workday, Oracle Recruiting Cloud and Recruitee boards too** (owner decision D30, 28 Oct 2026): their sources run under the public careers API terms, so an approved board goes live with the same notice once its first job is live, and consent unlocks the full descriptions. Workday still needs counsel's clearance on its source (`counselClearanceRef` in the source's config). A Workday run reads the site's whole sitemap and uses the location in each job's URL: it reads the pages of jobs in India, one or two pages of each unclear place to learn its country (remembered for the calendar month), and the pages of jobs with no one place ("Remote"), up to 1,000 pages a run. The employer's name comes from the board, so check a board's display name before its source goes live. JazzHR waits for the employer to connect its ATS, because its API needs the employer's own key. Recruitee's public API needs a key from 10 Feb 2027 (scope §9.4); from then its unconnected boards fail their runs. To make one of these sources consent-first again, set its legal basis to Employer consent (Sources → source → Licence).
- **Employers' own careers sites too** (owner decision D31, 28 Oct 2026): "Company careers sites" has one board per site, listed by default the same way.
  - **Found by discovery:** when a seed employer's careers page links to no ATS, discovery reads the site's sitemap (its robots.txt Sitemap lines, else `/sitemap.xml`) and opens a few job pages. If they carry JobPosting markup, the site becomes a candidate board, with its sitemaps, its job-page pattern and what discovery saw (job pages, India jobs) on the board.
  - **When:** the hourly website checks (Settings → Website checks a day; needs the code master on and the engine `RUNNING`), or **Run → Discover** on the source for the next 50 seeds at once. That run also files any ATS boards it finds under their own sources.
  - **By hand:** the source's Boards tab → Add board: the site's domain, and optionally its sitemap and job-page pattern.
  - **Approving a site** stands in for D21's per-site terms review: look at the site before you approve. Robots.txt is still checked on every request.
  - A job closes when its own page says so (404, markup gone, `validThrough` passed), never just because it left the sitemap.
  - An employer that connects its careers site ("Connect your ATS" → My careers site) consents its board.
  - Setting the source's legal basis to Employer consent makes it consent-first, as for Workday: approving a site sends no notice, and only sites with consent run.
- **Consent given by email or phone:** Employer Notices → the board's green shield (**Record consent**), with the reason and any evidence. It is logged as a manual opt-in under your name.
- **An opt-out** (notice link, `/bot`, a request a super-admin actions) purges the employer's jobs, stops reading its other boards unless it connected them itself, hides its unclaimed company page and deletes that page's logo and cover (it 404s and leaves search engines), and blocks its domain, or its name when it has none, across every source.
- **Consent** shows the full descriptions with JobPosting markup (the ingest worker updates the live jobs).
- **Logos and covers** (owner decisions, 29 Oct and 1 Nov 2026; `backend/src/ingest/companies/branding.ts`, `website-logo.ts`): an unclaimed company gets the employer's own logo, as its careers stack or its own website publishes it, and a cover drawn from that logo's colours.
  - **Where the logo comes from:** the job's own data (careers sites' JSON-LD, partner and employer feeds), Workable's account API, or the JobPosting JSON-LD on the job's page (`hiringOrganization.logo`: Greenhouse, Lever, Ashby, Breezy and most others). The same data fills in a missing website.
  - **When the careers stack has none, the employer's own website:** first the logo the home page declares for search engines (schema.org) or shows in its header, linking home; then the logo the careers site names (`og:image`: Workday's `{site}/assets/logo`); then the site's big icons, any other image naming itself the company's logo, and small icons as a last resort. The home page is tried on https, with and without www, then the website the careers stack names, then a careers site on the employer's own host (`about.puma.com`). Only image references are read, no text and no job data (D25 stands; D32).
  - **Each image is tried out first,** under its own name on Cloudinary (`{companyId}-logo-trial`, deleted straight after), so a logo in place is never touched by a bad one. It must be big enough and show on white. A white logo drawn for a dark header waits for anything better, then goes on a dark tile (`tile: dark`).
  - **A name check guards against a wrong domain:** the site's domain or the name its page gives itself must match the company, or nothing is taken from it.
  - **Only where the source allows logos:** the policy's **Allow re-hosting the logo** (on by default for public ATS, careers-site and partner sources; off for aggregators) and the field policy's logo; the website step sits behind the same gate. Robots.txt and the safe-host rule apply to every request, and a challenge page is never worked around (rule L1).
  - **Re-hosted on Cloudinary** (`hire_adda/companies/external/{companyId}-logo|-cover`): converted to PNG (SVG included), with padded square sizes in `logoVariants`. The cover is generated, never copied: a gradient in the logo's colours, or by the company name when there is no logo.
  - **When:** as the company is created (the record that created it), then the hourly `company-branding` housekeeping (25 a run; needs the code master on and the engine `RUNNING`): companies never branded, companies without a logo never looked up on their website (`websiteCheck` in `externalBranding`: how the ones from before 1 Nov get theirs, 5 hours for 125), found logos again monthly, misses weekly. A logo already in place isn't looked up on the website again unless someone presses **Fetch again**.
  - **Provenance** for takedowns: Companies → company → **Logo and cover** shows where the logo was found and the employer's original image, and how the last look at the employer's website went. There you can **Fetch again**, **Upload** a logo or cover, or **Remove** either; upkeep leaves anything removed or uploaded alone until you fetch again.
  - **It can't always succeed.** A site can refuse crawlers (robots.txt on its images, a challenge page), have no website on record, or offer only a 16 px icon. Those stay without a logo, keep the cover drawn from the company's name, and are looked up again weekly; **Upload** covers them by hand.
  - **A logo looks wrong?** Check **Employer's image** on the company's page. If the website gave someone else's picture, **Upload** the right one or **Remove** it: upkeep then leaves it alone. A wrong domain on the company is the likelier cause when a whole site's logo is wrong: correct the website, then **Fetch again**.
  - Claimed and native companies are never touched. **An opt-out clears both images** and deletes them from Cloudinary.

What stays limited: external jobs rank below native ones (weight 0.6, native boost), they reach candidates through daily digests only, public-API jobs never go to Cloud Talent or partners' webhooks, and aggregators stay out of search engines and feeds unless their publisher agreement allows them (the source's policy).

## Switches, from the biggest to the smallest

1. **Code master**: Remote Config `enableJobIngestion` (off by default). Off: nothing runs, not even dry runs.
2. **The worker**: `kubectl -n hire-adda scale deploy/ingest-worker --replicas=0` stops everything (no alert fires for a deliberate scale to zero).
3. **Engine state** (Overview): `STOPPED` (the default: runs in progress are cancelled, only dry runs and connection tests go), `PAUSED` (nothing new starts on a schedule; runs a person starts still go), `RUNNING`.
4. **Counsel cleared** (Settings): until it is recorded, nothing goes live (records wait with reason `COUNSEL_GATE`). Dry runs work.
5. **Hide all external jobs** (Overview): soft-hides every live external job at once. Reversible; their pages stay up with a "Temporarily unavailable" notice.
6. **Go-live share** (Settings, `publishSharePct`): the share of eligible records published, by a stable hash. Starts at **10%**. Lowering it hides the records that fall outside it (the page asks first).
7. **Caps**: global (`globalMaxActive`, 25,000), per city and category (Settings), per source and per board (Sources → source → Caps).
8. **Pause** a route, a source or a board from its page. Live jobs stay until the staleness fuse soft-hides them.

## Go-live checklist (once)

- [ ] **Deploy.** CD applied the migration before the image. `kubectl -n hire-adda get deploy ingest-worker` shows 1/1 ready, and its log says `Ingest worker started: … workers`.
- [ ] **Census employers.** On its first start the worker imports the census list as discovery seeds, once: its log says `Census employers imported as discovery seeds (2026-10-22): … added`, and Boards → Discovery seeds shows them with origin `census` (see Board discovery). It also files the census's boards for review: `Census boards filed for review (2026-10-22): … added`.
- [x] **Grafana dashboard** (created 24 Oct 2026; "Hire Adda — External Jobs" in Grafana's Hire Adda folder). CD doesn't apply dashboards, only Ansible's post-install does, so to recreate or update it by hand:
  ```bash
  cd /root/hire_adda/infra/k8s/monitoring/grafana-dashboards   # synced by CD
  sudo k3s kubectl create configmap tb-dashboard-external-jobs -n monitoring \
    --from-file=external-jobs.json --dry-run=client -o yaml | sudo k3s kubectl apply -f -
  sudo k3s kubectl label configmap tb-dashboard-external-jobs -n monitoring \
    grafana_dashboard="1" --overwrite
  # The folder is an annotation: a label value can't contain a space
  sudo k3s kubectl annotate configmap tb-dashboard-external-jobs -n monitoring \
    grafana_folder="Hire Adda" --overwrite
  ```
- [x] **Mail aliases** (added 23 Oct 2026). `takedown@hireadda.in` (takedowns, 3-hour SLA) and `bot@hireadda.in` (the crawler's `From` address) reach the polled system inbox, `support@hireadda.in`. `infra/mail/setup.sh` creates them on a rebuild. To re-add them by hand:
  ```bash
  sudo docker exec hireadda_mailserver setup alias add takedown@hireadda.in support@hireadda.in
  sudo docker exec hireadda_mailserver setup alias add bot@hireadda.in support@hireadda.in
  ```
  docker-mailserver applies an alias change with graceful Postfix/Dovecot reloads; nothing restarts.
- [ ] **Turnstile** keys are set (`NEXT_PUBLIC_TURNSTILE_SITE_KEY` for the frontend build, `CF_TURNSTILE_SECRET_KEY` for the backend). In production the `/bot` form and guests' job reports need them.
- [ ] **Remote Config:** `enableJobIngestion` on.
- [ ] **Notice template:** Employer Notices → Template. Read it, then mark the version counsel-approved. Until then, notices wait; approved boards are listed all the same, so approve the template before the first board. A notice also waits for its board's first live job, and Employer Notices shows it as Pending until then.
- [ ] **Counsel clearance:** Settings → record the counsel reference.
- [ ] **Dry run every source** (Sources → source → Dry run). Check the sample jobs, the mapping coverage, the rejection reasons and what would close. Fix mappings in Rules.
- [ ] **Activate** the sources. New ones publish `REVIEW_FIRST` by default. Sources → **Dry run & activate** does both for every draft source: it activates those whose dry run passed, dry-runs the others that can run (each is activated when its dry run passes, within a day), and lists what the rest need first (a clearance, credentials, boards). Paused and hidden sources are left alone.
- [ ] **Engine → RUNNING** (Settings).

## Staged go-live (10% → 100%)

1. **Day 0:** go-live share 10%. For 2–3 days, watch:
   - the Grafana dashboard: list and remove lag, items by outcome, dead links;
   - Review (quarantine, held, staged), Reports & Takedowns, and the change feed;
   - Search Console.
2. **Raise to 25%, then 50%, then 100%** while:
   - the dead-link rate stays under 3%;
   - no `IngestSourceErrorRate` or `IngestMassDropSuspected` alerts are open;
   - the quarantine queue is being cleared;
   - reports are few and handled within their SLAs.
3. **Search engines** (Settings → Search engines): **Index external jobs** is on from the start. Jobs that pass the quality gate are indexed when published, within the daily quotas (global 2,000; per source 500, in the source's policy → SEO); the daily promotion catches up the rest. Indexing pauses by itself while the sampled dead-link rate is 3% or more (over at least 100 samples in 14 days), and when **Search Console is healthy** is set to No after a manual action. Switching **Index external jobs** off publishes new external jobs `NOINDEX`; pages already indexed stay (use Hide all for an emergency).

## Daily work

- **Overview:** source health, open SLAs, live jobs, engine state.
- **Review:** decide quarantined, held and staged records. Unmapped values become Rules.
- **Reports & Takedowns:** rights-holder takedowns within 3 hours, other reports by their deadlines. Enough verified reports of a scam or fee hide a job pending review.
- **Employer Notices → filter Bounced:** notices that never arrived, each with the mail system's reason. Set another contact and resend. Bounced only records the fact: the board's jobs stay listed. Reports come back to the sending account (`noreply@`), which the backend reads every minute without marking anything. A notice with no report for 48 hours counts as Delivered, and a later report still moves it to Bounced.
- **Employer Notices → Requests:** opt-outs within 24 hours. A request confirmed from the company's own domain is carried out at once. Otherwise pick the boards and unclaimed companies it means (matched by domain and name), and tick **Everything on {domain}** to take the whole domain out.
- **Duplicates, Companies:** merge clusters, confirm company matches, merge an unclaimed profile into a registered employer's.
- **Government Notices:** flags from the change watcher, and second checks before an official notice goes live.
- **Weekly (Mondays), page-one audit:** the Overview's External share card shows the share of employers' jobs on page one of a search for their own title and city (target 95%). Below it, super-admins get a notification with the jobs that missed: lower Settings → ranking → default external weight or the first-page share.
- **A functional-area rule changed (Rules page)?** Nothing to do. Every 5 minutes `reclassify-areas` notices and walks the live jobs 500 at a time, about an hour for 5,000, rewriting only those whose answer differs. It never overrides a field staff locked on a record. The category pages and their cards follow within minutes of each job changing. It logs `Reclassified functional areas`.

## Board discovery

Boards are found three ways, and every one lands in Boards → To review for a super-admin to approve (**Approve all** approves every board there that matches the filters, 100 at a time):

- **The census list**: 6,415 employers the census gathered (Wikipedia's lists of Indian companies, NSE listings), imported by the worker on its first start with origin `census` (`backend/src/data/census-seeds.json`). Employers already on record, by domain or name, are skipped.
- **The census's boards**: the 564 boards the census found on ATSs the engine reads, filed once by the worker as candidates (Found via → Census, with the census's job and India counts; `backend/src/data/census-boards.json`). They are the boards an employer's own careers page links to (414), Workable employers (78) and the name guesses that held India jobs (72). A guess whose company name differs from the seed's comes without a website, so set its notice contact before approving it. 262 of them had India jobs (4,371 in all): sort To review by India jobs.
- **Discovery on its own**: the Workable feed and name probes (source runs), and website checks of every seed: hourly, Settings → **Website checks a day** (1,200 by default: 50 an hour, four sites at a time). All of it needs the code master on and the engine `RUNNING`.
- **By hand**: Boards → Discovery seeds → **Add employers**, one per line (`name, website`), up to 5,000 at a time (origin `admin`).

To go through the census list and its boards again (only those not on record are added): `kubectl -n hire-adda exec deploy/ingest-worker -- node dist/scripts/import-census-seeds.js --force`.

## Alerts

All are in `infra/k8s/monitoring/alerting-rules/app-alerts.yaml`, group `hire-adda.ingest`.

| Alert                                                           | What to do                                                                                                                                                                                                                                      |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IngestWorkerDown` (critical)                                   | `kubectl -n hire-adda describe deploy/ingest-worker` and `logs deploy/ingest-worker --previous`. Usual causes: Redis or Postgres unreachable (the worker exits so the pod restarts), out of memory on a huge feed (raise the limit), image pull |
| `IngestSourceSilent`                                            | Sources → source → Runs: read the last errors. Check the source's site, robots.txt and terms before re-enabling. A run left Queued with no job goes back in line by itself within about 25 minutes                                              |
| `IngestSourceErrorRate`                                         | As above. A format change at the source shows up as parse issues on the run                                                                                                                                                                     |
| `IngestMassDropSuspected`                                       | Runs & Logs → the held run: **Confirm** applies its changes (the source really closed those jobs), **Ignore** discards them                                                                                                                     |
| `IngestCircuitOpen`                                             | The host keeps answering 403, 429 or a challenge page. Never work around it; check robots.txt and terms, and wait or pause the source                                                                                                           |
| `IngestDeadLinkRate`                                            | Sources → source: lower its weight or pause it. The SEO ramp skips it until it is fixed                                                                                                                                                         |
| `IngestQuarantineSpike` / `IngestQuarantineBacklog`             | Review → quarantine: a scam wave, or a rule firing wrongly after a source change                                                                                                                                                                |
| `IngestGlobalOutage` (critical)                                 | Several sources went quiet together. Check the worker, Redis and Postgres before any source. The staleness fuse is held back while this lasts                                                                                                   |
| `IngestJobReportSlaAtRisk` / `IngestOptOutSlaAtRisk` (critical) | Decide the item in Reports & Takedowns or Employer Notices → Requests                                                                                                                                                                           |
| `JobReportSpike`                                                | Reports & Takedowns: a scam wave on a source, or abusive reporting                                                                                                                                                                              |
| `NotificationVolumeAnomaly`                                     | Email and WhatsApp sends are running at over 3× yesterday. Check the alert and digest workers, and `notifications_dispatched_total` by category                                                                                                 |

## Partners (push API)

1. Sources → New → **Push** source on route R3. Set the publisher agreement in its licence.
2. Generate its key (shown once; only a hash is kept). Set the partner's IP allow-list and rate limit.
3. Send the partner `https://hireadda.in/employers/feeds`. They check the key with `GET https://api.hireadda.in/api/v1/partner/ping`.
4. The WAF exempts `/api/v1/partner/` (rule id 1014 on `api-ingress`): batches of up to 500 jobs carry HTML descriptions.

## Employers

- **Opt-out** from `/bot`: the requester confirms by email. A confirmed request from the company's own domain is carried out at once, boards or not: every board and unclaimed company on the domain is removed, the company page hidden, the domain blocked. Anything else lands in Employer Notices → Requests with the 24-hour SLA.
- **Notice links** (opt out or consent) need a click on the page, so mail scanners can't answer for the employer.
- **Connect your ATS** (`/employer/ats-connections`, company owner only):
  - a board joins its ATS source and syncs at once;
  - a feed becomes its own `TESTING` source with a dry run queued, and you get a notification to activate it;
  - synced jobs are read-only for the employer.

## Incidents

- **Wrong data went live:** Hide all external jobs, or pause the source. Then close or purge from Warehouse (bulk actions; destructive ones need the purge permission).
- **A source closed jobs by mistake:** the mass-drop guard holds such a run. If one slipped through, Warehouse → filter by source and state → **Restore** (back to staged), then publish. The next complete run also re-decides them.
- **Takedown order (government or court, 3 hours):** Reports & Takedowns, or Warehouse → record → **Purge**. The page goes (404) and indexable pages get the IndexNow and Google deletions. To keep a company's future jobs off as well, add a blocklist entry (Rules → Blocklist) or record its opt-out. Hiding a company (Companies → company → Hide) takes its page out of search engines; its live jobs stay, and new ones wait in the warehouse while it is hidden.
- **Roll back the engine:** engine `STOPPED`, then scale the worker to 0. Live external jobs stay up until you hide them.

## Useful commands

```bash
kubectl -n hire-adda logs deploy/ingest-worker --tail=200        # the worker's log
kubectl -n hire-adda logs deploy/ingest-worker --previous         # after a restart
kubectl -n hire-adda scale deploy/ingest-worker --replicas=0      # stop all ingestion
kubectl -n hire-adda scale deploy/ingest-worker --replicas=1      # start it again
kubectl -n hire-adda port-forward deploy/ingest-worker 9464:9464  # then curl localhost:9464/metrics
```

### Heap profile

The worker records what holds its heap: which code allocated what is still in memory (`backend/src/utils/heap-profile.ts`). It saves this to `/heap` every 5 minutes, one file per process start, so a crash leaves one at most 5 minutes old. The worker's log names it when it starts again, and it keeps the last 5. They survive a container restart but not a new pod, so copy them out before the next deploy:

```bash
kubectl -n hire-adda exec deploy/ingest-worker -- ls -la /heap
kubectl -n hire-adda cp <pod>:/heap/<file>.heapprofile ./worker.heapprofile
```

Open it in Chrome DevTools → Memory → Load profile. It holds function names and sizes, no data.

Don't take a heap snapshot on this worker: one needs about 7x the heap in extra memory, which is more than its limit allows and more than the node has free. The kernel killed the worker 15 seconds into one on 1 Nov 2026.

These profiles found the worker's leak on 2 Nov 2026: 221 of the 324 MB still held had been allocated under `sanitiseDescription`, and everything else was flat. jsdom keeps every document it parses for as long as its window lives, so `backend/src/utils/html-sanitizer.ts` replaces the window every 500 parsed strings. If `jsdom` or `dom-selector` frames grow in a profile again, look for something calling DOMPurify directly.
