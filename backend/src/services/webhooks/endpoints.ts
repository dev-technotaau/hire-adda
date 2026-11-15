import {
  Role,
  WebhookDeliveryStatus,
  type Prisma,
  type WebhookDelivery,
  type WebhookEndpoint,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import { AppError } from '../../middleware/error';
import { enqueueDelivery } from '../../jobs/webhook.queue';
import { listOrderBy, readListSort } from '../../utils/list-sort';
import type { TeamPermission } from '../../config/team-permissions';
import {
  ALL_EVENT_KEYS,
  COMPANY_EVENT_KEYS,
  TEST_EVENT,
  WHATSAPP_EVENT_KEYS,
  envelope,
  eventSpec,
  isWhatsappEvent,
  publicCatalog,
} from './catalog';
import { getWebhookSettings, RETRY_SCHEDULE_MINUTES } from './settings';
import { companyHasIntegrations, PLAN_REQUIRED_MESSAGE } from './plan';
import { newSecret, sealSecret, secretHint, secretOf, SIGNATURE_HEADER } from './signing';
import { checkWebhookUrl } from './url-safety';
import { invalidateEndpointIndex, newDeliveryId, newEventId } from './emit';
import {
  clearHeldNotice,
  describeGap,
  staffAccessView,
  eventLabels,
  eventsNeeding,
  missingForEvents,
  personAccess,
  quotedPermissions,
  teamPermissionDenied,
} from './access';

/**
 * A company's webhook URLs (Settings → Webhooks & API), 11 Nov 2026.
 *
 * URLs belong to the company: everyone there with the Integrations
 * permission (checked by the route) sees and manages all of them. Staff use
 * the same routes for their own platform URLs (no company: they receive
 * every company's events). Adding one, switching one back on, testing and
 * resending need a plan that includes Webhooks & API (plan.ts); looking,
 * switching off, rotating a secret and
 * deleting don't.
 *
 * Nobody gets more through a URL than their dashboard shows them
 * (access.ts): choosing an event needs the team permission that shows what
 * it carries, a URL sends as the person who last set its address or events
 * (`userId`), and a message's body is shown and sent again only to people
 * who may see it.
 *
 * Three scopes (13 Nov 2026):
 *  - 'company': a company's URLs, every company event;
 *  - 'staff': an admin's own platform URLs (every company's events, never the
 *    WhatsApp ones), for an admin with `integrations.manage`;
 *  - 'whatsapp': Hire Adda's URLs for the WhatsApp events, shared by everyone
 *    with `whatsapp.settings.webhooks` (WhatsApp → Webhooks; the route checks
 *    the permission). Such a URL takes WhatsApp events only.
 */

export type WebhookScope =
  | {
      kind: 'company';
      companyId: string;
      companyName: string;
      actorUserId: string;
      /** What the person may do and see in the company (their team permissions) */
      permissions: TeamPermission[];
    }
  | { kind: 'staff'; actorUserId: string }
  | { kind: 'whatsapp'; actorUserId: string };

/** WhatsApp → Webhooks: the person must hold `whatsapp.settings.webhooks` (the route checks). */
export function whatsappScope(user: { id: string }): WebhookScope {
  return { kind: 'whatsapp', actorUserId: user.id };
}

/** Whose URLs this person manages: their company's, or (staff) their own platform ones. */
export async function scopeOf(user: { id: string; role: string }): Promise<WebhookScope> {
  if (user.role === Role.ADMIN || user.role === Role.SUPER_ADMIN) {
    return { kind: 'staff', actorUserId: user.id };
  }
  const { getEmployerContext } = await import('../employer-context.service');
  const ctx = await getEmployerContext(user.id);
  if (!ctx) {
    throw new AppError(
      'Set up your company first: webhooks belong to a company.',
      403,
      'NO_COMPANY'
    );
  }
  if (ctx.status !== 'ACTIVE') {
    throw new AppError(
      'Your seat in this company is not active, so you can’t manage its webhooks.',
      403,
      'SEAT_INACTIVE'
    );
  }
  return {
    kind: 'company',
    companyId: ctx.companyId,
    companyName: ctx.companyName,
    actorUserId: user.id,
    permissions: ctx.permissions,
  };
}

function scopeWhere(scope: WebhookScope): Prisma.WebhookEndpointWhereInput {
  switch (scope.kind) {
    case 'company':
      return { companyId: scope.companyId };
    case 'whatsapp':
      // Shared: every Hire Adda URL for the WhatsApp events, whoever set it up
      return { companyId: null, events: { hasSome: WHATSAPP_EVENT_KEYS } };
    default:
      // The admin's own, which never carry the WhatsApp events
      return {
        companyId: null,
        userId: scope.actorUserId,
        NOT: { events: { hasSome: WHATSAPP_EVENT_KEYS } },
      };
  }
}

async function assertIncluded(scope: WebhookScope): Promise<void> {
  if (scope.kind === 'company' && !(await companyHasIntegrations(scope.companyId))) {
    throw new AppError(PLAN_REQUIRED_MESSAGE, 402, 'PLAN_REQUIRED');
  }
}

function urlProblem(message: string): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field: 'url', message, code: 'custom' }];
  return err;
}

