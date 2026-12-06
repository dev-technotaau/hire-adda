/**
 * Prometheus metrics + optional-Sentry helper for the WhatsApp system.
 *
 * Metrics auto-register to prom-client's global registry, so they appear at
 * `GET /metrics` (see `src/routes/metrics.routes.ts`) without any wiring there.
 */
import client from 'prom-client';

/**
 * `wa_messages_total` — every inbound/outbound message keyed by direction +
 * type + status. Source of truth for throughput + send-success dashboards.
 */
export const waMessagesTotal = new client.Counter({
  name: 'wa_messages_total',
  help: 'WhatsApp messages by direction + type + status',
  labelNames: ['direction', 'type', 'status'] as const,
});

/**
 * `wa_send_failures_total` — Cloud-API send failures keyed by Meta error code.
 * Drives the send-failure-spike alert.
 */
export const waSendFailuresTotal = new client.Counter({
  name: 'wa_send_failures_total',
  help: 'WhatsApp outbound send failures by Meta error code',
  labelNames: ['error_code'] as const,
});

/**
 * `wa_webhook_events_total` — every accepted webhook POST keyed by signature
 * outcome + classified event type. Catches signature failures + traffic shape.
 */
export const waWebhookEventsTotal = new client.Counter({
  name: 'wa_webhook_events_total',
  help: 'WhatsApp webhook events by signature outcome + event type',
  labelNames: ['signature_ok', 'event_type'] as const,
});

/**
 * `wa_notice_sends_total` — the codes and notices the app sends itself
 * (jobs/whatsapp.worker; utils/whatsapp-notice-tag), by template and result:
 * `sent` (Meta accepted it), `failed` (Meta refused it, or the request failed;
 * each try counts) or `skipped` (WhatsApp switched off or not set up). 6 Dec 2026.
 */
export const waNoticeSendsTotal = new client.Counter({
  name: 'wa_notice_sends_total',
  help: 'WhatsApp codes and notices the app sends itself, by template and result',
  labelNames: ['template', 'result'] as const,
});

/**
 * `wa_notice_statuses_total` — Meta's delivery callbacks for those codes and
 * notices, by template, status (sent | delivered | read | failed) and, for a
 * failure, Meta's error code. Drives WhatsAppNoticesNotDelivered. 6 Dec 2026.
 */
export const waNoticeStatusesTotal = new client.Counter({
  name: 'wa_notice_statuses_total',
  help: 'Delivery callbacks for the WhatsApp codes and notices the app sends itself',
  labelNames: ['template', 'status', 'error_code'] as const,
});

/**
 * `wa_send_duration_seconds` — Cloud-API send latency keyed by result.
 * result = ok | error
 */
export const waSendDuration = new client.Histogram({
  name: 'wa_send_duration_seconds',
  help: 'WhatsApp Cloud API send latency in seconds',
  labelNames: ['result'] as const,
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
});

/**
 * `wa_webhook_last_event_timestamp` — unix seconds of the last VALID (signed)
 * webhook we accepted. Drives the webhook-silence alert.
 */
export const waWebhookLastEventTimestamp = new client.Gauge({
  name: 'wa_webhook_last_event_timestamp',
  help: 'Unix timestamp (seconds) of the last accepted WhatsApp webhook',
});

/**
 * `wa_channel_quality` — the channel's Meta quality rating as a number:
 * 0 unknown, 1 green, 2 yellow, 3 red. Drives the quality-red alert.
 */
export const waChannelQuality = new client.Gauge({
  name: 'wa_channel_quality',
  help: 'WhatsApp channel quality rating (0 unknown, 1 green, 2 yellow, 3 red)',
});

/**
 * `wa_messaging_tier_limit` — the channel's daily unique-recipient cap parsed
 * to a number (0 when unknown).
 */
export const waMessagingTierLimit = new client.Gauge({
  name: 'wa_messaging_tier_limit',
  help: 'WhatsApp messaging tier daily unique-recipient cap (0 if unknown)',
});

// ─── From the WhatsApp Cloud Module re-sync (13 Nov 2026) ───

/**
 * `wa_inbound_unsupported_total` — inbound messages of a type this module does
 * not model, keyed by Meta's own type string.
 *
 * These render as a placeholder bubble, so an operator sees that something
 * arrived and not what. The counter is how "which unsupported type is actually
 * worth building?" becomes answerable instead of a guess.
 */
