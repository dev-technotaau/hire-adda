import { WebhookDeliveryStatus, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { listOrderBy, readListSort } from '../../utils/list-sort';
import { companyHasIntegrations } from './plan';
import { invalidateEndpointIndex } from './emit';
import { deliveryDetail, endpointView, listDeliveriesOf, resendDeliveryFor } from './endpoints';
import { apiKeyView } from './api-keys';
import { getWebhookSettings, RETRY_SCHEDULE_MINUTES } from './settings';

/**
 * Super Admin → Webhooks (11 Nov 2026): every company's webhook URLs and API
 * keys. Staff see how each URL is doing and its deliveries, switch a URL off
 * (the company can't switch it back on, and is told why) or on again,
 * resend, revoke a key, and set the limits. What a delivery sent (it can
 * hold candidates' contact details) needs its own permission.
 */

const STATES = ['ACTIVE', 'FAILING', 'OFF', 'AUTO_DISABLED', 'STAFF_DISABLED'] as const;

export const adminEndpointsQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  q: z.string().trim().max(200).optional(),
  state: z.enum(STATES).optional(),
  companyId: z.string().max(64).optional(),
  sortBy: z.string().max(40).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
});

function stateWhere(state?: (typeof STATES)[number]): Prisma.WebhookEndpointWhereInput {
  switch (state) {
    case 'ACTIVE':
      return { isActive: true, staffDisabledAt: null, failureCount: 0 };
    case 'FAILING':
      return { isActive: true, staffDisabledAt: null, failureCount: { gt: 0 } };
    case 'OFF':
      return { isActive: false, autoDisabledAt: null, staffDisabledAt: null };
    case 'AUTO_DISABLED':
      return { isActive: false, autoDisabledAt: { not: null }, staffDisabledAt: null };
    case 'STAFF_DISABLED':
      return { staffDisabledAt: { not: null } };
    default:
      return {};
  }
}

const ENDPOINT_SORTS = {
  createdAt: (o: 'asc' | 'desc') => ({ createdAt: o }),
  url: (o: 'asc' | 'desc') => ({ url: o }),
  failureCount: (o: 'asc' | 'desc') => ({ failureCount: o }),
  lastFailureAt: (o: 'asc' | 'desc') => ({ lastFailureAt: { sort: o, nulls: 'last' as const } }),
  lastSuccessAt: (o: 'asc' | 'desc') => ({ lastSuccessAt: { sort: o, nulls: 'last' as const } }),
  company: (o: 'asc' | 'desc') => ({ company: { companyName: o } }),
} satisfies Record<string, (o: 'asc' | 'desc') => Prisma.WebhookEndpointOrderByWithRelationInput>;

const CREATOR = { select: { id: true, firstName: true, lastName: true, role: true } } as const;
const COMPANY = { select: { id: true, companyName: true, slug: true } } as const;

