# Alert runbook

Every Prometheus alert we define links here through its `runbook_url` (the
chart's own alerts link to runbooks.prometheus-operator.dev instead). Each
entry says what the alert means, where to look first and the usual fix.

- **Where alerts go.** Alertmanager routes `critical` to Slack `#alerts-critical`,
  Discord, the backend webhook and email, repeating every hour; `warning` goes to
  Slack `#alerts`, Discord and the backend webhook every 12 hours; `info` is
  never notified. Alerts labelled `page: 'true'` also page the on-call person
  through PagerDuty (see the end of this page). See
  `infra/k8s/monitoring/kube-prometheus-values.yaml`.
- **Where to look.** Dashboards are at grafana.hireadda.in, in the "Hire Adda"
  folder (Platform Health covers probes, certificates, Argo, backups, Postgres,
  jobs and the telemetry pipeline). Logs are in Grafana (Loki, 7 days) and on
  logs.hireadda.in (OpenSearch, 30 days). Traces are in Grafana (Tempo, 7 days)
  and Honeycomb. The API and the frontend server export the traces Sentry
  samples (10% in production) and the ingest worker all of its own; a log line
  that has a `traceId` links straight to its trace.
- **Commands.** Run them on the node as the deploy user, where `kubectl` means
  `sudo k3s kubectl`.
- **Silencing.** In Grafana, go to Alerting → Silences (Alertmanager data source)
  and always set an end time and a comment.

---

## API and pods

### HighErrorRate

More than 5% of backend requests return 5xx. Open the Hire Adda Overview
dashboard's error panel to find the route. Then check
`kubectl -n hire-adda logs deploy/backend --since=15m | grep -i error` and the
latest Sentry issues. If a deploy just went out, roll it back with
`infra/scripts/deploy-k8s.sh --rollback`.

### HighLatency

Backend p95 latency is above 2s. Compare per-route latency on the overview
dashboard, then check Postgres (PostgresLongRunningTransaction, connections),
Redis and OpenSearch. Use Tempo, filtered on service `hire-adda-api`, to see
which call is slow.

### PodCrashLooping

A hire-adda pod restarted 3+ times in 15 minutes. Run
`kubectl -n hire-adda describe pod <pod>` (look at Last State) and then
`kubectl -n hire-adda logs <pod> --previous`. OOMKilled means raising its
memory limit or fixing a leak. A config error at startup usually comes from a
missing secret or a schema mismatch.

### PodNotReady

A pod has been unready for 5 minutes. `describe pod` shows the failing probe
and the events. The event exporter also keeps older events in the logs (see
the Kubernetes events section below).

### DatabaseDown

The postgres container is not ready. Run
`kubectl -n hire-adda describe pod postgres-0` and
`kubectl -n hire-adda logs postgres-0`. The usual causes are a full volume
(check `df` on the node) or a crash during recovery. Do not delete the PVC.

### RedisDown

The redis container is not ready. Sessions, rate limits and every BullMQ queue
stop. Read `kubectl -n hire-adda logs redis-0`. The ingest worker exits by
design when Redis drops and restarts once it is back.

### RedisHighMemory

Redis is above 90% of its maxmemory. Find the big keys with
`redis-cli --bigkeys` (in redis-0, with the password from backend-config).
BullMQ's completed/failed retention is a common culprit. The frontend's shared
data cache (`next-cache:fetch:*`, frontend/cache-handler.cjs: gzipped company,
job, review, plan, curated-menu and directory API reads, each kept a day) is
safe to clear: the pods read the
backend again and carry on. Without Redis the frontend keeps a cache per pod,
as before.

A full Redis refuses writes (`OOM command not allowed`; the policy is
`noeviction`). Rate limits carry on in each pod's memory, so requests still get
answered, but queues, caches and the duplicate-message checks are refused until
there is room. `--bigkeys` and `--memkeys` walk every key, so on a busy Redis
check `DBSIZE` first and sample with `--scan | head -1000`. Pass the password
through `REDISCLI_AUTH`, never `-a`, which shows it in the process list. On
2 Nov 2026 `idempotency:ha.notifications:*` (kept a day) and `bull:in-app-queue`
filled it during a dead-letter loop.

### OpenSearchDown

An OpenSearch container is not ready. Search degrades, and logs stop reaching
logs.hireadda.in (fluent-bit buffers up to 1 GB). Run
`kubectl -n hire-adda logs opensearch-0`, check the heap and disk on the
OpenSearch dashboard, and see OpenSearchClusterNotGreen.

### BullMQQueueBacklog

A queue has had over 1,000 waiting jobs for 10 minutes. Check which backend
pod is the worker leader (its log says "Worker leader elected") and whether its
workers are running. Bull Board at `/api/v1/admin/queues` shows the queue.
Platform Health shows waiting/delayed counts and job durations.

### BullMQJobFailures

Over 20 jobs failed on one queue in 15 minutes. Bull Board lists the failed
jobs with stack traces. Look for a common cause, e.g. an external API down or
bad data, and fix that before retrying them.

### BullMQNoWorkerLeader

No backend pod holds the worker lock, so no queue is processed (emails,
notifications, outgoing webhooks, WhatsApp, scheduled jobs). The lock lives in
Redis: check RedisDown first, then the backend logs for "worker leader". A pod
in standby takes over on its own within ~30 s once Redis answers; if none does,
restart the backend deployment (needs the owner's go-ahead).

### BullMQSplitBrainWorkers

Two pods believe they lead, so jobs can run twice. Usually a Redis failover or a
long event-loop block on the old leader that outlived its 30 s lock. Check which
pods report wa_worker_leader 1; restarting the stale one ends it.

### BullMQWorkerLeaderFlapping

The leader keeps failing to renew its lock (Redis latency or a blocked event
loop). Each lapse can hand the workers to another pod mid-job. Check Redis
latency and the leader pod's CPU and heap.

### BullMQStalledJobs

A job lost its worker mid-run (the process crashed or blocked its event loop),
and BullMQ handed it out again. Check the leader pod's restarts and event-loop
lag (Platform Health → Node.js runtime). Long synchronous work in a job is the
usual cause.

### NodeHeapNearLimit

A Node.js pod has used over 70% of its V8 heap for 10 minutes. Next comes
"JavaScript heap out of memory" (exit 139), and V8 gives up before the limit: at
about 87% in October 2026. In the short term, restart the pod or raise its heap:
`--max-old-space-size` in `NODE_OPTIONS` where the manifest sets it (the frontend,
the ingest worker), otherwise its memory limit, which the heap limit follows. Then
find the leak. A heap snapshot needs about 7x the heap in extra memory, so check the
pod's limit and the node's free memory first. The ingest worker keeps a lighter
profile by itself; see [the engine's runbook](../EXTERNAL-JOBS-RUNBOOK.md#heap-profile).

### NodeTimersPilingUp

A Node.js pod has had over 1,000 timers pending for 15 minutes. Normal is the
backend up to about 140, the ingest worker about 40 and the frontend a few dozen
(`nodejs_active_resources{type="Timeout"}` in Prometheus). A pending timer keeps
its callback, and on Node 24 the async context it was started in, so a long
timer started for each request keeps each request in memory until it fires.
NodeHeapNearLimit and "JavaScript heap out of memory" follow.

On 6 Dec 2026 the frontend's TanStack Query gc timers (each hook's `gcTime`, 5 to
60 minutes, started by every server render) held 5,000 to 15,900 page renders,
and both pods ran out of memory together every 40 to 50 minutes. The server's
query client now never starts one (`frontend/src/lib/query-client.ts`).

To see which code starts them, list the live pod's timers by delay and callback.
Open the inspector with `kill -USR1 1` in the pod, then from a second
`kubectl exec … -- node -` connect to `127.0.0.1:9229`. Use `Runtime.queryObjects`
on the prototype of a `setTimeout` result and read each object's `_idleTimeout`
(its delay) and `_onTimeout` (its callback). Close the inspector afterwards
(`require('inspector').close()`). `queryObjects` costs one full garbage
collection, not the extra memory a heap snapshot needs.

### HighMemoryUsage

A container is above 90% of its memory limit. Decide whether it is growth (a
leak) or a limit set too low (the 7-day max working set in Grafana's
Kubernetes / Compute Resources dashboards). Raise the limit in its manifest,
not by hand.

## Kafka

### "Kafka DLQ Alert" notifications

Not a Prometheus alert: the in-app notification super-admins get when a message
reaches the dead-letter topic. It comes at most once an hour for each topic and
error, and for at most 10 kinds an hour, so its count says nothing about how
many failed. Every message is recorded: see the dead-letter list on `/super-admin`.

`Kafka commit refused on …, rejoining the group` in the leader's log is normal
around a rebalance and doesn't reach the dead-letter topic. If it keeps repeating,
the consumer can't stay in the group: see KafkaBrokerDown and the node's health.

### KafkaBrokerDown

Fewer than 2 brokers are ready. KRaft needs both for quorum. Run
`kubectl -n hire-adda describe pod kafka-0 kafka-1` and read the broker logs.

### KafkaConsumerLagHigh

The backend consumer group is over 10,000 messages behind. Check that the
worker leader's Kafka consumer is running (its log) and look for errors in
`kafka/consumer`.

### KafkaConsumerNotRunning

The consumer group named in the alert has no members. The lag alert can't see
this, because its series goes with the group. While `hire-adda-backend-group` is
off, a sign-up gets no welcome or onboarding emails, a new job starts no candidate
matching, and webhooks and BigQuery events stop. While `hire-adda-dlq-group` is
off, dead letters wait unrecorded. `/health/ready` and the super-admin dashboard's
Kafka card read not healthy while `hire-adda-backend-group` is off, but nothing
users see shows either.

Both run on the worker leader, the pod that logged `Worker leader elected`, and
retry a failed start every 30 seconds. Read that pod's log for
`Failed to start Kafka` or `crashed`, and see KafkaBrokerDown if the brokers are
the cause. If Kafka was switched off on purpose with the `enableKafka` flag,
silence this.

A consumer that comes back carries on from its committed offset. If the group's
offsets are gone it starts at the newest message, so look in `KafkaEvent` for
`user.registered` and `job.posted` from the gap and replay only those:
`POST /api/v1/admin/kafka-replay` with `startTime`, `endTime` and `eventTypes`, at
most 1,000 a call.

### KafkaUnderReplicatedPartitions

A partition has fewer in-sync replicas than configured. A broker is down or
lagging: see KafkaBrokerDown and both brokers' disk usage.

### KafkaNoActiveController

Partitions have no leader. That means a lost controller quorum or a broker
outage, and producers and consumers of those partitions stall. Restore both
brokers. If one won't start, read its log before touching its volume.

## WhatsApp

### WhatsAppWebhookSilent

No signed webhook from Meta in 30 minutes while messages were being sent. Check
the webhook subscription in Meta's App Dashboard and the
`/api/v1/webhooks/whatsapp` logs. The WAF exempts `/api/v1/webhooks/` (rule id 1012).

### WhatsAppSendFailureSpike

Outbound sends are failing at over 0.5/s. Meta's error codes are in the
WhatsApp audit log. Rate limits (130429) and template problems are the usual
causes.

### WhatsAppNoticesNotDelivered

Three or more of the app's own WhatsApp codes or notices (verification codes,
security notices, other notifications, sent by `jobs/whatsapp.worker`) were
accepted by Meta and then reported failed in the last hour. They carry a notice
tag that Meta echoes on each delivery callback (`utils/whatsapp-notice-tag.ts`),
so `wa_notice_statuses_total{status="failed"}` shows which template and which
error code. The backend log names each account ("WhatsApp notice not
delivered", with Meta's reason, never the number). Usual causes:

- 131026: the number isn't on WhatsApp or can't receive the message. If it
  keeps happening for one account, that account's WhatsApp number is wrong.
- 131049 or 131050: Meta held back a marketing-like message, or the person
  stopped marketing messages.
- 132015 or 132016: the template was paused or disabled. Check its status in
  WhatsApp Manager and in the WhatsApp templates list. (A parameter Meta rejects,
  132000 or 132012, is refused at the send instead: WhatsAppNoticesNotSent.)

These messages have no row in the inbox, by design: one would show a person's
code to staff. Codes sent by text are unaffected: Twilio Verify sends them.

### WhatsAppNoticesNotSent

Three or more tries at sending the app's own WhatsApp codes or notices failed in
the last hour: Meta refused them (a paused template, a parameter Meta rejects,
an expired or wrong token), or the request failed. `wa_notice_sends_total{result="failed"}`
shows which template; the backend log has Meta's answer ("Failed to send
WhatsApp"). A 4xx isn't retried; a 429 or a network failure is, so each try
counts. Check the number's health (`WhatsAppQualityRed`, the channel's health
in the WhatsApp settings) and the token.

### WhatsAppWebhookStale

The webhook heartbeat (every 15 minutes) found sent messages with no delivery
updates for over WA_WEBHOOK_STALE_MINUTES, or Meta no longer lists the app as
subscribed. Open WhatsApp → Settings → inbound webhook health and press "Check
subscription with Meta". Re-subscribe the app in the Meta app dashboard if it
is gone; otherwise check the callback URL (https://api.hireadda.in), its TLS
certificate, and webhook signature failures (META_WHATSAPP_APP_SECRET). Meta
does not resend what it failed to deliver. A quiet channel (nothing sent) does
not fire this.

### WhatsAppWebhookEventsDropped

Meta's POSTs are answered 200 and dropped: `reason` says why (payload too
large, malformed, raw body missing, rate limited). Meta never retries these.
`raw_body_missing` is our middleware order; `rate_limited` is a flood past
the per-minute ceiling.

### WhatsAppSendFailureRatio

Over a quarter of at least 20 sends failed in 30 minutes. Break it down by
error code: 131047/131026 are the 24-hour window or an unreachable number, 190
an expired token (META_WHATSAPP_TOKEN), 368 a policy block.

### WhatsAppQualityYellow

Meta has rated the number YELLOW for an hour; RED is next and cuts the
messaging limit. Slow or pause marketing campaigns and check recent opt-outs
and blocks.

### WhatsAppQualityRed

Meta flagged the number's quality as RED. Pause campaigns and review recent
templates and opt-outs in WhatsApp Manager.

### WhatsAppCampaignQueueBacklog

Over 5,000 campaign jobs waiting. Check the campaign worker on the leader pod
and Meta's rate limits.

### WhatsAppInboundQueueBacklog

Over 2,000 inbound jobs waiting, so webhook processing is behind. Check the
inbound worker's errors and the database.

### WhatsAppMarketingSendFailureRatio

Over a quarter of at least 20 marketing template sends failed in 30 minutes.
Split by endpoint (`sum by (endpoint)` on `wa_marketing_sends_total`) and then
by Meta error code (`wa_send_failures_total`). On `marketing_messages`: check
WhatsApp settings → Marketing Messages (terms accepted, account onboarded) and,
for templates with a maximum price, the max-price agreement. 131049 means Meta
held the message back for the recipient's engagement, not a fault.

### WhatsAppMarketingFallbackSteady

Meta keeps refusing marketing templates on the ordinary endpoint (131063:
marketing switched off there; 131061: a template with a maximum price) and each
one is resent through the Marketing Messages API, costing two calls. Nothing is
lost while the second call goes through; the ones that don't are counted as
`wa_marketing_fallback_total{result="error"}`.

- Campaigns and inbox sends: turn on "Send marketing templates through the
  Marketing Messages API" in WhatsApp settings → Marketing Messages.
- Messages Hire Adda sends itself (job alerts, the welcome message; which ones:
  `sum by (template) (increase(wa_notice_sends_total[1h]))`) don't follow that
  switch, only the account's block. If marketing was blocked at Meta and not
  here, press "Check with Meta" on that card; if Meta re-filed a template as
  marketing, press "Sync from Meta" on the Templates page.
- From 13 October 2027 Meta takes no marketing on `/messages` at all: turn on
  "Block marketing templates on the ordinary endpoint" before then, and
  everything goes the other way at the first try.

### WhatsAppCapiFailures

Conversions were given up on: Meta refused them (bad request) or they ran out
of attempts. The last reason is on the Conversions API card in WhatsApp
settings, and each conversion shows its own (campaign page, conversation
panel), with Resend. A missing `whatsapp_business_manage_events` permission on
the token shows as (#10)/(#200).

### WhatsAppCapiBacklogAging

A queued conversion has waited over a day to reach Meta. The `wa-capi-dispatch`
cron sends due ones every 5 minutes with backoff; a backlog that keeps ageing
means Meta keeps refusing them for a reason that will pass (throttling, an
outage) or the cron is not running. Meta refuses events older than seven days.

### WhatsAppCapiBacklogNearLimit

A queued conversion is five days old: two more and Meta refuses it for good.
Find out why the queue is not draining (WhatsAppCapiBacklogAging), then resend
from the conversation or the campaign once Meta accepts again.

## External jobs engine

### IngestWorkerDown

The ingest worker has no running pod. Run
`kubectl -n hire-adda logs deploy/ingest-worker --previous`. It waits for its
migration and exits when Redis drops; a crash loop shows the cause in the
log. Runbook: `infra/EXTERNAL-JOBS-RUNBOOK.md`.

### IngestSourceSilent

A source has had no successful run in 3 cadences. Go to External Jobs →
Sources → the source → Runs for the error. Its jobs stay up, and their
time-to-live waits until it is read again (since 18 Nov 2026,
`ingest/reconcile/silent-sources.ts`).

A source with boards is judged by its boards (since 13 Nov 2026,
`ingest/scheduler/board-freshness.ts`). Its last success is its boards' latest
successful read, not the source's own timestamp, which the daily expiry and
removal runs also move. Its cadence is the shortest gap planned for a healthy
board. A board with no job in India rests a week, so a source whose boards all
rest (BambooHR) alerts after 3 weeks. One with an hourly board alerts after 3
hours, and Workday after 3 days. With every board failing, the boards' plain
cadence applies, so an outage of the whole source still alerts.

A run that stays Queued with no error may have lost its queue job, for example
if Redis refused writes. The `stuck-runs` housekeeping job puts those back in
line every 10 minutes. The alert only sees a whole source: one frozen board on a
source with others still running raises nothing.

### IngestSourceErrorRate

Over 10% of a source's runs fail. The run issues name the cause (HTTP status,
parse errors).

A board refused by its employer's robots.txt doesn't count (since 13 Nov 2026).
Its runs are `BLOCKED` in `job_ingest_runs_total`, while the run itself stays
FAILED with the `FETCH_ROBOTS_DISALLOWED` issue. It is asked again weekly. On
13 Nov, 17 such Workday boards made up 119 of Workday's 166 failed runs in a
week, which kept this alert on.

### IngestMassDropSuspected

A run would have closed or changed too many live jobs, so it was held. Review
it in External Jobs → Runs (apply or discard).

### IngestCircuitOpen

A host or source has kept answering 403/429 or a challenge page for over an hour.
The gauge lists only what is open right now: housekeeping reads it from Redis and
the database every minute. Check the host's robots.txt and terms before resuming.

### IngestDeadLinkRate

Over 3% of sampled live jobs have dead apply links. Look at the source's
recent changes. The dead-link sampler's results are on the external jobs
dashboard.

### IngestQuarantineSpike

Over 50 jobs from one source quarantined in an hour. That is a scam wave or a
source format change; see External Jobs → Review.

### IngestQuarantineBacklog

Over 200 quarantined jobs waiting for a day. Decide them in External Jobs →
Review.

### IngestGlobalOutage

Several sources went silent at the same time: more than 2, or over 30% of the
live jobs. That points to our side, so check the ingest worker, Redis and
Postgres before any single source. Their jobs stay up either way: since 18 Nov
2026 nothing is hidden for a silent source. A silence the guard lets pass is
known from then on, so one source's long silence never holds it up.

### IngestJobReportSlaAtRisk

Job reports are close to their 3-hour SLA. Decide them in External Jobs →
Reports.

### IngestOptOutSlaAtRisk

Employer opt-outs are close to their 24-hour SLA. Decide them in External
Jobs → Employer notices → Requests.

### IngestProxyDown

A page of ours hasn't come through the crawler's proxy for 5 minutes. Every
request the crawler makes leaves by it, from a server of its own on Amazon
Lightsail (`infra/crawler-proxy/README.md`), so nothing is asked of any site
until it is back. Live jobs stay up and the website isn't affected. So is the
worker's way to R2, Cloudinary and IndexNow, and staff's link previews.

External Jobs → Overview shows what the check said:

- **No answer, or connection refused:** the server is down or restarting (it
  restarts by itself at 3:00 am IST when a security update needs it, and is back
  in a minute). Look at it in the Lightsail console; Stop, then Start, moves it
  off failed hardware and keeps its address.
- **User name or password refused:** the sealed address and the server's
  password file differ. Seal the right one again (README, "Change the password").
- **A certificate error:** it ran out, or the server was built again with a new
  one. Seal the certificate the server has (README, "Renew the certificate").
- **It isn't set up:** the sealed values are missing. Nothing leaves then, on
  purpose.

If the server is gone for good, the standby takes over: README, "Move to
another server".

### IngestProxyTrafficHigh

The crawler's server has used over 70% of its monthly traffic (1 TB on the $7
plan it began on, 1.5 TB on the $12 one; both directions counted, by the UTC
month). Past the allowance AWS bills
each GB, and the account's budget alert follows. The figure is worked out from our
own connections; the Lightsail console has the host's. Cheapest first: check
less often the boards that list nothing for India, then take the next plan
(`infra/crawler-proxy/README.md`, "Take the bigger plan").