export const waInboundUnsupportedTotal = new client.Counter({
  name: 'wa_inbound_unsupported_total',
  help: 'Inbound WhatsApp messages of an unmodelled type, by Meta type string',
  labelNames: ['type'] as const,
});

/**
 * `wa_suppression_check_failures_total` — do-not-contact lookups that errored
 * and were therefore allowed through.
 *
 * The per-send suppression check fails OPEN on purpose: a Postgres blip must
 * not silently halt every send. The cost of that choice is that a message to a
 * number on the legally-supplied do-not-contact list can go out, and until this
 * counter existed nothing anywhere recorded that it had — an operator could
 * only learn about it from the complaint. Any non-zero value here is
 * "suppressed sends may have escaped during this window", which is exactly the
 * question a compliance review asks.
 */
export const waSuppressionCheckFailuresTotal = new client.Counter({
  name: 'wa_suppression_check_failures_total',
  help: 'Do-not-contact suppression checks that errored and were failed open',
});

/**
 * `wa_webhook_rejected_total` — inbound Meta POSTs we answered 2xx to WITHOUT
 * ingesting anything, keyed by why.
 *
 * Every rejection reason on this route is something a Meta retry could never
 * fix (payload past the body limit, our own raw-body middleware misconfigured,
 * a flood past the per-minute ceiling), and Meta counts sustained non-2xx
 * towards disabling the subscription — so the route answers 200 and drops.
 * That makes the drop completely invisible from Meta's side AND from the logs
 * an operator is actually watching. This counter is the signal: any sustained
 * non-zero rate means inbound messages are being thrown away.
 *
 * reason = payload_too_large | malformed_request | raw_body_missing | rate_limited
 */
export const waWebhookRejectedTotal = new client.Counter({
  name: 'wa_webhook_rejected_total',
  help: 'Inbound WhatsApp webhook POSTs answered 2xx but dropped without ingestion, by reason',
  labelNames: ['reason'] as const,
});

/**
 * `wa_webhook_parse_failures_total` — signature-valid POSTs whose body was not
 * parseable JSON.
 *
 * The HMAC covers the RAW bytes, so a truncated or malformed delivery verifies
 * exactly like a good one; the parse failure used to collapse into an empty
 * object, which was persisted, classified 'unknown' and stamped processed. Meta
 * was told 200, never resent it, and the content was gone. The bytes are kept
 * now (eventType 'parse_error'), but a stored row nobody looks at is not a
 * signal — any non-zero rate here means inbound content is arriving in a shape
 * this deployment cannot read.
 */
export const waWebhookParseFailuresTotal = new client.Counter({
  name: 'wa_webhook_parse_failures_total',
  help: 'Signature-valid WhatsApp webhook POSTs whose body could not be parsed as JSON',
});

/**
 * `wa_automation_total` — automated replies attempted, by branch and outcome.
 * The automation layer emitted no telemetry at all: a rule that fails on every
 * single inbound looked identical to one that never matches.
 * kind = faq_menu | faq_answer | keyword | handoff | welcome | away | bot_flow
 * outcome = sent | failed | throttled | missing (a tapped FAQ row that has since
 * been deleted or deactivated — the menu stays tappable in the customer's chat
 * history forever, so this is the count of stale-menu taps) | unanswered (the
 * same stale tap, but with every FAQ retired and no fallback sentence configured,
 * so the FAQ layer had nothing to say and handed the message to the rest of the
 * ladder — a standing count here means the FAQ menu needs rebuilding)
 */
export const waAutomationTotal = new client.Counter({
  name: 'wa_automation_total',
  help: 'WhatsApp automated replies by branch and outcome',
  labelNames: ['kind', 'outcome'] as const,
});

/**
 * Visits to a tracked link (/l/:code), by what became of them: a counted
 * `click`; a `preview` (link-preview fetchers, scanners, scripts, HEAD); a
 * `repeat` (the same address and link again within 30 s); `throttled` (one
 * address past its per-minute allowance); `missing` / `disabled` codes. Every
 * visit to a real link is redirected whatever its outcome.
 */
