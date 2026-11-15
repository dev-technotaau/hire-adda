import { Queue } from 'bullmq';
import { Role, WebhookDeliveryStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import logger from '../../config/logger';
import { isFeatureEnabled } from '../../config/feature-flags';
import { enqueueDelivery, LEGACY_WEBHOOK_QUEUE_NAME } from '../../jobs/webhook.queue';
import { getWebhookSettings, nextAttemptDelayMs } from './settings';
import { companyHasIntegrations } from './plan';
import {
  LEGACY_SIGNATURE_HEADER,
  SIGNATURE_HEADER,
  legacySignature,
  secretOf,
  signatureHeader,
} from './signing';
import { checkUrlShape, postPinned, resolvePublicAddress } from './url-safety';
import { invalidateEndpointIndex } from './emit';
import { staffWebhookHoldReason, webhookHoldReason } from './access';

/**
 * Sending a delivery, retrying it, and the upkeep (11 Nov 2026).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A delivery row is claimed by one sender at a time (`lockedUntil`), checked
 * (the URL still on, not switched off by staff, the company's plan still
 * including Webhooks & API (plan.ts),
 * plan, and the person a company URL sends as still on the team and able to
 * see the event, or the admin a staff URL sends as still an active admin with
 * the permission its event needs: access.ts), held back when a rate limit is
 * reached (to the
 * next minute, not counted as an attempt), sent once, and recorded:
 *   - an answer in 2xx: SUCCEEDED;
 *   - anything else (another status, a redirect, a timeout, a URL that
 *     points somewhere private): RETRYING at the next time in the schedule
 *     (settings.ts, about a day over 8 attempts), then FAILED.
 * A URL whose attempts fail `autoDisableAfterFailures` times in a row is
 * switched off, its waiting deliveries cancelled, and the company told.
 * Tests are sent once and never count towards switching a URL off.
 */

const LOCK_MS = 90_000;
const DEFER_MS = 60_000;

const DONE: ReadonlySet<WebhookDeliveryStatus> = new Set([
  WebhookDeliveryStatus.SUCCEEDED,
  WebhookDeliveryStatus.FAILED,
  WebhookDeliveryStatus.CANCELLED,
]);

const USER_AGENT = 'HireAdda-Webhooks/2.0 (+https://hireadda.in/developers/webhooks)';

/** Count one attempt against a per-minute limit; true while under it. */
async function underLimit(key: string, limit: number): Promise<boolean> {
  const minuteKey = `wh:rl:${key}:${Math.floor(Date.now() / 60_000)}`;
  try {
    const n = await redis.incr(minuteKey);
    if (n === 1) await redis.expire(minuteKey, 120);
    return n <= limit;
  } catch {
    // Redis down: the queue's own limiter still caps the rate
    return true;
  }
}

async function cancel(id: string, reason: string): Promise<void> {
  await prisma.webhookDelivery.update({
    where: { id },
    data: {
      status: WebhookDeliveryStatus.CANCELLED,
      error: reason,
      completedAt: new Date(),
      nextAttemptAt: null,
      lockedUntil: null,
    },
  });
}

/** Send one delivery (the queue job). Never throws for a failed send: that's a recorded attempt. */
export async function processDelivery(deliveryId: string): Promise<void> {
  const now = new Date();
  // One sender at a time, and only when it's due
  const claimed = await prisma.webhookDelivery.updateMany({
    where: {
      id: deliveryId,
      status: { in: [WebhookDeliveryStatus.PENDING, WebhookDeliveryStatus.RETRYING] },
      OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      AND: [{ OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] }],
    },
    data: { lockedUntil: new Date(now.getTime() + LOCK_MS) },
  });
  if (claimed.count === 0) return;

  const delivery = await prisma.webhookDelivery.findUnique({
    where: { id: deliveryId },
    include: {
      webhook: {
        include: {
          company: { select: { id: true, integrityStatus: true } },
          user: { select: { role: true } },
        },
      },
    },
  });
  if (!delivery || (delivery.status && DONE.has(delivery.status))) return;
  const endpoint = delivery.webhook;

  // Still to be sent?
  if (!(await isFeatureEnabled('enableWebhooks'))) {
    return cancel(delivery.id, 'Webhooks are switched off on Hire Adda');
  }
  if (endpoint.staffDisabledAt) return cancel(delivery.id, 'Switched off by Hire Adda');
  if (!endpoint.isActive && !delivery.isTest) {
    return cancel(delivery.id, 'The URL is switched off');
  }
  const isStaffEndpoint =
    !endpoint.companyId &&
    (endpoint.user?.role === Role.ADMIN || endpoint.user?.role === Role.SUPER_ADMIN);
  if (endpoint.companyId) {
    if (endpoint.company?.integrityStatus === 'RESTRICTED') {
      return cancel(delivery.id, 'The company is restricted');
    }
    if (!(await companyHasIntegrations(endpoint.companyId))) {
      return cancel(delivery.id, "Not sent: the company's plan doesn't include webhooks");
    }
    // It sends as the person who set it up: only what they may see now (a test carries samples)
    if (!delivery.isTest) {
      const held = await webhookHoldReason(
        {
          id: endpoint.id,
          url: endpoint.url,
          userId: endpoint.userId,
          companyId: endpoint.companyId,
          events: endpoint.events,
        },
        delivery.event
      );
      if (held) return cancel(delivery.id, held);
    }
  } else if (!isStaffEndpoint) {
    return cancel(delivery.id, 'The URL belongs to no company');
  } else if (!delivery.isTest) {
    // Hire Adda's own URL: it sends as the admin who set it up, only while they
    // are an active admin holding the permission the event needs (access.ts)
    const held = await staffWebhookHoldReason({ userId: endpoint.userId }, delivery.event);
    if (held) return cancel(delivery.id, held);
  }

  const settings = await getWebhookSettings();
  // Rate limits: wait for the next minute, not an attempt
  const allowed =
    (await underLimit(`ep:${endpoint.id}`, settings.limits.perEndpointPerMinute)) &&
    (!endpoint.companyId ||
      (await underLimit(`co:${endpoint.companyId}`, settings.limits.perCompanyPerMinute))) &&
    (await underLimit('all', settings.limits.globalPerMinute));
  if (!allowed) {
    const at = new Date(Date.now() + DEFER_MS + Math.floor(Math.random() * 20_000));
    await prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: { nextAttemptAt: at, lockedUntil: null },
    });
    await enqueueDelivery(delivery.id, delivery.attempt + 1, {
      delayMs: at.getTime() - Date.now(),
      bucket: `d${at.getTime()}`,
    }).catch(() => undefined);
    return;
  }

  const attemptNo = delivery.attempt + 1;
  const body = JSON.stringify(delivery.payload);
  const t = Math.floor(Date.now() / 1000);
  const secret = secretOf(endpoint.secret);
  const secrets = [secret];
  if (
    endpoint.previousSecret &&
    endpoint.previousSecretExpiresAt &&
    endpoint.previousSecretExpiresAt > new Date()
  ) {
    secrets.push(secretOf(endpoint.previousSecret));
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'User-Agent': USER_AGENT,
    'X-HireAdda-Event': delivery.event,
    'X-HireAdda-Event-Id': delivery.eventId ?? '',
    'X-HireAdda-Delivery': delivery.id,
    'X-HireAdda-Attempt': String(attemptNo),
    [SIGNATURE_HEADER]: signatureHeader(body, t, secrets),
    // v1's headers, kept for receivers written before v2
    [LEGACY_SIGNATURE_HEADER]: legacySignature(body, secret),
    'X-Webhook-Event': delivery.event,
    'X-Webhook-Delivery': delivery.id,
  };

  // Where it goes: a public host on 443, checked now (DNS can change)
  let result: { ok: boolean; statusCode?: number; error?: string; durationMs: number };
  const shape = checkUrlShape(endpoint.url);
  if (!shape.ok) {
    result = { ok: false, error: shape.reason, durationMs: 0 };
  } else {
    const address = await resolvePublicAddress(shape.url.hostname);
    result = address.ok
      ? await postPinned({
          url: shape.url,
          address: address.address,
          family: address.family,
          headers,
          body,
          timeoutMs: settings.delivery.timeoutSeconds * 1000,
        })
      : { ok: false, error: address.reason, durationMs: 0 };
  }

  const at = new Date();
  if (result.ok) {
    await prisma.$transaction([
      prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: WebhookDeliveryStatus.SUCCEEDED,
          success: true,
          attempt: attemptNo,
          statusCode: result.statusCode ?? null,
          error: null,
          durationMs: result.durationMs,
          lastAttemptAt: at,
          completedAt: at,
          nextAttemptAt: null,
          lockedUntil: null,
        },
      }),
      prisma.webhookEndpoint.update({
        where: { id: endpoint.id },
        data: {
          lastTriggeredAt: at,
          lastSuccessAt: at,
          ...(delivery.isTest ? {} : { failureCount: 0, failingSince: null }),
        },
      }),
    ]);
    return;
  }

  const error = (result.error ?? 'Failed').slice(0, 300);
  const maxAttempts = delivery.isTest ? 1 : settings.delivery.maxAttempts;
  const finished = attemptNo >= maxAttempts;
  const nextAt = finished ? null : new Date(at.getTime() + nextAttemptDelayMs(attemptNo));
  await prisma.webhookDelivery.update({
    where: { id: delivery.id },
    data: {
      status: finished ? WebhookDeliveryStatus.FAILED : WebhookDeliveryStatus.RETRYING,
      success: false,
      attempt: attemptNo,
      statusCode: result.statusCode ?? null,
      error,
      durationMs: result.durationMs,
      lastAttemptAt: at,
      completedAt: finished ? at : null,
      nextAttemptAt: nextAt,
      lockedUntil: null,
    },
  });
  if (nextAt) {
    await enqueueDelivery(delivery.id, attemptNo + 1, {
      delayMs: nextAt.getTime() - Date.now(),
    }).catch(() => undefined);
  }
  if (delivery.isTest) {
    await prisma.webhookEndpoint
      .update({
        where: { id: endpoint.id },
        data: { lastTriggeredAt: at, lastFailureAt: at, lastError: error },
      })
      .catch(() => undefined);
    return;
  }

  const updated = await prisma.webhookEndpoint.update({
    where: { id: endpoint.id },
    data: {
      failureCount: { increment: 1 },
      failingSince: endpoint.failingSince ?? at,
      lastTriggeredAt: at,
      lastFailureAt: at,
      lastError: error,
    },
    select: { failureCount: true, isActive: true },
  });
  if (updated.isActive && updated.failureCount >= settings.delivery.autoDisableAfterFailures) {
    await autoDisable(endpoint.id, updated.failureCount, error);
  }
}