function eventsProblem(message: string): AppError {
  const err = new AppError(message, 400, 'VALIDATION_ERROR') as AppError & { details?: unknown };
  err.details = [{ field: 'events', message, code: 'custom' }];
  return err;
}

const STAFF_EVENT_KEYS = ALL_EVENT_KEYS.filter((e) => !isWhatsappEvent(e));

function allowedEvents(scope: WebhookScope): readonly string[] {
  switch (scope.kind) {
    case 'company':
      return COMPANY_EVENT_KEYS;
    case 'whatsapp':
      return WHATSAPP_EVENT_KEYS;
    default:
      return STAFF_EVENT_KEYS;
  }
}

function checkEvents(scope: WebhookScope, events: string[]): string[] {
  const allowed = new Set(allowedEvents(scope));
  const unknown = events.filter((e) => !allowed.has(e));
  if (unknown.length) {
    throw eventsProblem(
      unknown.some(isWhatsappEvent) && scope.kind !== 'whatsapp'
        ? `The WhatsApp events are Hire Adda's own: their URLs are kept on WhatsApp → Webhooks (${unknown.join(', ')})`
        : `Not an event you can receive here: ${unknown.join(', ')}`
    );
  }
  const unique = [...new Set(events)];
  if (unique.length === 0) throw eventsProblem('Choose at least one event.');
  return unique;
}

/** The permissions the person lacks to see what these events carry (staff lack none). */
function lacking(scope: WebhookScope, events: readonly string[]): TeamPermission[] {
  return scope.kind === 'company' ? missingForEvents(events, scope.permissions) : [];
}

/** Refuse events whose messages carry what the person's dashboard doesn't show them. */
function assertMaySubscribe(scope: WebhookScope, events: readonly string[]): void {
  if (scope.kind !== 'company') return;
  const missing = lacking(scope, events);
  if (missing.length === 0) return;
  const refused = eventsNeeding(events, missing);
  throw teamPermissionDenied(
    `Your role at ${scope.companyName} doesn't include ${quotedPermissions(missing)}, which ${
      refused.length === 1 ? 'this event needs' : 'these events need'
    }: ${eventLabels(refused)}. Ask the company's owner or an admin if you need it.`,
    missing
  );
}

async function checkUrl(raw: string): Promise<string> {
  const result = await checkWebhookUrl(raw);
  if (!result.ok) throw urlProblem(result.reason);
  return result.url.toString();
}

/** Count against an hourly limit (tests, resends); 429 past it. */
async function hourlyLimit(key: string, limit: number, what: string): Promise<void> {
  const bucket = `wh:hl:${key}:${Math.floor(Date.now() / 3_600_000)}`;
  let n = 0;
  try {
    n = await redis.incr(bucket);
    if (n === 1) await redis.expire(bucket, 7200);
  } catch {
    return;
  }
  if (n > limit) {
    throw new AppError(
      `You can send ${limit} ${what} an hour. Try again later.`,
      429,
      'RATE_LIMITED'
    );
  }
}