### IngestProxyCertExpiring

The proxy's certificate runs out within 14 days; after that the crawler stops.
It is made for two years, by us, for us: README, "Renew the certificate".

### IngestDailyLimitNear

The crawler has used 80% of one of today's limits (IST days). An ordinary day
stays under it: website checks may use three quarters of the new websites, and
the rest is for boards, logos and people. `new_websites` is websites never
contacted before, `missing_pages` 404 and 410 answers to discovery, `link_checks`
"is this job still open?". The limits hold by themselves. Look in External Jobs →
Crawler Log for what used it, and raise a limit in Settings only when the growth
is wanted.

### IngestMissingPagesHigh

Discovery met over 1,500 missing pages today. It stops for the day at the limit
(3,000). On 19 Nov 2026 it met 129,830 and the server was suspended for it, so
find what asks for them: Crawler Log, status 404. Name probes that rarely hit and
a platform that changed its addresses are the usual causes. Lower the name probes
in Settings meanwhile.

### IngestDailyLimitReachedAgain

One of the crawler's limits was reached two days running (it pages). Nothing more
goes out today, so nothing is urgent about the traffic; what it means is that
something asks for far more than an ordinary day does. Stop the engine
(External Jobs → Overview) if you can't tell what within the hour, then follow
"When a limit is reached" in `infra/EXTERNAL-JOBS-RUNBOOK.md`.