/** Switch a failing URL off, cancel what waits for it, and tell the company. */
async function autoDisable(endpointId: string, failures: number, lastError: string): Promise<void> {
  const switched = await prisma.webhookEndpoint.updateMany({
    where: { id: endpointId, isActive: true },
    data: { isActive: false, autoDisabledAt: new Date() },
  });
  if (switched.count === 0) return;
  invalidateEndpointIndex();
  await prisma.webhookDelivery.updateMany({
    where: {
      webhookId: endpointId,
      status: { in: [WebhookDeliveryStatus.PENDING, WebhookDeliveryStatus.RETRYING] },
    },
    data: {
      status: WebhookDeliveryStatus.CANCELLED,
      error: 'The URL was switched off after failing repeatedly',
      completedAt: new Date(),
      nextAttemptAt: null,
      lockedUntil: null,
    },
  });
  logger.warn(`Webhook ${endpointId} switched off after ${failures} failed attempts in a row`);
  const { AuditService } = await import('../audit.service');
  await AuditService.log({
    action: 'WEBHOOK_AUTO_DISABLE',
    entity: 'Webhook',
    entityId: endpointId,
    performedBy: null,
    reason: 'Too many failed deliveries in a row',
    details: { failures, lastError },
  }).catch(() => undefined);
  const { notifyEndpointSwitchedOff } = await import('./notify');
  await notifyEndpointSwitchedOff(endpointId, { kind: 'FAILURES', failures, lastError });
}

