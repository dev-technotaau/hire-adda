/**
 * Template groups (`/{WABA_ID}/template_groups`) and their analytics
 * (`/{WABA_ID}/template_group_analytics`).
 *
 * A group gathers templates that serve one purpose — every variant of a
 * promotion, every order update — so their sends, reads, clicks and spend can be
 * read as one figure. A template belongs to at most one group; removing it
 * keeps what it already contributed.
 *
 * Meta is the store. Analytics need insights switched on for the account
 * (`is_enabled_for_insights`), which cannot be switched off again, so it is an
 * explicit, audited action rather than something a page view does.
 */
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import { AppError } from '../middleware/error';
import { graphRequest } from './whatsapp-graph';
import { templateWaba } from './whatsapp-waba';

/* eslint-disable @typescript-eslint/no-explicit-any -- Meta's response shapes */

export const TEMPLATE_GROUP_NAME_MAX = 256;
export const TEMPLATE_GROUP_DESCRIPTION_MAX = 512;
/** Meta reads at most 10 groups per analytics call, 90 days back */
export const GROUP_ANALYTICS_MAX_GROUPS = 10;
export const GROUP_ANALYTICS_MAX_DAYS = 90;
const ANALYTICS_CACHE_TTL_S = 1800;

const ERRORS: Record<number, string> = {
  100: 'Meta refused the group: check the name is unique and each template is in no other group',
};

export interface WaTemplateGroupTemplate {
  metaId: string;
  /** Our row for it, when the template has been synced */
  id: string | null;
  name: string;
  language: string | null;
  category: string | null;
  status: string | null;
}

export interface WaTemplateGroup {
  id: string;
  name: string;
  description: string | null;
  templates: WaTemplateGroupTemplate[];
  createdAt: string | null;
  updatedAt: string | null;
}