### IngestRequestLogUnstored

The crawler writes down every request it makes, which is what answers a
complaint. The lines have waited over an hour to be stored in R2 (private bucket,
`crawler-log/`). Usually the proxy is down (IngestProxyDown): the worker reaches
R2 through it. Otherwise look for "request log" in the worker's log. Up to 200 MB
wait on the worker's scratch disk; then the crawler stops asking. They survive a
container restart but not a new pod, so don't deploy the worker before they are
stored.

### IngestHostRequestsUnusual

One site got over 1,800 requests in an hour, and more than four times its usual.
The pacing allows one a second (3,600 an hour) to any site, so this isn't a flood,
but it can be a loop or a board that grew. Crawler Log, by that site, shows the
pages. Pause its board while you look. The numbers are a first guess: set them
from the pilot's first days (PLAN.md section 7).

### JobReportSpike

Over 30 job reports in an hour, which points to a scam wave or abusive
reporting. See External Jobs → Reports.

### NotificationVolumeAnomaly

Email and WhatsApp sends are over 3x the same hour yesterday. Check the alert
and digest workers and the `notifications_dispatched_total` categories.

## Billing

### BillingRefundFailed

Razorpay sent `refund.failed` for a refund. The order went back to Paid, the
customer was told billing will follow up, and super-admins got an in-app
"Refund failed" notification that links to the payment. Retry it from Super
Admin → Billing → Transactions → the payment (Issue Refund takes an amount),
or contact the customer. Razorpay's dashboard shows why it failed. The
notification clears once a new refund on that payment is under way.