// ── Upkeep (scheduler.worker.ts) ───────────────────────────────────────

/**
 * Every minute: queue the deliveries that are due and not held, so a
 * delivery whose job was lost still goes out. Returns how many.
 */
export async function sweepDueDeliveries(): Promise<{ queued: number }> {
  const now = new Date();
  const due = await prisma.webhookDelivery.findMany({
    where: {
      status: { in: [WebhookDeliveryStatus.PENDING, WebhookDeliveryStatus.RETRYING] },
      nextAttemptAt: { lte: now },
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
    select: { id: true, attempt: true },
    orderBy: { nextAttemptAt: 'asc' },
    take: 500,
  });
  const bucket = `s${Math.floor(now.getTime() / 60_000)}`;
  let queued = 0;
  for (const d of due) {
    try {
      await enqueueDelivery(d.id, d.attempt + 1, { bucket });
      queued += 1;
    } catch (err) {
      logger.warn('Webhook delivery not queued by the sweep', {
        deliveryId: d.id,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return { queued };
}

/**
 * Every night: delivery records (and what was sent in them) past the
 * retention period go, and secrets kept for a rotation that expired.
 */
export async function cleanupDeliveries(): Promise<{ deleted: number; secretsCleared: number }> {
  const settings = await getWebhookSettings({ fresh: true });
  const before = new Date(Date.now() - settings.retention.deliveryDays * 86_400_000);
  let deleted = 0;
  for (let i = 0; i < 200; i++) {
    const batch = await prisma.webhookDelivery.findMany({
      where: { createdAt: { lt: before } },
      select: { id: true },
      take: 2000,
    });
    if (batch.length === 0) break;
    const res = await prisma.webhookDelivery.deleteMany({
      where: { id: { in: batch.map((b) => b.id) } },
    });
    deleted += res.count;
  }
  const cleared = await prisma.webhookEndpoint.updateMany({
    where: { previousSecretExpiresAt: { lt: new Date() } },
    data: { previousSecret: null, previousSecretExpiresAt: null },
  });
  return { deleted, secretsCleared: cleared.count };
}

/**
 * v1's queue held each endpoint's secret and message in every job, and kept
 * failed ones forever. Emptied once (the leader, on start): v2 doesn't read it.
 */
export async function clearLegacyQueueOnce(): Promise<void> {
  const flag = 'wh:legacy-queue-cleared';
  try {
    if (await redis.get(flag)) return;
    const legacy = new Queue(LEGACY_WEBHOOK_QUEUE_NAME, { connection: redis });
    try {
      await legacy.obliterate({ force: true });
    } finally {
      await legacy.close().catch(() => undefined);
    }
    await redis.set(flag, new Date().toISOString());
    logger.info(`Webhook queue ${LEGACY_WEBHOOK_QUEUE_NAME} (v1) emptied`);
  } catch (err) {
    logger.warn('v1 webhook queue not emptied (tried again on the next start)', {
      err: err instanceof Error ? err.message : err,
    });
  }
}

/** For the admin overview and the developer page: the attempt schedule, in minutes. */
export { RETRY_SCHEDULE_MINUTES } from './settings';