const scopeKey = (scope: WebhookScope) =>
  scope.kind === 'company'
    ? `co:${scope.companyId}`
    : scope.kind === 'whatsapp'
      ? `wa:${scope.actorUserId}`
      : `st:${scope.actorUserId}`;

/** Why a URL switched off from Webhooks & API can't be switched on here. */
function staffDisabledError(scope: WebhookScope): AppError {
  return scope.kind === 'company'
    ? new AppError(
        'Hire Adda switched this URL off, so only our team can switch it back on. Contact support.',
        403,
        'WEBHOOK_STAFF_DISABLED'
      )
    : new AppError(
        'This URL was switched off in Webhooks & API, so it is switched back on there.',
        403,
        'WEBHOOK_STAFF_DISABLED'
      );
}

export type EndpointState = 'ACTIVE' | 'FAILING' | 'OFF' | 'AUTO_DISABLED' | 'STAFF_DISABLED';

export function endpointState(e: {
  isActive: boolean;
  failureCount: number;
  autoDisabledAt: Date | null;
  staffDisabledAt: Date | null;
}): EndpointState {
  if (e.staffDisabledAt) return 'STAFF_DISABLED';
  if (!e.isActive) return e.autoDisabledAt ? 'AUTO_DISABLED' : 'OFF';
  return e.failureCount > 0 ? 'FAILING' : 'ACTIVE';
}

type EndpointWithCreator = WebhookEndpoint & {
  user?: { id: string; firstName: string | null; lastName: string | null; role?: Role } | null;
};

/**
 * For the settings: whom a company URL sends as, what it holds back now and
 * why, and whether the person looking could take it over (they may see
 * everything it sends).
 */
async function accessView(scope: WebhookScope, e: WebhookEndpoint) {
  if (scope.kind === 'whatsapp') return staffAccessView(e, scope.actorUserId);
  if (scope.kind !== 'company' || !e.companyId) return null;
  const access = await personAccess(e.userId, e.companyId);
  const missing = access.active ? missingForEvents(e.events, access.permissions) : [];
  const ok = access.active && missing.length === 0;
  return {
    sendsAs: { id: e.userId, name: access.name },
    ok,
    /** Events it doesn't send now */
    heldBack: ok ? [] : access.active ? eventsNeeding(e.events, missing) : [...e.events],
    problem: ok ? null : describeGap(access, missing, 'set this URL up'),
    canTakeOver: e.userId !== scope.actorUserId && lacking(scope, e.events).length === 0,
  };
}

/** An endpoint as the settings show it: never its secret. */
export function endpointView(e: EndpointWithCreator) {
  const creatorName = e.user ? [e.user.firstName, e.user.lastName].filter(Boolean).join(' ') : '';
  return {
    id: e.id,
    url: e.url,
    description: e.description,
    events: e.events,
    isActive: e.isActive,
    state: endpointState(e),
    secretHint: e.secretHint ?? secretHint(secretOf(e.secret)),
    secretRotatedAt: e.secretRotatedAt,
    previousSecretExpiresAt:
      e.previousSecretExpiresAt && e.previousSecretExpiresAt > new Date()
        ? e.previousSecretExpiresAt
        : null,
    failureCount: e.failureCount,
    failingSince: e.failingSince,
    lastSuccessAt: e.lastSuccessAt,
    lastFailureAt: e.lastFailureAt,
    lastError: e.lastError,
    lastTriggeredAt: e.lastTriggeredAt,
    autoDisabledAt: e.autoDisabledAt,
    staffDisabledAt: e.staffDisabledAt,
    staffDisabledReason: e.staffDisabledReason,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    createdBy: e.user ? { id: e.user.id, name: creatorName || null } : null,
  };
}

const CREATOR = { select: { id: true, firstName: true, lastName: true } } as const;