export const waShortLinkHits = new client.Counter({
  name: 'wa_short_link_hits_total',
  help: 'Visits to WhatsApp tracked links by outcome',
  labelNames: ['outcome'] as const,
});

/**
 * `wa_media_archive_total` — inbound media archival attempts, by outcome.
 *
 * result = ok | skipped (no R2 configured) | transient (will be retried) |
 * failed (retry envelope exhausted — the customer's file is lost the moment
 * Meta's own ~30-day copy expires) | row-gone (the message was pruned or erased
 * mid-flight, so the object was binned rather than left unreferenced).
 *
 * The `failed` series is the alertable one: a broken bucket, a rotated
 * credential or a full quota produced nothing but a log line, so nobody learned
 * archival had stopped until a photo was asked for weeks later and was gone.
 */
export const waMediaArchiveTotal = new client.Counter({
  name: 'wa_media_archive_total',
  help: 'Inbound WhatsApp media archival attempts by outcome',
  labelNames: ['result'] as const,
});

/**
 * `wa_webhook_endpoint_disabled_total` — outbound subscriber endpoints taken
 * offline automatically. A silent auto-disable is indistinguishable from a
 * subscriber nobody configured, so it needs to be alertable.
 */
export const waWebhookEndpointDisabledTotal = new client.Counter({
  name: 'wa_webhook_endpoint_disabled_total',
  help: 'Outbound webhook endpoints auto-disabled, by reason',
  labelNames: ['reason'] as const,
});

/**
 * `wa_outbound_webhook_deliveries_total` — every POST we make to a subscriber,
 * keyed by event + whether the subscriber accepted it.
 *
 * Outbound delivery was recorded to Postgres and the logger only, so the one
 * number that says whether subscribers are actually receiving anything —
 * success rate — could not be graphed or alerted on; the generic BullMQ queue
 * gauges show a job completing, which happens on the last retry of a delivery
 * that never landed. Counted per ATTEMPT so it stays 1:1 with the
 * `WebhookDelivery` rows the worker writes for the same POSTs.
 */
export const waOutboundWebhookDeliveriesTotal = new client.Counter({
  name: 'wa_outbound_webhook_deliveries_total',
  help: 'Outbound webhook delivery attempts by event and outcome',
  labelNames: ['event', 'success'] as const,
});

/**
 * `wa_outbound_webhook_duration_seconds` — how long the subscriber took to
 * answer, keyed by result. Bucketed to the worker's 10s request timeout, so the
 * `+Inf` overflow is exactly "we gave up on them".
 * result = ok | error
 */
export const waOutboundWebhookDuration = new client.Histogram({
  name: 'wa_outbound_webhook_duration_seconds',
  help: 'Outbound webhook delivery latency in seconds',
  labelNames: ['result'] as const,
  buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
});

/**
 * `wa_outbound_webhook_endpoint_failures` — each endpoint's current run of
 * consecutive failed EVENTS, mirroring the stored `failureCount`.
 *
 * The disabled counter above only fires once the run reaches the auto-disable
 * threshold, which is hours of dropped events later. This is the signal that
 * makes "endpoint X has been failing for an hour" alertable while there is
 * still something to do about it.
 *
 * Maintained by the delivery worker, so it is lazily populated: a series
 * appears on that endpoint's next delivery after a restart, and is dropped when
 * a delivery finds the endpoint has been deleted.
 */
export const waOutboundWebhookEndpointFailures = new client.Gauge({
  name: 'wa_outbound_webhook_endpoint_failures',
  help: 'Consecutive failed events per outbound webhook endpoint',
  labelNames: ['webhook_id'] as const,
});

/**
 * `wa_webhook_stale` — 1 when no signed webhook has arrived inside the staleness
 * window, 0 otherwise. Set by the `wa-webhook-heartbeat` cron.
 *
 * The last-event gauge above existed but nothing consumed it, and this module IS
 * the inbox: Meta disabling the subscription (or a lapsed TLS cert) makes the
 * inbox simply go quiet, which is indistinguishable from a slow day. Meta does
 * not backfill, so every minute of undetected silence is lost messages.
 */
export const waWebhookStale = new client.Gauge({
  name: 'wa_webhook_stale',
  help: '1 when no signed WhatsApp webhook has arrived within the staleness window',
});