function isoTime(v: unknown): string | null {
  if (typeof v === 'number') return new Date(v * 1000).toISOString();
  if (typeof v === 'string' && v) {
    const d = new Date(/^\d+$/.test(v) ? Number(v) * 1000 : v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

/** Put our template rows beside Meta's ids, so the list can show names and status. */
async function withLocalTemplates(metaIds: string[], metaNames: Map<string, string>) {
  const local = metaIds.length
    ? await prisma.waTemplate.findMany({
        where: { metaId: { in: metaIds } },
        select: {
          id: true,
          metaId: true,
          name: true,
          language: true,
          category: true,
          status: true,
        },
      })
    : [];
  const byMeta = new Map(local.map((t) => [t.metaId, t]));
  return metaIds.map((metaId): WaTemplateGroupTemplate => {
    const t = byMeta.get(metaId);
    return {
      metaId,
      id: t?.id ?? null,
      name: t?.name ?? metaNames.get(metaId) ?? metaId,
      language: t?.language ?? null,
      category: t?.category ?? null,
      status: t?.status ?? null,
    };
  });
}

/** Meta's template ids for our template rows, refusing any that never reached Meta. */
async function metaIdsFor(templateIds: string[]): Promise<string[]> {
  if (!templateIds.length) return [];
  const rows = await prisma.waTemplate.findMany({
    where: { id: { in: templateIds } },
    select: { id: true, name: true, metaId: true },
  });
  const missing = templateIds.filter((id) => !rows.some((r) => r.id === id));
  if (missing.length) {
    throw new AppError('Some templates no longer exist', 404, 'WA_TEMPLATE_NOT_FOUND');
  }
  const unsent = rows.filter((r) => !r.metaId);
  if (unsent.length) {
    throw new AppError(
      `Only templates submitted to Meta can be grouped: ${unsent.map((r) => r.name).join(', ')}`,
      400,
      'WA_TEMPLATE_NOT_SUBMITTED'
    );
  }
  return rows.map((r) => r.metaId as string);
}

async function readGroup(groupId: string, token: string): Promise<WaTemplateGroup> {
  const g = await graphRequest({
    path: groupId,
    token,
    query: {
      fields: 'id,name,description,creation_time,update_time,whatsapp_business_templates{id,name}',
    },
  });
  const tpls: any[] = Array.isArray(g?.whatsapp_business_templates?.data)
    ? g.whatsapp_business_templates.data
    : [];
  const names = new Map<string, string>();
  for (const t of tpls) if (t?.id && t?.name) names.set(String(t.id), String(t.name));
  return {
    id: String(g?.id ?? groupId),
    name: typeof g?.name === 'string' ? g.name : '',
    description: typeof g?.description === 'string' && g.description ? g.description : null,
    templates: await withLocalTemplates(
      tpls.map((t) => String(t?.id ?? '')).filter(Boolean),
      names
    ),
    createdAt: isoTime(g?.creation_time),
    updatedAt: isoTime(g?.update_time),
  };
}

export async function listTemplateGroups(): Promise<WaTemplateGroup[]> {
  const { wabaId, token } = await templateWaba();
  const res = await graphRequest({
    path: `${wabaId}/template_groups`,
    token,
    query: { limit: 100 },
  });
  const ids: string[] = (Array.isArray(res?.data) ? res.data : [])
    .map((g: any) => String(g?.id ?? ''))
    .filter(Boolean);
  // The list carries ids (and sometimes names) only; each group is read for its
  // templates. Bounded: an account has a handful of groups, not hundreds.
  const groups: WaTemplateGroup[] = [];
  for (const id of ids.slice(0, 100)) {
    groups.push(await readGroup(id, token));
  }
  return groups;
}

export async function getTemplateGroup(groupId: string): Promise<WaTemplateGroup> {
  const { token } = await templateWaba();
  return readGroup(groupId, token);
}

export async function createTemplateGroup(input: {
  name: string;
  description?: string | null;
  templateIds: string[];
}): Promise<WaTemplateGroup> {
  const { wabaId, token } = await templateWaba();
  const metaIds = await metaIdsFor(input.templateIds);
  const res = await graphRequest({
    method: 'POST',
    path: `${wabaId}/template_groups`,
    token,
    body: {
      name: input.name,
      ...(input.description ? { description: input.description } : {}),
      whatsapp_business_templates: metaIds,
    },
    errors: ERRORS,
    errorCode: 'WA_TEMPLATE_GROUP_FAILED',
  });
  const id = String(res?.id ?? '');
  if (!id) throw new AppError('Meta did not return the new group', 502, 'WA_TEMPLATE_GROUP_FAILED');
  return readGroup(id, token);
}

export async function updateTemplateGroup(
  groupId: string,
  input: {
    name?: string;
    description?: string | null;
    addTemplateIds?: string[];
    removeTemplateIds?: string[];
  }
): Promise<WaTemplateGroup> {
  const { token } = await templateWaba();
  const add = await metaIdsFor(input.addTemplateIds ?? []);
  const remove = await metaIdsFor(input.removeTemplateIds ?? []);
  await graphRequest({
    method: 'POST',
    path: groupId,
    token,
    body: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description ?? '' } : {}),
      ...(add.length ? { add_templates: add } : {}),
      ...(remove.length ? { remove_templates: remove } : {}),
    },
    errors: ERRORS,
    errorCode: 'WA_TEMPLATE_GROUP_FAILED',
  });
  return readGroup(groupId, token);
}

export async function deleteTemplateGroup(groupId: string): Promise<void> {
  const { token } = await templateWaba();
  await graphRequest({
    method: 'DELETE',
    path: groupId,
    token,
    errorCode: 'WA_TEMPLATE_GROUP_FAILED',
  });
}

/** Whether template and group analytics are switched on for the account. */
export async function getInsightsEnabled(): Promise<boolean | null> {
  const { wabaId, token } = await templateWaba();
  try {
    const res = await graphRequest({
      path: wabaId,
      token,
      query: { fields: 'is_enabled_for_insights' },
    });
    return typeof res?.is_enabled_for_insights === 'boolean' ? res.is_enabled_for_insights : null;
  } catch {
    return null;
  }
}

/** Switch analytics on for the account. Meta does not allow switching it off. */
export async function enableInsights(): Promise<void> {
  const { wabaId, token } = await templateWaba();
  await graphRequest({
    method: 'POST',
    path: wabaId,
    token,
    query: { is_enabled_for_insights: true },
    errorCode: 'WA_INSIGHTS_ENABLE_FAILED',
  });
}

export interface WaTemplateGroupDay {
  groupId: string;
  date: string;
  sent: number;
  delivered: number;
  read: number;
  clicked: number;
  uniqueClicked: number;
  spend: number;
}