/** Deliveries of these URLs in the last 24 hours, by outcome. */
async function last24h(ids: string[]) {
  const out = new Map<string, { succeeded: number; failed: number; waiting: number }>();
  if (ids.length === 0) return out;
  const rows = await prisma.webhookDelivery.groupBy({
    by: ['webhookId', 'status'],
    where: { webhookId: { in: ids }, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
    _count: { _all: true },
  });
  for (const r of rows) {
    const cur = out.get(r.webhookId) ?? { succeeded: 0, failed: 0, waiting: 0 };
    if (r.status === WebhookDeliveryStatus.SUCCEEDED) cur.succeeded += r._count._all;
    else if (r.status === WebhookDeliveryStatus.FAILED) cur.failed += r._count._all;
    else if (
      r.status === WebhookDeliveryStatus.PENDING ||
      r.status === WebhookDeliveryStatus.RETRYING
    ) {
      cur.waiting += r._count._all;
    }
    out.set(r.webhookId, cur);
  }
  return out;
}

export async function adminOverview() {
  const since = new Date(Date.now() - 86_400_000);
  const [total, active, failing, autoDisabled, staffDisabled, byStatus, keys, settings] =
    await Promise.all([
      prisma.webhookEndpoint.count(),
      prisma.webhookEndpoint.count({ where: stateWhere('ACTIVE') }),
      prisma.webhookEndpoint.count({ where: stateWhere('FAILING') }),
      prisma.webhookEndpoint.count({ where: stateWhere('AUTO_DISABLED') }),
      prisma.webhookEndpoint.count({ where: stateWhere('STAFF_DISABLED') }),
      prisma.webhookDelivery.groupBy({
        by: ['status'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
      prisma.apiKey.count({
        where: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      }),
      getWebhookSettings(),
    ]);
  const count = (s: WebhookDeliveryStatus) =>
    byStatus.find((r) => r.status === s)?._count._all ?? 0;
  return {
    endpoints: { total, active, failing, autoDisabled, staffDisabled },
    deliveries24h: {
      succeeded: count(WebhookDeliveryStatus.SUCCEEDED),
      failed: count(WebhookDeliveryStatus.FAILED),
      waiting: count(WebhookDeliveryStatus.PENDING) + count(WebhookDeliveryStatus.RETRYING),
      cancelled: count(WebhookDeliveryStatus.CANCELLED),
    },
    apiKeys: { active: keys },
    settings,
    retryScheduleMinutes: RETRY_SCHEDULE_MINUTES.slice(0, settings.delivery.maxAttempts - 1),
  };
}

export async function adminListEndpoints(query: z.infer<typeof adminEndpointsQuery>) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 25;
  const where: Prisma.WebhookEndpointWhereInput = {
    ...stateWhere(query.state),
    ...(query.companyId ? { companyId: query.companyId } : {}),
    ...(query.q
      ? {
          OR: [
            { url: { contains: query.q, mode: 'insensitive' } },
            { description: { contains: query.q, mode: 'insensitive' } },
            { company: { companyName: { contains: query.q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
  const orderBy = listOrderBy<Prisma.WebhookEndpointOrderByWithRelationInput>(
    readListSort(query as Record<string, unknown>),
    ENDPOINT_SORTS,
    { createdAt: 'desc' },
    (o) => ({ id: o })
  );
  const [rows, total] = await Promise.all([
    prisma.webhookEndpoint.findMany({
      where,
      include: { user: CREATOR, company: COMPANY },
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.webhookEndpoint.count({ where }),
  ]);
  const counts = await last24h(rows.map((r) => r.id));
  return {
    items: rows.map((r) => ({
      ...endpointView(r),
      company: r.company
        ? { id: r.company.id, name: r.company.companyName, slug: r.company.slug }
        : null,
      staffEndpoint: !r.companyId,
      last24h: counts.get(r.id) ?? { succeeded: 0, failed: 0, waiting: 0 },
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

async function findEndpoint(id: string) {
  const endpoint = await prisma.webhookEndpoint.findUnique({
    where: { id },
    include: { user: CREATOR, company: COMPANY },
  });
  if (!endpoint) throw new AppError('Webhook not found', 404, 'WEBHOOK_NOT_FOUND');
  return endpoint;
}

export async function adminGetEndpoint(id: string) {
  const e = await findEndpoint(id);
  const [counts, included] = await Promise.all([
    last24h([e.id]),
    e.companyId ? companyHasIntegrations(e.companyId) : Promise.resolve(true),
  ]);
  return {
    ...endpointView(e),
    company: e.company
      ? { id: e.company.id, name: e.company.companyName, slug: e.company.slug }
      : null,
    staffEndpoint: !e.companyId,
    plan: { included },
    last24h: counts.get(e.id) ?? { succeeded: 0, failed: 0, waiting: 0 },
  };
}

export async function adminListDeliveries(
  id: string,
  query: Parameters<typeof listDeliveriesOf>[1]
) {
  await findEndpoint(id);
  return listDeliveriesOf(id, query);
}

/**
 * A delivery in full. `canSee` decides, from its event, whether what was sent
 * is shown (the viewer's grants: a WhatsApp event's message needs the
 * WhatsApp webhooks permission as well).
 */
export async function adminGetDelivery(
  id: string,
  deliveryId: string,
  canSee: (event: string) => boolean
) {
  const endpoint = await findEndpoint(id);
  const d = await prisma.webhookDelivery.findFirst({ where: { id: deliveryId, webhookId: id } });
  if (!d) throw new AppError('Delivery not found', 404, 'DELIVERY_NOT_FOUND');
  const withPayload = canSee(d.event);
  return { ...deliveryDetail(d, endpoint, { withPayload }), payloadHidden: !withPayload };
}

export const disableSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({ reason: z.string().trim().min(3, 'Say why').max(500) }),
});

/** Switch a URL off: the company can't switch it back on, and is told why. */
export async function adminDisable(id: string, reason: string, actorId: string) {
  const endpoint = await findEndpoint(id);
  if (endpoint.staffDisabledAt) return adminGetEndpoint(id);
  await prisma.$transaction([
    prisma.webhookEndpoint.update({
      where: { id },
      data: {
        staffDisabledAt: new Date(),
        staffDisabledById: actorId,
        staffDisabledReason: reason,
      },
    }),
    prisma.webhookDelivery.updateMany({
      where: {
        webhookId: id,
        status: { in: [WebhookDeliveryStatus.PENDING, WebhookDeliveryStatus.RETRYING] },
      },
      data: {
        status: WebhookDeliveryStatus.CANCELLED,
        error: 'Switched off by Hire Adda',
        completedAt: new Date(),
        nextAttemptAt: null,
        lockedUntil: null,
      },
    }),
  ]);
  invalidateEndpointIndex();
  const { notifyEndpointSwitchedOff } = await import('./notify');
  void notifyEndpointSwitchedOff(id, { kind: 'STAFF', reason });
  return adminGetEndpoint(id);
}

/** Lift a staff switch-off. The URL stays as the company left it (on or off). */
export async function adminEnable(id: string) {
  await findEndpoint(id);
  await prisma.webhookEndpoint.update({
    where: { id },
    data: {
      staffDisabledAt: null,
      staffDisabledById: null,
      staffDisabledReason: null,
      failureCount: 0,
      failingSince: null,
    },
  });
  invalidateEndpointIndex();
  return adminGetEndpoint(id);
}

export async function adminResend(id: string, deliveryId: string, actorId: string) {
  const endpoint = await findEndpoint(id);
  return resendDeliveryFor(endpoint, deliveryId, actorId, {
    companyName: endpoint.company?.companyName ?? null,
  });
}

export const adminKeysQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  q: z.string().trim().max(200).optional(),
  state: z.enum(['ACTIVE', 'REVOKED', 'EXPIRED']).optional(),
});

export async function adminListApiKeys(query: z.infer<typeof adminKeysQuery>) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 25;
  const now = new Date();
  const where: Prisma.ApiKeyWhereInput = {
    ...(query.state === 'ACTIVE'
      ? { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }
      : query.state === 'REVOKED'
        ? { revokedAt: { not: null } }
        : query.state === 'EXPIRED'
          ? { revokedAt: null, expiresAt: { lte: now } }
          : {}),
    ...(query.q
      ? {
          AND: [
            {
              OR: [
                { name: { contains: query.q, mode: 'insensitive' } },
                { prefix: { contains: query.q, mode: 'insensitive' } },
                { company: { companyName: { contains: query.q, mode: 'insensitive' } } },
              ],
            },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.apiKey.findMany({
      where,
      include: { company: COMPANY },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.apiKey.count({ where }),
  ]);
  return {
    items: rows.map((k) => ({
      ...apiKeyView(k),
      lastUsedIp: k.lastUsedIp,
      company: { id: k.company.id, name: k.company.companyName, slug: k.company.slug },
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function adminRevokeApiKey(id: string, actorId: string) {
  const key = await prisma.apiKey.findUnique({ where: { id } });
  if (!key) throw new AppError('API key not found', 404, 'API_KEY_NOT_FOUND');
  if (key.revokedAt) return apiKeyView(key);
  return apiKeyView(
    await prisma.apiKey.update({
      where: { id },
      data: { revokedAt: new Date(), revokedById: actorId },
    })
  );
}