/**
 * `wa_webhook_unprocessed` — webhook events persisted but never processed. A
 * standing backlog means the inbound worker is stuck or deferring forever.
 */
export const waWebhookUnprocessed = new client.Gauge({
  name: 'wa_webhook_unprocessed',
  help: 'WhatsApp webhook events with no processedAt, older than 5 minutes',
});

/**
 * `wa_account_alerts_total` — Meta account-level notices (policy warnings,
 * restrictions, capability changes) by webhook field. These used to produce a
 * log line and nothing else.
 */
export const waAccountAlertsTotal = new client.Counter({
  name: 'wa_account_alerts_total',
  help: 'Meta account-level webhook notices by field',
  labelNames: ['field'] as const,
});

/**
 * `wa_inbound_side_effect_failures_total` — an enqueue that happens AFTER the
 * inbound row is committed.
 *
 * These are unrecoverable in a way the rest of the handler is not: the WAMID
 * dedup at the top of the loop skips a message already stored, so a throw here
 * abandons the whole batch and the BullMQ retry finds nothing left to do. The
 * customer's message is safe; the welcome reply or the media archive it was
 * supposed to trigger is simply gone, silently.
 */
export const waInboundSideEffectFailuresTotal = new client.Counter({
  name: 'wa_inbound_side_effect_failures_total',
  help: 'Post-commit inbound side effects that could not be enqueued, by kind',
  labelNames: ['kind'] as const,
});

export const waWebhookUnhandledTotal = new client.Counter({
  name: 'wa_webhook_unhandled_total',
  help: 'WhatsApp webhook change fields with no handler in this build',
  labelNames: ['field'] as const,
});

/**
 * `wa_retention_rows_overdue` — rows still older than their TTL once the
 * retention prune has finished, labelled by table.
 *
 * The prune drains what its wall-clock budget allows and warns when it runs out,
 * but a warn is a single line in whichever run happened to hit the wall — not
 * something anyone alerts on. "The 14-day TTL on the plaintext webhook payloads
 * is not actually being met" has to be a series, because it is a retention
 * promise the deployment either keeps or does not: a value that stays above zero
 * run after run means the prune cannot keep pace with the write rate and the
 * backlog is permanent.
 *
 * Saturates at the worker's count cap — an exact count over a table that has
 * never been drained is itself an expensive query, and anything at the cap
 * already says "far behind".
 */
export const waRetentionRowsOverdue = new client.Gauge({
  name: 'wa_retention_rows_overdue',
  help: 'Rows still older than their retention TTL after the prune ran, by table',
  labelNames: ['table'] as const,
});

/**
 * `wa_worker_leader` — 1 on the instance holding the BullMQ worker-leader lock,
 * 0 on a standby.
 *
 * Leadership was observable only as a boot-banner string, so "every replica is a
 * standby" — nobody renewing, nobody running a single worker, campaigns and
 * inbound jobs simply stopping — looked exactly like an idle queue on every
 * dashboard. Summing this gauge across replicas answers it directly: 1 is
 * healthy, 0 means no worker is processing anything, >1 means two instances are
 * both running the full worker set.
 *
 * Unlabelled on purpose — Prometheus attaches the scrape target's `instance`
 * label, so `sum(wa_worker_leader)` and `wa_worker_leader == 1` both work
 * without this process having to invent an identity for itself.
 */
export const waWorkerLeader = new client.Gauge({
  name: 'wa_worker_leader',
  help: '1 when this instance holds the BullMQ worker leader lock, 0 when standby',
});

/**
 * `wa_worker_leader_renew_failures_total` — every failed renewal of the leader
 * lock, including the tolerated ones.
 *
 * A demotion drains and restarts the whole worker set, and a campaign batch can
 * take a while to drain, so a Redis link that fails one renewal in three is
 * expensive long before it ever flips the gauge above. Counting the failures
 * makes that flapping visible while the instance still looks healthy.
 */
export const waWorkerLeaderRenewFailuresTotal = new client.Counter({
  name: 'wa_worker_leader_renew_failures_total',
  help: 'Failed renewals of the BullMQ worker leader lock',
});

/**
 * `wa_marketing_sends_total` — MARKETING template sends by the endpoint they
 * ended on (`marketing_messages` or `cloud_api`) and result (ok / error).
 *
 * Which endpoint carries marketing decides delivery optimisation, click and
 * conversion reporting and, with a maximum price, whether the send is allowed
 * at all; a failure here was visible only as a failed bubble.
 */