async function findInScope(scope: WebhookScope, id: string) {
  const endpoint = await prisma.webhookEndpoint.findFirst({
    where: { id, ...scopeWhere(scope) },
    include: { user: CREATOR },
  });
  if (!endpoint) throw new AppError('Webhook not found', 404, 'WEBHOOK_NOT_FOUND');
  return endpoint;
}

// ── Reading ────────────────────────────────────────────────────────────

export async function listEndpoints(scope: WebhookScope, page = 1, limit = 50) {
  const settings = await getWebhookSettings();
  const cappedLimit = Math.min(Math.max(limit, 1), 100);
  const where = scopeWhere(scope);
  const [rows, total, included] = await Promise.all([
    prisma.webhookEndpoint.findMany({
      where,
      include: { user: CREATOR },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * cappedLimit,
      take: cappedLimit,
    }),
    prisma.webhookEndpoint.count({ where }),
    scope.kind === 'company' ? companyHasIntegrations(scope.companyId) : Promise.resolve(true),
  ]);
  const totalPages = Math.ceil(total / cappedLimit) || 1;
  const items = await Promise.all(
    rows.map(async (row) => ({ ...endpointView(row), access: await accessView(scope, row) }))
  );
  return {
    items,
    total,
    page,
    limit: cappedLimit,
    totalPages,
    hasMore: page < totalPages,
    scope: scope.kind,
    plan: { included },
    limits: {
      maxEndpoints: scope.kind === 'company' ? settings.limits.maxEndpointsPerCompany : null,
      used: total,
      testsPerHour: settings.limits.testsPerHour,
      resendsPerHour: settings.limits.resendsPerHour,
      maxAttempts: settings.delivery.maxAttempts,
      timeoutSeconds: settings.delivery.timeoutSeconds,
      retryScheduleMinutes: RETRY_SCHEDULE_MINUTES.slice(0, settings.delivery.maxAttempts - 1),
      autoDisableAfterFailures: settings.delivery.autoDisableAfterFailures,
      retentionDays: settings.retention.deliveryDays,
    },
  };
}

export async function getEndpoint(scope: WebhookScope, id: string) {
  const endpoint = await findInScope(scope, id);
  return { ...endpointView(endpoint), access: await accessView(scope, endpoint) };
}

/**
 * The events, with samples, and for someone in a company whether they may
 * choose each one (their role shows them what it carries).
 */
export function catalogFor(scope: WebhookScope) {
  const catalog = publicCatalog({ includeStaffOnly: scope.kind !== 'company' });
  const offered = new Set(allowedEvents(scope));
  return {
    ...catalog,
    events: catalog.events
      .filter((e) => offered.has(e.key))
      .map((e) => ({ ...e, allowed: lacking(scope, [e.key]).length === 0 })),
  };
}

// ── Changing ───────────────────────────────────────────────────────────

export const createEndpointSchema = z.object({
  body: z.object({
    url: z.string().trim().min(1, 'Enter a URL').max(2048),
    events: z.array(z.string().max(80)).min(1, 'Choose at least one event').max(50),
    description: z.string().trim().max(255).optional(),
  }),
});

export const updateEndpointSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    url: z.string().trim().min(1).max(2048).optional(),
    events: z.array(z.string().max(80)).min(1).max(50).optional(),
    description: z.string().trim().max(255).nullable().optional(),
    isActive: z.boolean().optional(),
    takeOver: z.boolean().optional(),
  }),
});