## PDFs and Chromium

The backend draws resume PDFs, Premium resume pictures, invoices and Word
resumes (as PDFs) in tabs of one shared Chromium
(`backend/src/utils/shared-browser.ts`). Metrics: `pdf_jobs_total{kind,outcome}`,
`pdf_job_seconds`, `pdf_queue_waiting`, `chromium_tabs_open`,
`chromium_restarts_total{reason}`.

### PdfJobsFailing

More than 20% of one kind's jobs failed or timed out over 15 minutes. Check the
backend logs for "Error generating resume PDF", "Invoice PDF render failed" or
"Error drawing a resume preview". After an image change, check that Chromium
starts (`chromium --version` in a backend pod) and its fonts are installed. A
browser that stopped answering is restarted on its own (`ChromiumRestartsHigh`).

### PdfBusyRefusals

Jobs are refused before they start: at most 2 resume PDFs at once per pod (a
30-second wait), 20 pictures a minute, none while the machine's load per core
is above 0.9 (PDFs) or 0.6 (pictures). Candidates see "try again in a minute".
Usually a burst; if it lasts, check what else is using the CPU. Do not raise
the limits on the Hostinger VPS (see the CPU-suspension notes).

### ChromiumRestartsHigh

The shared Chromium crashed (disconnected) or stopped answering after a tab
timed out, more than twice in an hour. It is started again each time; the jobs
running then failed. Look for out-of-memory kills of the pod's Chromium
processes, and for one resume or invoice that times out every time.

