/**
 * Meta Conversions API for business messaging: report a recorded conversion
 * back to Meta so Ads Manager can credit the click-to-WhatsApp ad that started
 * the conversation, and optimise the ad for people likely to buy.
 *
 * A conversion was only ever stored here, so Meta saw clicks and never sales,
 * and an ad optimised for conversions had nothing to learn from.
 *
 * Matching, best first:
 *  - the ad click id (`ctwa_clid`) Meta put on the conversation's first message;
 *  - otherwise, when a Facebook Page is configured, the customer's number,
 *    SHA-256 hashed (Meta matches it against the last seven days of ad
 *    interactions; not guaranteed).
 * A conversion with neither is marked SKIPPED, not sent.
 *
 * Delivery: a conversion is queued (PENDING) when it is recorded, tried at once,
 * and retried by the `wa-capi-dispatch` cron with backoff. Each row is claimed
 * before it is sent, so a conversion is never sent twice — Meta does not
 * de-duplicate these events.
 */
import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { graphRequest } from './whatsapp-graph';
import { wabaAccess } from './whatsapp-waba';
import { getWaSettings } from './whatsapp-settings.service';
import { waCapiEventsTotal } from '../utils/whatsapp-metrics';

/* eslint-disable @typescript-eslint/no-explicit-any -- Meta's response shapes */

export const CAPI_EVENTS = [
  'Purchase',
  'LeadSubmitted',
  'InitiateCheckout',
  'AddToCart',
  'ViewContent',
  'OrderCreated',
  'OrderShipped',
  'OrderDelivered',
  'OrderCanceled',
  'OrderReturned',
  'CartAbandoned',
  'QualifiedLead',
  'RatingProvided',
  'ReviewProvided',
] as const;
export type CapiEvent = (typeof CAPI_EVENTS)[number];

export type CapiStatus = 'PENDING' | 'SENDING' | 'SENT' | 'FAILED' | 'SKIPPED';

/** Attempts before a conversion is given up on */
export const CAPI_MAX_ATTEMPTS = 8;
/** Meta accepts events up to seven days old */
const MAX_EVENT_AGE_MS = 7 * 86_400_000;
/** A claim older than this was abandoned by a crashed process */
const STALE_CLAIM_MS = 10 * 60_000;
/** Conversions one cron run sends at most… */
const DISPATCH_MAX_PER_RUN = 500;
/** …and for at most this long, so a run ends before the next one starts */
const DISPATCH_BUDGET_MS = 4 * 60_000;

/** Minutes to wait before attempt n+1: 1, 5, 15, 60, 180, 360, 720 */
const BACKOFF_MIN = [1, 5, 15, 60, 180, 360, 720];

/**
 * The conversions whose wait is over: never tried, or tried n times and last
 * tried at least the backoff for n ago.
 *
 * Chosen by the database. The cron used to read the 300 oldest PENDING rows and
 * skip the ones still backing off, so after a Meta outage a page of rows waiting
 * out a long backoff hid every newer one behind it for about a day — long enough
 * for some to pass Meta's seven-day limit and be dropped.
 */
export function dueConversionsWhere(now: number): Prisma.WaConversionWhereInput {
  const last = BACKOFF_MIN[BACKOFF_MIN.length - 1];
  return {
    metaStatus: 'PENDING',
    OR: [
      { metaAttempts: 0 },
      { metaSentAt: null },
      ...BACKOFF_MIN.map((minutes, i) => ({
        metaAttempts: i + 1,
        metaSentAt: { lte: new Date(now - minutes * 60_000) },
      })),
      {
        metaAttempts: { gt: BACKOFF_MIN.length },
        metaSentAt: { lte: new Date(now - last * 60_000) },
      },
    ],
  };
}

export function isCapiEvent(v: unknown): v is CapiEvent {
  return typeof v === 'string' && (CAPI_EVENTS as readonly string[]).includes(v);
}

const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

/** Erasure rewrites a contact's number to `erased:<id>` (whatsapp-contact.service) */
const isErasedPhone = (phone: string | null | undefined): boolean =>
  Boolean(phone?.startsWith('erased:'));

/**
 * The digits Meta can match a number on: a full international number, 8 to 15
 * digits with no leading zero. Anything else is not sent: hashing whatever
 * digits a value happens to contain (the id inside an erasure tombstone, say)
 * reports an event Meta can never match.
 */