export async function createEndpoint(
  scope: WebhookScope,
  input: { url: string; events: string[]; description?: string }
) {
  await assertIncluded(scope);
  const settings = await getWebhookSettings();
  if (scope.kind === 'company') {
    const count = await prisma.webhookEndpoint.count({ where: { companyId: scope.companyId } });
    if (count >= settings.limits.maxEndpointsPerCompany) {
      throw new AppError(
        `A company can have ${settings.limits.maxEndpointsPerCompany} webhook URLs. Delete one first.`,
        409,
        'WEBHOOK_LIMIT'
      );
    }
  }
  const events = checkEvents(scope, input.events);
  assertMaySubscribe(scope, events);
  const url = await checkUrl(input.url);
  const duplicate = await prisma.webhookEndpoint.findFirst({
    where: { ...scopeWhere(scope), url },
    select: { id: true },
  });
  if (duplicate) throw urlProblem('That URL is already added: edit its events instead.');
  const secret = newSecret();
  const created = await prisma.webhookEndpoint.create({
    data: {
      userId: scope.actorUserId,
      companyId: scope.kind === 'company' ? scope.companyId : null,
      url,
      events,
      description: input.description || null,
      secret: sealSecret(secret),
      secretHint: secretHint(secret),
    },
    include: { user: CREATOR },
  });
  invalidateEndpointIndex();
  // The secret is shown this once
  return { ...endpointView(created), secret };
}

export async function updateEndpoint(
  scope: WebhookScope,
  id: string,
  input: {
    url?: string;
    events?: string[];
    description?: string | null;
    isActive?: boolean;
    /** Make it send as this person (who must see everything it sends) */
    takeOver?: boolean;
  }
) {
  const endpoint = await findInScope(scope, id);
  const data: Prisma.WebhookEndpointUpdateInput = {};
  const events = input.events !== undefined ? checkEvents(scope, input.events) : endpoint.events;
  const urlChanged = input.url !== undefined && input.url !== endpoint.url;
  const added = events.filter((e) => !endpoint.events.includes(e));
  // A new address, new events or taking it over: from now on it sends as this
  // person, so they must see everything it sends (removing events needs nothing)
  // Shared WhatsApp URLs, like a company's, send as whoever last set them
  // (everyone here holds the permission, so there is nothing more to check)
  if (scope.kind === 'whatsapp' && (urlChanged || added.length > 0 || input.takeOver)) {
    if (endpoint.userId !== scope.actorUserId) {
      data.user = { connect: { id: scope.actorUserId } };
    }
  }
  if (scope.kind === 'company' && (urlChanged || added.length > 0 || input.takeOver)) {
    const missing = lacking(scope, events);
    if (missing.length > 0) {
      assertMaySubscribe(scope, added);
      throw teamPermissionDenied(
        `This URL receives events that need ${quotedPermissions(missing)} (${eventLabels(
          eventsNeeding(events, missing)
        )}), which your role at ${scope.companyName} doesn't include. Changing its address or events, or taking it over, makes it send them as you, so only someone with that access can. Ask the company's owner or an admin.`,
        missing
      );
    }
    if (endpoint.userId !== scope.actorUserId) {
      data.user = { connect: { id: scope.actorUserId } };
    }
  }
  if (urlChanged && input.url !== undefined) {
    data.url = await checkUrl(input.url);
    const duplicate = await prisma.webhookEndpoint.findFirst({
      where: { ...scopeWhere(scope), url: data.url as string, NOT: { id } },
      select: { id: true },
    });
    if (duplicate) throw urlProblem('That URL is already added.');
  }
  if (input.events !== undefined) data.events = events;
  if (input.description !== undefined) data.description = input.description || null;
  if (input.isActive === true && !endpoint.isActive) {
    if (endpoint.staffDisabledAt) throw staffDisabledError(scope);
    await assertIncluded(scope);
    // A fresh start: the failures before don't count towards switching it off again
    Object.assign(data, {
      isActive: true,
      autoDisabledAt: null,
      failureCount: 0,
      failingSince: null,
    });
  } else if (input.isActive === false && endpoint.isActive) {
    data.isActive = false;
  }
  const updated = await prisma.webhookEndpoint.update({
    where: { id },
    data,
    include: { user: CREATOR },
  });
  invalidateEndpointIndex();
  if (data.user) await clearHeldNotice('WEBHOOK', id);
  return { ...endpointView(updated), access: await accessView(scope, updated) };
}

export async function deleteEndpoint(scope: WebhookScope, id: string): Promise<void> {
  await findInScope(scope, id);
  await prisma.webhookEndpoint.delete({ where: { id } });
  invalidateEndpointIndex();
}