### ChromiumTabsStuck

A pod has kept more than 6 tabs open for 15 minutes. Every job closes its tab,
so tabs that stay open mean renders that never finish. Check the logs;
restarting the pod clears them.

## SLOs (backend API: 99.5% availability over 28 days, 95% of requests under 500 ms)

### SLOBudgetBurnFast

Over 7.2% of requests are failing, both now and over the last hour. At this
rate the 28-day budget is gone in about 2 days. Treat it like HighErrorRate.
Roll back if a deploy caused it.

### SLOBudgetBurnMedium

Over 3% of requests have failed for 6 hours. Find the failing routes
(overview dashboard) and fix or roll back.

### SLOBudgetBurnSlow

Over 1.5% of requests have failed for a day. That is a persistent problem
worth a ticket: find the routes with errors.

### SLOBudgetExhausted

The 28-day error budget is used up and over 0.5% of API requests failed in the
last day. Freeze risky releases until it recovers, and review the incidents
that consumed it on the SLO dashboard. It doesn't page. It clears once a day has
passed under the target, even though the budget itself can stay below zero for
up to 28 days after an incident ends, until the bad period leaves the window.
The SLO dashboard shows the budget either way.

### SLOLatencyDegraded

Fewer than 95% of requests finished within 500 ms, both over the last hour
and the last 5 minutes, with 300+ requests in the hour. A burst of first calls
on freshly restarted pods (cold start) is the usual one-off cause; if it
persists, see HighLatency.

## Datastores

### PostgresExporterDown

postgres-exporter is down, so there are no database metrics. Run
`kubectl -n hire-adda logs deploy/postgres-exporter`. It logs in as `postgres`
with the password from postgres-secrets. A changed password or the
postgres-exporter NetworkPolicy are the usual causes.

### PostgresUnreachable

The exporter cannot connect to Postgres, so the API fails every database call.
See DatabaseDown, and check max_connections (PostgresTooManyConnections).

### PostgresTooManyConnections