function matchablePhoneDigits(phone: string | null | undefined): string | null {
  if (!phone || isErasedPhone(phone)) return null;
  const digits = phone.replace(/\D/g, '');
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/** Hire Adda: every outcome is counted for Prometheus (wa_capi_events_total) */
function countOutcome(outcome: 'sent' | 'failed' | 'skipped' | 'retry'): void {
  waCapiEventsTotal.inc({ outcome });
}

// ── Settings ─────────────────────────────────────────────────────────────────

export interface WaCapiStatus {
  enabled: boolean;
  datasetId: string | null;
  pageId: string | null;
  defaultEvent: CapiEvent;
  currency: string;
  counts: Record<CapiStatus, number>;
  lastSentAt: string | null;
  lastError: string | null;
}

export async function getCapiStatus(): Promise<WaCapiStatus> {
  const s = await getWaSettings();
  const [groups, last, lastFailed] = await Promise.all([
    prisma.waConversion.groupBy({
      by: ['metaStatus'],
      where: { metaStatus: { not: null } },
      _count: { _all: true },
    }),
    prisma.waConversion.findFirst({
      where: { metaStatus: 'SENT' },
      orderBy: { metaSentAt: 'desc' },
      select: { metaSentAt: true },
    }),
    prisma.waConversion.findFirst({
      where: { metaStatus: 'FAILED' },
      orderBy: { metaSentAt: 'desc' },
      select: { metaError: true },
    }),
  ]);
  const counts: Record<CapiStatus, number> = {
    PENDING: 0,
    SENDING: 0,
    SENT: 0,
    FAILED: 0,
    SKIPPED: 0,
  };
  for (const g of groups) {
    if (g.metaStatus && g.metaStatus in counts) counts[g.metaStatus as CapiStatus] = g._count._all;
  }
  return {
    enabled: s.capiEnabled,
    datasetId: s.capiDatasetId,
    pageId: s.capiPageId,
    defaultEvent: isCapiEvent(s.capiDefaultEvent) ? s.capiDefaultEvent : 'Purchase',
    currency: s.capiCurrency,
    counts,
    lastSentAt: last?.metaSentAt?.toISOString() ?? null,
    lastError: lastFailed?.metaError ?? null,
  };
}

/**
 * The account's dataset, created when it has none. Meta keeps one dataset per
 * WhatsApp Business Account; asking again returns the same id.
 */
async function resolveDataset(wabaId: string, token: string, create: boolean): Promise<string> {
  const errors = {
    10: 'The access token lacks whatsapp_business_manage_events — add it to the system user',
    200: 'The access token lacks whatsapp_business_manage_events — add it to the system user',
  };
  const pick = (r: any): string | null => {
    const id = r?.id ?? (Array.isArray(r?.data) ? r.data[0]?.id : null);
    return id ? String(id) : null;
  };
  const existing = pick(await graphRequest({ path: `${wabaId}/dataset`, token, errors }));
  if (existing) return existing;
  if (!create) {
    throw new AppError('No dataset exists for this account yet', 404, 'WA_CAPI_NO_DATASET');
  }
  const created = pick(
    await graphRequest({
      method: 'POST',
      path: `${wabaId}/dataset`,
      token,
      errors,
      errorCode: 'WA_CAPI_DATASET_FAILED',
    })
  );
  if (!created) throw new AppError('Meta did not return a dataset', 502, 'WA_CAPI_DATASET_FAILED');
  return created;
}

/** Find (or create) the dataset and keep its id; the first step of switching on. */
export async function connectCapiDataset(channelId?: string): Promise<WaCapiStatus> {
  const { wabaId, token } = await wabaAccess(channelId);
  const datasetId = await resolveDataset(wabaId, token, true);
  await prisma.waSettings.upsert({
    where: { id: 'default' },
    create: { id: 'default', capiDatasetId: datasetId },
    update: { capiDatasetId: datasetId },
  });
  datasetCache.clear();
  return getCapiStatus();
}

export async function updateCapiSettings(patch: {
  enabled?: boolean;
  pageId?: string | null;
  defaultEvent?: CapiEvent;
  currency?: string;
}): Promise<WaCapiStatus> {
  const s = await getWaSettings();
  if (patch.enabled === true && !s.capiDatasetId) {
    throw new AppError(
      'Connect the Meta dataset before switching the Conversions API on',
      400,
      'WA_CAPI_NO_DATASET'
    );
  }
  await prisma.waSettings.update({
    where: { id: 'default' },
    data: {
      ...(patch.enabled !== undefined ? { capiEnabled: patch.enabled } : {}),
      ...(patch.pageId !== undefined ? { capiPageId: patch.pageId || null } : {}),
      ...(patch.defaultEvent ? { capiDefaultEvent: patch.defaultEvent } : {}),
      ...(patch.currency ? { capiCurrency: patch.currency.toUpperCase() } : {}),
    },
  });
  return getCapiStatus();
}

// ── Queueing ─────────────────────────────────────────────────────────────────

/**
 * Queue a just-recorded conversion for Meta when the Conversions API is on, and
 * try it straight away. Never throws: a conversion is recorded whether or not
 * Meta hears about it.
 */
export async function queueConversionForMeta(
  conversionId: string,
  eventName?: string | null
): Promise<void> {
  try {
    const s = await getWaSettings();
    if (!s.capiEnabled) return;
    const event = isCapiEvent(eventName)
      ? eventName
      : isCapiEvent(s.capiDefaultEvent)
        ? s.capiDefaultEvent
        : 'Purchase';
    await prisma.waConversion.update({
      where: { id: conversionId },
      data: { metaEventName: event, metaStatus: 'PENDING', metaAttempts: 0, metaError: null },
    });
    void dispatchConversion(conversionId).catch((e) =>
      logger.warn(`Conversions API: send of ${conversionId} failed: ${(e as Error).message}`)
    );
  } catch (e) {
    logger.warn(`Conversions API: could not queue ${conversionId}: ${(e as Error).message}`);
  }
}

/** Send a conversion again (operator), whatever happened before. */
export async function resendConversion(conversionId: string) {
  const s = await getWaSettings();
  if (!s.capiEnabled) {
    throw new AppError('The Conversions API is switched off', 400, 'WA_CAPI_DISABLED');
  }
  const row = await prisma.waConversion.findUnique({
    where: { id: conversionId },
    include: { contact: { select: { phone: true } } },
  });
  if (!row) throw new AppError('Conversion not found', 404, 'WA_CONVERSION_NOT_FOUND');
  if (row.metaStatus === 'SENT') {
    throw new AppError(
      'Meta already has this conversion — sending it again would count it twice',
      409,
      'WA_CAPI_ALREADY_SENT'
    );
  }
  if (isErasedPhone(row.contact?.phone)) {
    throw new AppError(
      'The contact asked to be erased, so nothing about them is reported to Meta',
      409,
      'WA_CAPI_CONTACT_ERASED'
    );
  }
  await prisma.waConversion.update({
    where: { id: conversionId },
    data: {
      metaStatus: 'PENDING',
      metaAttempts: 0,
      metaError: null,
      metaSentAt: null,
      ...(row.metaEventName ? {} : { metaEventName: s.capiDefaultEvent ?? 'Purchase' }),
    },
  });
  await dispatchConversion(conversionId);
  return prisma.waConversion.findUniqueOrThrow({ where: { id: conversionId } });
}

// ── Sending ──────────────────────────────────────────────────────────────────

const DATASET_CACHE_MS = 60 * 60_000;
const datasetCache = new Map<string, { id: string; at: number }>();

async function datasetFor(wabaId: string, token: string, configured: string | null) {
  const cached = datasetCache.get(wabaId);
  if (cached && Date.now() - cached.at < DATASET_CACHE_MS) return cached.id;
  // The configured dataset belongs to the default account; another number's
  // account has its own, found (or made) the same way
  let id: string;
  try {
    id = await resolveDataset(wabaId, token, true);
  } catch (e) {
    if (!configured) throw e;
    id = configured;
  }
  datasetCache.set(wabaId, { id, at: Date.now() });
  return id;
}

/** The number the contact last spoke to, for the account the event belongs to */
async function contactChannelId(contactId: string): Promise<string | undefined> {
  const conv = await prisma.waConversation
    .findFirst({
      where: { contactId },
      orderBy: { lastMessageAt: { sort: 'desc', nulls: 'last' } },
      select: { channelId: true },
    })
    .catch(() => null);
  return conv?.channelId ?? undefined;
}

async function settle(id: string, data: Record<string, unknown>) {
  await prisma.waConversion.update({ where: { id }, data }).catch(() => {});
}

/**
 * Claim one conversion and send it. The claim (PENDING → SENDING) is atomic, so
 * the immediate attempt and the cron can never both send the same row.
 */
export async function dispatchConversion(conversionId: string): Promise<CapiStatus | null> {
  const claimed = await prisma.waConversion.updateMany({
    where: { id: conversionId, metaStatus: 'PENDING' },
    data: { metaStatus: 'SENDING', metaSentAt: new Date() },
  });
  if (!claimed.count) return null;

  const row = await prisma.waConversion.findUnique({
    where: { id: conversionId },
    include: {
      contact: { select: { id: true, phone: true, ctwaClid: true } },
    },
  });
  if (!row) return null;
  const attempts = row.metaAttempts + 1;
  const s = await getWaSettings();

  // Erased since the conversion was recorded: nothing about the person goes to
  // Meta. Erasure also cancels what is queued, so this catches a conversion
  // recorded for the contact afterwards, or one claimed while erasure ran.
  if (isErasedPhone(row.contact?.phone)) {
    await settle(row.id, {
      metaStatus: 'SKIPPED',
      metaAttempts: attempts,
      metaError: 'The contact asked to be erased',
    });
    countOutcome('skipped');
    return 'SKIPPED';
  }
  const occurredAt = row.occurredAt ?? row.createdAt;
  if (Date.now() - occurredAt.getTime() > MAX_EVENT_AGE_MS) {
    await settle(row.id, {
      metaStatus: 'SKIPPED',
      metaAttempts: attempts,
      metaError: 'Older than seven days — Meta does not accept it',
    });
    countOutcome('skipped');
    return 'SKIPPED';
  }
  const clid = row.contact?.ctwaClid ?? null;
  const phoneDigits = matchablePhoneDigits(row.contact?.phone);
  if (!clid && !(s.capiPageId && phoneDigits)) {
    await settle(row.id, {
      metaStatus: 'SKIPPED',
      metaAttempts: attempts,
      metaError: row.contact
        ? 'No ad click id, and no Facebook Page set for number matching'
        : 'No contact to match',
    });
    countOutcome('skipped');
    return 'SKIPPED';
  }

  try {
    const { wabaId, token } = await wabaAccess(
      row.contact ? await contactChannelId(row.contact.id) : undefined
    );
    const datasetId = await datasetFor(wabaId, token, s.capiDatasetId);
    const userData: Record<string, unknown> = { whatsapp_business_account_id: wabaId };
    if (clid) {
      userData.ctwa_clid = clid;
    } else {
      userData.page_id = s.capiPageId;
      userData.ph = [sha256(phoneDigits as string)];
    }
    const event = isCapiEvent(row.metaEventName) ? row.metaEventName : 'Purchase';
    const res = await graphRequest({
      method: 'POST',
      path: `${datasetId}/events`,
      token,
      body: {
        data: [
          {
            event_name: event,
            event_time: Math.floor(occurredAt.getTime() / 1000),
            action_source: 'business_messaging',
            messaging_channel: 'whatsapp',
            user_data: userData,
            ...(row.valuePaise != null
              ? { custom_data: { currency: s.capiCurrency, value: row.valuePaise / 100 } }
              : {}),
          },
        ],
      },
      errorCode: 'WA_CAPI_SEND_FAILED',
    });
    const received = Number(res?.events_received);
    if (Number.isFinite(received) && received < 1) {
      throw new Error('Meta received no event');
    }
    await settle(row.id, {
      metaStatus: 'SENT',
      metaAttempts: attempts,
      metaSentAt: new Date(),
      metaError: null,
      metaEventName: event,
    });
    countOutcome('sent');
    return 'SENT';
  } catch (e) {
    const message = (e as Error).message.slice(0, 500);
    // A refusal Meta will repeat (an invalid request) is not retried. Meta can
    // answer throttling with a 400 as well, and that used to drop the conversion
    // for good; its own verdict (`transient`, see GraphError) decides instead.
    const err = e as { statusCode?: number; transient?: boolean };
    const permanent =
      attempts >= CAPI_MAX_ATTEMPTS || (err.statusCode === 400 && err.transient !== true);
    await settle(row.id, {
      metaStatus: permanent ? 'FAILED' : 'PENDING',
      metaAttempts: attempts,
      metaError: message,
      metaSentAt: new Date(),
    });
    countOutcome(permanent ? 'failed' : 'retry');
    return permanent ? 'FAILED' : 'PENDING';
  }
}

/**
 * Cron (`wa-capi-dispatch`, every 5 minutes): send what is due, oldest first
 * (nearest Meta's seven-day limit), and release claims a crashed process
 * abandoned. Only rows whose backoff is over are read (dueConversionsWhere), up
 * to DISPATCH_MAX_PER_RUN within DISPATCH_BUDGET_MS.
 */
export async function dispatchPendingConversions(): Promise<{ sent: number; failed: number }> {
  const s = await getWaSettings();
  if (!s.capiEnabled) return { sent: 0, failed: 0 };
  await prisma.waConversion.updateMany({
    where: { metaStatus: 'SENDING', metaSentAt: { lt: new Date(Date.now() - STALE_CLAIM_MS) } },
    data: { metaStatus: 'PENDING' },
  });
  const deadline = Date.now() + DISPATCH_BUDGET_MS;
  const due = await prisma.waConversion.findMany({
    where: dueConversionsWhere(Date.now()),
    orderBy: { createdAt: 'asc' },
    take: DISPATCH_MAX_PER_RUN,
    select: { id: true },
  });
  let sent = 0;
  let failed = 0;
  for (const row of due) {
    if (Date.now() >= deadline) break;
    const outcome = await dispatchConversion(row.id);
    if (outcome === 'SENT') sent += 1;
    if (outcome === 'FAILED') failed += 1;
  }
  if (failed) logger.warn(`Conversions API: ${failed} conversion(s) could not be sent to Meta`);
  return { sent, failed };
}