export interface WaTemplateGroupAnalytics {
  days: number;
  currency: string | null;
  totals: Array<Omit<WaTemplateGroupDay, 'date'> & { name: string }>;
  daily: WaTemplateGroupDay[];
}

function sumTyped(list: unknown, type: string, key: 'value' | 'count'): number {
  if (!Array.isArray(list)) return 0;
  return list
    .filter((x: any) => String(x?.type ?? '').toLowerCase() === type)
    .reduce((s: number, x: any) => s + (Number(x?.[key] ?? x?.value ?? x?.count) || 0), 0);
}

/**
 * Daily sends, deliveries, reads, link clicks and spend for up to ten groups.
 * Cached for 30 minutes: Meta's analytics edges are slow and rate-limited.
 */
export async function getTemplateGroupAnalytics(
  groupIds: string[],
  requestedDays = 30
): Promise<WaTemplateGroupAnalytics> {
  const ids = [...new Set(groupIds)].slice(0, GROUP_ANALYTICS_MAX_GROUPS);
  if (!ids.length) throw new AppError('Choose at least one group', 400, 'WA_VALIDATION');
  const days = Math.min(Math.max(Math.trunc(requestedDays) || 30, 1), GROUP_ANALYTICS_MAX_DAYS);
  const cacheKey = `wa:tg-analytics:${days}:${[...ids].sort().join(',')}`;
  const cached = await redis.get(cacheKey).catch(() => null);
  if (cached) {
    try {
      return JSON.parse(cached) as WaTemplateGroupAnalytics;
    } catch {
      // fall through to a fresh read
    }
  }

  const { wabaId, token } = await templateWaba();
  const end = Math.floor(Date.now() / 1000);
  const start = end - days * 86_400;
  const res = await graphRequest({
    path: `${wabaId}/template_group_analytics`,
    token,
    query: {
      granularity: 'daily',
      start,
      end,
      metric_types: 'sent,delivered,read,clicked,cost',
      template_group_ids: `[${ids.join(',')}]`,
    },
    errors: {
      200: 'Template analytics are off for this account — switch them on first',
    },
    errorCode: 'WA_GROUP_ANALYTICS_FAILED',
  });

  const daily: WaTemplateGroupDay[] = [];
  for (const block of Array.isArray(res?.data) ? res.data : []) {
    for (const p of Array.isArray(block?.data_points) ? block.data_points : []) {
      const groupId = String(p?.template_group_id ?? '');
      if (!groupId) continue;
      daily.push({
        groupId,
        date: isoTime(p?.start)?.slice(0, 10) ?? '',
        sent: Number(p?.sent) || 0,
        delivered: Number(p?.delivered) || 0,
        read: Number(p?.read) || 0,
        clicked: sumTyped(p?.clicked, 'url_button', 'count'),
        uniqueClicked: sumTyped(p?.clicked, 'unique_url_button', 'count'),
        spend: sumTyped(p?.cost, 'amount_spent', 'value'),
      });
    }
  }

  const names = new Map<string, string>();
  await Promise.all(
    ids.map(async (id) => {
      const g = await graphRequest({ path: id, token, query: { fields: 'name' } }).catch(
        () => null
      );
      names.set(id, typeof g?.name === 'string' ? g.name : id);
    })
  );
  const totals = ids.map((groupId) => {
    const rows = daily.filter((d) => d.groupId === groupId);
    const sum = (k: keyof WaTemplateGroupDay) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    return {
      groupId,
      name: names.get(groupId) ?? groupId,
      sent: sum('sent'),
      delivered: sum('delivered'),
      read: sum('read'),
      clicked: sum('clicked'),
      uniqueClicked: sum('uniqueClicked'),
      spend: Math.round(sum('spend') * 100) / 100,
    };
  });

  const currency = await graphRequest({ path: wabaId, token, query: { fields: 'currency' } })
    .then((r) => (typeof r?.currency === 'string' ? r.currency : null))
    .catch(() => null);

  const result: WaTemplateGroupAnalytics = {
    days,
    currency,
    totals,
    daily: daily.sort((a, b) => a.date.localeCompare(b.date)),
  };
  await redis.set(cacheKey, JSON.stringify(result), 'EX', ANALYTICS_CACHE_TTL_S).catch(() => {});
  return result;
}