Over 80% of max_connections are in use. Count the connections by client in
`pg_stat_activity` (read-only query) and look for a leak or too many replicas,
each with its own Prisma pool.

### PostgresDeadlocks

Postgres aborted deadlocked transactions. The postgres-0 log names both
statements. Fix the lock order in the code path involved.

### PostgresLongRunningTransaction

A transaction has been open for over 5 minutes. Find it in `pg_stat_activity`
and end it with `pg_terminate_backend` if it is stuck. Long transactions block
vacuum and hold locks.

### PgBouncerDown

A PgBouncer copy is down, or its exporter can't read it. The other copy keeps
serving. With both down, the API and the ingest worker connect to Postgres
directly by themselves (DatabasePoolerBypassed fires), so the site keeps
working. Run `kubectl -n hire-adda get pods -l app=pgbouncer` and
`kubectl -n hire-adda logs <pod> -c pgbouncer`. The usual causes are a changed
postgres password (the pods read postgres-secrets only at start: restart them),
an error in `apps/pgbouncer/configmap.yaml`, or the pgbouncer NetworkPolicy.

### PgBouncerClientsWaiting

Queries are waiting in PgBouncer for a free Postgres connection (each copy has
up to 20). Check PostgresLongRunningTransaction and slow queries first. To see
the pools, run `psql -h 127.0.0.1 -p 6432 -U postgres pgbouncer -c 'SHOW POOLS'`
inside a pgbouncer pod (password from postgres-secrets). Raise
`default_pool_size` / `max_db_connections` in the ConfigMap only while
2 x `max_db_connections`, plus every app process on its direct fallback
(10 each) and the other direct users, stays under Postgres's `max_connections`
(100).

### DatabasePoolerBypassed

`DATABASE_POOLER_HOST` is set, but this API or worker pod has been connecting to
Postgres directly for 10 minutes because its check of PgBouncer keeps failing.
It checks again after 30 s, 1, 2 and then every 5 minutes, and moves back by
itself once the check passes. Its log says why: search for "PgBouncer". A
statement_timeout other than 30000 means the `connect_query` in the PgBouncer
ConfigMap no longer matches `STATEMENT_TIMEOUT_MS` in
`backend/src/config/prisma.ts`. To switch the pooler off, delete
`DATABASE_POOLER_HOST` from `apps/backend/configmap.yaml`; the pods use it
after their next restart.

### OpenSearchDiskSpaceLow

An OpenSearch node's disk is over 85% full. Past that low watermark it stops
placing new shards, so the next daily log index can't be created; at 95% it
makes indices read-only. Check that the ISM policy is deleting log indices
after 30 days, then look at the biggest indices with `_cat/indices?s=store.size:desc`.

### OpenSearchJvmHeapHigh

A node's JVM heap has stayed over 90% for 15 minutes, so expect long GC pauses
and circuit-breaker rejections. Look for heavy aggregations or a mapping
explosion in the log indices (the OpenSearch dashboard shows heap and GC).

### OpenSearchClusterNotGreen

The cluster status is yellow (replicas unassigned) or red (primaries
missing). Run `_cluster/health` and `_cluster/allocation/explain` from inside
opensearch-0. A full disk (the watermarks) is the usual cause.

## Node

### HighCPUUsage

The node is above 85% CPU for 10 minutes. Find the pods using it (Kubernetes /
Compute Resources / Cluster dashboard).

### NodeCPUSustained

The node has been above 70% CPU for 30 minutes. Hostinger caps a VPS's CPU by
itself after hours of heavy use (it did on 2 Nov 2026): CPU steal then jumps to
60-70% and everything slows down, and only the Hostinger panel lifts it.

1. Find the pods using it (Kubernetes / Compute Resources / Cluster dashboard).
   Real traffic shows as the frontend and backend scaling to 3 copies
   (`kubectl get hpa -n hire-adda`).
2. A runaway job (a stuck worker, a crawl, a reindex) is a fault: stop it.
3. If it's real traffic and it lasts, the server is at its limit:
   docs/scaling/PLAN.md has the next steps.
4. If CPU steal is high, ask the owner to check the Hostinger panel for a CPU limit.

### HighNodeMemory

The node is above 95% memory, and OOM kills are close. Find the biggest
working sets and check for leaks. The node normally runs at 88-92%.

### DiskSpaceLow

Under 10% of the root filesystem is free. Prune unused images:
`sudo k3s crictl rmi --prune` (frees old deploy images, typically tens of GB).
Then check the PVCs under `/var/lib/rancher/k3s/storage`.

### DiskSpaceWarning

Under 20% free. Prune images as for DiskSpaceLow before it gets worse.

### HighDiskIOUtil

A disk has been busy over 90% of the time for 10 minutes. Look for backup jobs,
OpenSearch merges or Prometheus compaction running at the same time.

### NetworkErrors

An interface reports errors. Check `ip -s link` on the node; persistent errors
are a provider issue.

### HighSystemLoad

The 15-minute load is over 2x the CPU count. Look for CPU-heavy pods or I/O
wait (HighDiskIOUtil).

## Tracing and logging pipeline

### TracingBackendDown

Tempo is down, so new traces are not stored (Honeycomb still gets them). Run
`kubectl -n monitoring describe pod tempo-0` and read its log. OOMKilled means
the limits in `infra/k8s/monitoring/tempo/statefulset.yaml` are too low; that
is what happened for a week in Oct 2026 at 256Mi.

### TempoDiscardingSpans

Tempo is refusing spans. The `reason` label names the cap that was hit
(`rate_limited`, `live_traces_exceeded`, `trace_too_large`). Raise it in the
overrides of the Tempo config if the traffic is legitimate.