export const waMarketingSendsTotal = new client.Counter({
  name: 'wa_marketing_sends_total',
  help: 'WhatsApp marketing template sends by endpoint and result',
  labelNames: ['endpoint', 'result'] as const,
});

/**
 * `wa_marketing_fallback_total` — templates Meta refused on `/messages` with a
 * "use the marketing endpoint" code (131063 / 131061) and that were sent again
 * through the Marketing Messages API, by the retry's result. A steady stream
 * means every such send costs two Graph calls: switch routing on instead.
 */
export const waMarketingFallbackTotal = new client.Counter({
  name: 'wa_marketing_fallback_total',
  help: 'Templates resent through the Marketing Messages API after Meta refused /messages',
  labelNames: ['result'] as const,
});

/**
 * `wa_capi_events_total` — conversions reported to Meta's Conversions API, by
 * outcome: sent, failed (given up), skipped (nothing to match, too old, or the
 * contact was erased) and retry (left for a later attempt).
 */
export const waCapiEventsTotal = new client.Counter({
  name: 'wa_capi_events_total',
  help: "Conversions reported to Meta's Conversions API, by outcome",
  labelNames: ['outcome'] as const,
});

const CAPI_BACKLOG_TTL_MS = 60_000;
let capiBacklog: { at: number; pending: number; oldestSeconds: number } | null = null;

/**
 * The Conversions API queue, read from the database at scrape time and at most
 * once a minute per process.
 *
 * Read on scrape rather than set by the dispatch cron: the cron runs on one pod
 * at a time, so a value it set would go stale on any pod that stopped running
 * it, and an alert taking the max across pods would keep firing on it. Prisma is
 * imported here, not at the top, because this module is loaded by code (and
 * tests) that never touch the database.
 */
async function readCapiBacklog(): Promise<typeof capiBacklog> {
  if (capiBacklog && Date.now() - capiBacklog.at < CAPI_BACKLOG_TTL_MS) return capiBacklog;
  const { prisma } = await import('../config/prisma');
  const where = { metaStatus: { in: ['PENDING', 'SENDING'] } };
  const [pending, oldest] = await Promise.all([
    prisma.waConversion.count({ where }),
    prisma.waConversion.findFirst({
      where,
      orderBy: { createdAt: 'asc' },
      select: { occurredAt: true, createdAt: true },
    }),
  ]);
  const since = oldest ? (oldest.occurredAt ?? oldest.createdAt).getTime() : null;
  capiBacklog = {
    at: Date.now(),
    pending,
    oldestSeconds: since === null ? 0 : Math.max(0, Math.round((Date.now() - since) / 1000)),
  };
  return capiBacklog;
}

/** `wa_capi_pending` — conversions still waiting to be reported to Meta. */
export const waCapiPending = new client.Gauge({
  name: 'wa_capi_pending',
  help: "Conversions waiting to be reported to Meta's Conversions API",
  async collect() {
    const backlog = await readCapiBacklog().catch(() => null);
    if (backlog) this.set(backlog.pending);
  },
});

/**
 * `wa_capi_oldest_pending_seconds` — how long the oldest waiting conversion has
 * been waiting, from when it happened. Meta refuses events older than seven
 * days, so this is the clock the backlog alert watches.
 */
export const waCapiOldestPendingSeconds = new client.Gauge({
  name: 'wa_capi_oldest_pending_seconds',
  help: 'Age in seconds of the oldest conversion still waiting for Meta (refused after 7 days)',
  async collect() {
    const backlog = await readCapiBacklog().catch(() => null);
    if (backlog) this.set(backlog.oldestSeconds);
  },
});

/**
 * Report a WhatsApp-area exception to Sentry. Sentry is optional in dev — the
 * dynamic import + try/catch means a missing/unconfigured Sentry never throws.
 */
export async function captureWaException(
  err: unknown,
  extra?: Record<string, unknown>
): Promise<void> {
  try {
    const Sentry = await import('@sentry/node');
    Sentry.captureException(err, { tags: { area: 'whatsapp' }, extra });
  } catch {
    /* Sentry optional */
  }
}