const ROTATE_WINDOWS: Record<string, number> = {
  now: 0,
  '1h': 3_600_000,
  '24h': 86_400_000,
  '7d': 7 * 86_400_000,
};

export const rotateSecretSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    /** How long the old secret keeps signing too */
    expireCurrentIn: z.enum(['now', '1h', '24h', '7d']).default('24h'),
  }),
});

/** A new secret; the old one keeps signing for the window chosen. The new one is shown this once. */
export async function rotateSecret(
  scope: WebhookScope,
  id: string,
  expireCurrentIn: 'now' | '1h' | '24h' | '7d'
) {
  const endpoint = await findInScope(scope, id);
  const secret = newSecret();
  const window = ROTATE_WINDOWS[expireCurrentIn] ?? ROTATE_WINDOWS['24h'];
  const now = new Date();
  const updated = await prisma.webhookEndpoint.update({
    where: { id },
    data: {
      secret: sealSecret(secret),
      secretHint: secretHint(secret),
      secretRotatedAt: now,
      previousSecret: window > 0 ? sealSecret(secretOf(endpoint.secret)) : null,
      previousSecretExpiresAt: window > 0 ? new Date(now.getTime() + window) : null,
    },
    include: { user: CREATOR },
  });
  return { ...endpointView(updated), secret };
}

// ── Sending ────────────────────────────────────────────────────────────

export const testSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z
    .object({ event: z.string().max(80).optional() })
    .optional()
    .default({}),
});

/** Send a test: the chosen event's sample (or v1's test message), marked test: true. */
export async function sendTest(scope: WebhookScope, id: string, event?: string) {
  const endpoint = await findInScope(scope, id);
  if (endpoint.staffDisabledAt) throw staffDisabledError(scope);
  await assertIncluded(scope);
  const settings = await getWebhookSettings();
  await hourlyLimit(`test:${scopeKey(scope)}`, settings.limits.testsPerHour, 'test messages');
  let key = TEST_EVENT;
  let data: Record<string, unknown> = {
    message: 'This is a test webhook delivery from Hire Adda.',
  };
  if (event && event !== TEST_EVENT) {
    if (!allowedEvents(scope).includes(event)) throw eventsProblem(`Unknown event: ${event}`);
    key = event;
    data = eventSpec(event)?.sample() ?? data;
  }
  const createdAt = new Date();
  const id_ = newDeliveryId();
  const eventId = newEventId();
  await prisma.webhookDelivery.create({
    data: {
      id: id_,
      webhookId: endpoint.id,
      event: key,
      eventId,
      companyId: endpoint.companyId,
      payload: envelope({
        eventId,
        event: key,
        createdAt,
        test: true,
        company: scope.kind === 'company' ? { id: scope.companyId, name: scope.companyName } : null,
        data,
      }) as object,
      status: WebhookDeliveryStatus.PENDING,
      attempt: 0,
      success: false,
      isTest: true,
      requestedById: scope.actorUserId,
      nextAttemptAt: createdAt,
      createdAt,
    },
  });
  await enqueueDelivery(id_, 1).catch(() => undefined);
  return { deliveryId: id_, message: 'Test webhook queued for delivery' };
}

// ── Deliveries ─────────────────────────────────────────────────────────

const DELIVERY_STATUSES = ['PENDING', 'RETRYING', 'SUCCEEDED', 'FAILED', 'CANCELLED'] as const;

export const deliveriesQuerySchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  query: z
    .object({
      page: z.coerce.number().int().min(1).max(10_000).optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
      status: z.enum(DELIVERY_STATUSES).optional(),
      event: z.string().max(80).optional(),
      sortBy: z.string().max(40).optional(),
      sortOrder: z.enum(['asc', 'desc']).optional(),
    })
    .optional()
    .default({}),
});

type DeliveryRow = WebhookDelivery;

/** A delivery's status: v2's column, or from `success` for rows from before v2. */
function statusOf(d: Pick<DeliveryRow, 'status' | 'success'>): WebhookDeliveryStatus {
  if (d.status) return d.status;
  return d.success ? WebhookDeliveryStatus.SUCCEEDED : WebhookDeliveryStatus.FAILED;
}