### TempoFlushFailing

Tempo cannot write blocks to its volume. Check that tempo-data isn't full and
read the log.

### TempoCompactionFailing

Tempo compaction is failing, so old blocks are not deleted. Read the log; a
corrupt block may need deleting from the volume.

### OtelCollectorDown

The OpenTelemetry collector is down, so backend, frontend and browser traces
have nowhere to go. Run `kubectl -n monitoring logs deploy/otel-collector`;
a config error shows at startup.

### OtelExporterFailing

The collector cannot deliver to `otlphttp/tempo` (see TracingBackendDown) or
`otlphttp/honeycomb` (the API key in the otel-secrets Secret, or the Honeycomb
quota).

### OtelExporterQueueFull

A send queue is over 80% full because the destination is slower than the
incoming spans. Fix the destination first; spans are dropped once the queue
is full.

### OtelReceiverRefusing

The collector is refusing spans, usually through its memory_limiter (200 MiB).
Raise its memory, or find what floods it.

### LokiDown

Loki is down, so Grafana cannot show logs. fluent-bit buffers up to 1 GB, and
logs.hireadda.in (OpenSearch) still has the logs. Run
`kubectl -n logging logs loki-0`.

### LokiRequestErrors

Over 5% of Loki requests fail. The loki-0 log names the route (push or query)
and the error.

### LokiDiscardingSamples

Loki refuses lines; the `reason` label says why (rate limits, `too_far_behind`,
`line_too_long`). The limits are in `infra/k8s/logging/loki/statefulset.yaml`.

### FluentBitNoOutputRecords

An output shipped nothing for 15 minutes. Check that output's destination
(Loki or OpenSearch) and the fluent-bit log in the logging namespace.

### FluentBitOutputErrors

Persistent output errors. The fluent-bit log names the destination and the
reason, e.g. a mapping conflict in OpenSearch or Loki limits.

### FluentBitInputDropping

An input is over its buffer limit and paused, so log lines wait in the
container log files and are lost if those rotate first. The outputs are
usually stuck (see the two alerts above). Otherwise raise Mem_Buf_Limit /
storage limits in `fluent-bit-values.yaml`.

### FluentBitOutputDroppedRecords

An output gave up on records after its retries, so those lines are lost. Fix
the destination; see FluentBitOutputErrors.

## Platform

### CertificateNotReady

cert-manager could not issue or renew a certificate. Run
`kubectl -n <ns> describe certificate <name>`, then look at its CertificateRequest
and Order. DNS-01 (Cloudflare API token) and HTTP-01 (the ACME solver
NetworkPolicy) are the usual suspects.

### CertificateExpiringSoon

A certificate expires in under 14 days, which means renewal has been failing
for over two weeks. See CertificateNotReady.

### CertificateExpiryCritical

A certificate expires in under 3 days. If cert-manager still can't renew it,
fix the issuer now. The mail certificate also has to reach the host (mail-tls
CronJob).

### CertManagerDown

cert-manager is down, so nothing renews. Run
`kubectl -n cert-manager get pods` and read the logs.

### ArgoCDAppOutOfSync

The cluster has not matched main for 30 minutes. Open the app on
argocd.hireadda.in to see the failing resource. It is usually a manifest that
won't apply (schema, admission webhook) or a field changed by hand.

### ArgoCDAppUnhealthy

An Argo CD application is Degraded or Missing. Its resource tree shows which
resource.

### RolloutDegraded

A Rollout is Degraded, usually a canary that failed analysis and was aborted.
Run `kubectl argo rollouts get rollout <name> -n hire-adda`; the AnalysisRun
says which check failed. The stable version keeps serving. Fix the cause and
deploy again.

### VeleroBackupFailed

A Velero backup failed or partially failed. Run `velero backup get` and
`velero backup logs <name>` (in the velero namespace). R2 credentials and
node-agent problems are the usual causes.

### VeleroNoRecentBackup

No successful backup of a schedule for over 26 hours. Check the schedule
(`velero schedule get`) and the last backup's status.

## Edge (the front door, Envoy Gateway)

Envoy serves every site since 7 Dec 2026 (docs/ingress-replacement): the server
redirects 443 and 80 to its ports 10443 and 10080. ingress-nginx is gone, so
there is no second front door to fall back to: a problem here is fixed in
infra/k8s/gateway. Dashboard: "Edge (Envoy Gateway)". Access log in Loki:
`{kubernetes_namespace_name="envoy-gateway-system", kubernetes_container_name="envoy"}`
(JSON fields `status_code`, `flags`, `route`, `upstream_cluster`, `client_ip`).

### EdgeProxyDown

The Envoy DaemonSet's pod is not answering, or not ready. On one node it is
the only proxy, so every site already moved is down. Run
`kubectl -n envoy-gateway-system get pods -o wide` and
`kubectl -n envoy-gateway-system logs ds/envoy-edge -c envoy --tail=100`. A
pod stuck in Pending usually means something else holds port 10443 or 10080
on the node (`sudo ss -ltnp '( sport = :10443 or sport = :10080 )'`). If it
can't be fixed in minutes, roll the moved sites back (above).

### EnvoyGatewayControllerDown

The Envoy Gateway controller is down. The proxy keeps serving its last
configuration, but no route, policy or renewed certificate reaches it until
the controller is back: `kubectl -n envoy-gateway-system get pods` and its logs.

### EdgeHigh5xxRate