export function deliveryView(d: DeliveryRow) {
  return {
    id: d.id,
    webhookId: d.webhookId,
    event: d.event,
    eventId: d.eventId,
    status: statusOf(d),
    statusCode: d.statusCode,
    attempts: d.attempt,
    error: d.error,
    durationMs: d.durationMs,
    createdAt: d.createdAt,
    lastAttemptAt: d.lastAttemptAt ?? (d.status ? null : d.createdAt),
    nextAttemptAt: d.nextAttemptAt,
    completedAt: d.completedAt,
    isTest: d.isTest,
    resendOfId: d.resendOfId,
    legacy: d.status === null,
  };
}

/** The filter for a status, counting rows from before v2 by `success`. */
export function deliveryStatusWhere(status?: string): Prisma.WebhookDeliveryWhereInput {
  if (!status) return {};
  if (status === 'SUCCEEDED') {
    return { OR: [{ status: WebhookDeliveryStatus.SUCCEEDED }, { status: null, success: true }] };
  }
  if (status === 'FAILED') {
    return { OR: [{ status: WebhookDeliveryStatus.FAILED }, { status: null, success: false }] };
  }
  return { status: status as WebhookDeliveryStatus };
}

export const DELIVERY_SORTS = {
  createdAt: (o: 'asc' | 'desc') => ({ createdAt: o }),
  event: (o: 'asc' | 'desc') => ({ event: o }),
  status: (o: 'asc' | 'desc') => ({ status: o }),
  attempts: (o: 'asc' | 'desc') => ({ attempt: o }),
  statusCode: (o: 'asc' | 'desc') => ({ statusCode: o }),
  durationMs: (o: 'asc' | 'desc') => ({ durationMs: o }),
} satisfies Record<string, (o: 'asc' | 'desc') => Prisma.WebhookDeliveryOrderByWithRelationInput>;

export async function listDeliveriesOf(
  webhookId: string,
  query: {
    page?: number;
    limit?: number;
    status?: string;
    event?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
  }
) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const where: Prisma.WebhookDeliveryWhereInput = {
    webhookId,
    ...(query.event ? { event: query.event } : {}),
    ...deliveryStatusWhere(query.status),
  };
  const orderBy = listOrderBy<Prisma.WebhookDeliveryOrderByWithRelationInput>(
    readListSort(query as Record<string, unknown>),
    DELIVERY_SORTS,
    { createdAt: 'desc' },
    (o) => ({ id: o })
  );
  const [rows, total] = await Promise.all([
    prisma.webhookDelivery.findMany({ where, orderBy, skip: (page - 1) * limit, take: limit }),
    prisma.webhookDelivery.count({ where }),
  ]);
  const totalPages = Math.ceil(total / limit) || 1;
  return {
    items: rows.map(deliveryView),
    total,
    page,
    limit,
    totalPages,
    hasMore: page < totalPages,
  };
}

export async function listDeliveries(
  scope: WebhookScope,
  id: string,
  query: Parameters<typeof listDeliveriesOf>[1]
) {
  await findInScope(scope, id);
  return listDeliveriesOf(id, query);
}

/** A delivery in full: what was sent, the headers it carried and its outcome. */
export function deliveryDetail(
  d: DeliveryRow,
  endpoint: { url: string },
  opts: { withPayload: boolean } = { withPayload: true }
) {
  const v2 = d.status !== null;
  return {
    ...deliveryView(d),
    request: {
      method: 'POST',
      url: endpoint.url,
      headers: v2
        ? {
            'Content-Type': 'application/json; charset=utf-8',
            'User-Agent': 'HireAdda-Webhooks/2.0',
            'X-HireAdda-Event': d.event,
            'X-HireAdda-Event-Id': d.eventId ?? '',
            'X-HireAdda-Delivery': d.id,
            'X-HireAdda-Attempt': String(Math.max(d.attempt, 1)),
            [SIGNATURE_HEADER]: 't=<unix seconds>,v1=<HMAC-SHA256 of "t.body" with your secret>',
          }
        : { 'Content-Type': 'application/json', 'X-Webhook-Event': d.event },
      body: opts.withPayload ? d.payload : null,
    },
  };
}

export async function getDelivery(scope: WebhookScope, id: string, deliveryId: string) {
  const endpoint = await findInScope(scope, id);
  const d = await prisma.webhookDelivery.findFirst({ where: { id: deliveryId, webhookId: id } });
  if (!d) throw new AppError('Delivery not found', 404, 'DELIVERY_NOT_FOUND');
  // What was sent, only to someone whose dashboard shows it (a test carries samples)
  const missing = d.isTest ? [] : lacking(scope, [d.event]);
  if (missing.length === 0) return deliveryDetail(d, endpoint);
  return {
    ...deliveryDetail(d, endpoint, { withPayload: false }),
    payloadHidden: true,
    payloadHiddenReason: `What was sent is hidden: it needs ${quotedPermissions(missing)}, which your role doesn't include.`,
  };
}

/** Send a delivery again (a new delivery with the same message and event id). */
export async function resendDeliveryFor(
  endpoint: { id: string; companyId: string | null; staffDisabledAt: Date | null },
  deliveryId: string,
  actorUserId: string,
  opts: { companyName?: string | null } = {}
) {
  if (endpoint.staffDisabledAt) {
    throw new AppError(
      endpoint.companyId
        ? 'Hire Adda switched this URL off.'
        : 'This URL was switched off in Webhooks & API.',
      403,
      'WEBHOOK_STAFF_DISABLED'
    );
  }
  const original = await prisma.webhookDelivery.findFirst({
    where: { id: deliveryId, webhookId: endpoint.id },
  });
  if (!original) throw new AppError('Delivery not found', 404, 'DELIVERY_NOT_FOUND');
  const createdAt = new Date();
  // A delivery from before v2 kept only the data: wrapped in today's envelope
  const payload =
    original.status === null
      ? envelope({
          eventId: newEventId(),
          event: original.event,
          createdAt: original.createdAt,
          test: original.event === TEST_EVENT,
          company:
            endpoint.companyId && opts.companyName
              ? { id: endpoint.companyId, name: opts.companyName }
              : null,
          data: (original.payload ?? {}) as Record<string, unknown>,
        })
      : original.payload;
  const id = newDeliveryId();
  await prisma.webhookDelivery.create({
    data: {
      id,
      webhookId: endpoint.id,
      event: original.event,
      eventId: original.eventId ?? (payload as { id?: string })?.id ?? newEventId(),
      companyId: endpoint.companyId ?? original.companyId,
      payload: payload as object,
      status: WebhookDeliveryStatus.PENDING,
      attempt: 0,
      success: false,
      isTest: original.isTest,
      resendOfId: original.id,
      requestedById: actorUserId,
      nextAttemptAt: createdAt,
      createdAt,
    },
  });
  await enqueueDelivery(id, 1).catch(() => undefined);
  return { deliveryId: id };
}

export async function resendDelivery(scope: WebhookScope, id: string, deliveryId: string) {
  const endpoint = await findInScope(scope, id);
  if (scope.kind === 'company') {
    const original = await prisma.webhookDelivery.findFirst({
      where: { id: deliveryId, webhookId: id },
      select: { event: true, isTest: true },
    });
    const missing = original && !original.isTest ? lacking(scope, [original.event]) : [];
    if (missing.length > 0) {
      throw teamPermissionDenied(
        `Your role at ${scope.companyName} doesn't include ${quotedPermissions(missing)}, which this message needs. Ask the company's owner or an admin if you need it.`,
        missing
      );
    }
  }
  await assertIncluded(scope);
  const settings = await getWebhookSettings();
  await hourlyLimit(`resend:${scopeKey(scope)}`, settings.limits.resendsPerHour, 'resends');
  return resendDeliveryFor(endpoint, deliveryId, scope.actorUserId, {
    companyName: scope.kind === 'company' ? scope.companyName : null,
  });
}