Over 5% of the front door's HTTPS answers (or of one app's, for the per-route
form) are 5xx. In the access log, `flags` tells whose they are: `UF`/`UH`
(no healthy app copy or it refused the connection), `UT` (app timeout), `URX`
(retries exhausted), `UAEX` (the firewall said no: 403, or 503 for the API when
it can't be reached), `RL` (rate limit, answered 503). App-side 5xx have no
flag; see the app's own alerts and logs.

### EdgeFirewallUnavailable

Envoy can't get an answer from the firewall (the `waf` pods: ModSecurity +
OWASP CRS). api.hireadda.in answers 503 meanwhile (it never lets a request
through unchecked); the other sites carry on unchecked. Run
`kubectl -n hire-adda get pods -l app=waf` and
`kubectl -n hire-adda logs deploy/waf --tail=50`. A config error shows at
start-up (`nginx: [emerg]`): revert the last `waf-config` change. If the pods
are fine, check that Envoy reaches them (`kubectl -n hire-adda get endpoints waf`).

### EdgeFirewallBlocksSpike

The firewall blocked over 100 requests in 15 minutes (about 11 an hour was
normal on the API). Either an attack, or a rule now catching real visitors
(a new page, a CRS update). Count by rule and path from its log, ids and
names only, never the values (they hold session cookies):
`kubectl -n hire-adda logs deploy/waf --since=30m | grep -o '"ruleId":"[0-9]*"' | sort | uniq -c | sort -rn | head`.
A false positive is fixed with a narrow exclusion in `api.conf`
(infra/k8s/gateway/firewall.yaml, like rules 1013 and 1015), never by turning
the engine off.

### EdgeCertificateExpiringSoon

A certificate the Envoy proxy serves expires in under 14 days. Either
cert-manager has failed to renew it for two weeks (see CertificateNotReady), or
it renewed and the controller didn't pass it on (EnvoyGatewayControllerDown).
`kubectl -n hire-adda describe gateway edge` lists the certificates it uses.

## Synthetic probes

### BlackboxExporterDown

The blackbox exporter is unreachable, so every synthetic probe is blind. Run
`kubectl -n monitoring get pods -l app=blackbox-exporter` and read its log.

### PublicEndpointDown

A public URL fails through Cloudflare. Compare it with the internal probe of
the same app (Platform Health → Probe results):

- **Internal passes:** the edge is the problem. Check Cloudflare status, the
  Envoy pod (EdgeProxyDown) and the origin certificate.
- **Internal fails too:** the app is down. See InternalEndpointDown.

### InternalEndpointDown

The app's Service doesn't answer inside the cluster. Check its pods (ready?
restarting?) and recent deploys.

### ConsoleEndpointDown

Grafana, the logs UI or webmail is unreachable. The nginx pod proxies all
three: check it, then the backend for each (Grafana, OpenSearch Dashboards,
Roundcube).

### EndpointSlow

A probe has averaged over 5 seconds. Compare the public and internal probes to
find where the time goes.

### MailServicePortDown

A port on mail.hireadda.in (25, 465, 587 or 993) fails to connect or to
complete TLS. docker-mailserver runs on the host, outside Kubernetes. Run
`sudo docker ps` there to find the mailserver container, read its
`docker logs`, and check its certificate
(see TLSCertificateExpiringSoon). Never restart the mail server without
need.

### DNSResolutionFailing

The A or MX record of hireadda.in fails to resolve through 1.1.1.1. Check the
zone in Cloudflare.

### TLSCertificateExpiringSoon

The certificate a client is handed expires in under 14 days. For the mail
ports this is the cert-manager certificate copied to the host by the
`mail-tls` CronJob, so check that job's last run if cert-manager itself
renewed.

### TLSCertificateExpiryCritical

Under 3 days left. Fix it now (see above).

---

## Kubernetes events

The event exporter (`infra/k8s/logging/event-exporter`) writes every
Kubernetes event to the logs. They are kept for 7 days in Grafana and 30 days
on logs.hireadda.in, where the API server keeps them for only an hour. Search
`{kubernetes_container_name="event-exporter"} |= "Warning"` in Grafana, or
`event_type:Warning` on logs.hireadda.in.

## Paging and the dead man's switch

**Paging (PagerDuty).** Rules labelled `page: 'true'` also go to PagerDuty (the
`pagerduty` receiver), which calls, texts or pushes until someone acknowledges,
and escalates per the PagerDuty escalation policy. Alertmanager's resolve
closes the incident. The labelled rules are the "users are affected now"
ones: PublicEndpointDown, InternalEndpointDown, DatabaseDown,
PostgresUnreachable, RedisDown, MailServicePortDown, DNSResolutionFailing,
SLOBudgetBurnFast, SLOBudgetBurnMedium, CertificateExpiryCritical,
TLSCertificateExpiryCritical, IngestJobReportSlaAtRisk and
IngestDailyLimitReachedAgain (a crawl that gets out of hand can get the server
suspended). To page on another alert, add `page: 'true'` to its labels. Paging is in addition to Slack,
Discord, email and the webhook, never instead of them.

**Dead man's switch (healthchecks.io).** Prometheus's Watchdog alert always
fires, and Alertmanager posts it to the healthchecks.io check every ~5 minutes
(the `heartbeat` receiver). If the node, Prometheus or Alertmanager dies, the
pings stop and healthchecks.io alerts by itself, which nothing inside the
cluster can do. Keep the check's period at 5 minutes with a 10-minute grace,
and send its alerts to PagerDuty as well as email.

Both credentials live in the `alertmanager-paging` SealedSecret
(`infra/k8s/security/sealed-secrets/alertmanager-secrets.yaml`): the PagerDuty
Events API v2 routing key and the healthchecks.io ping URL.

### Watchdog

Always firing on purpose; it feeds the dead man's switch above. If
healthchecks.io reports it missing, Prometheus or Alertmanager (or the whole
node) is down: `kubectl -n monitoring get pods`, then the node itself.
