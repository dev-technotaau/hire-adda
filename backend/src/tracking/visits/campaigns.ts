/**
 * Campaign links (visitor analytics, 16 Nov 2026): Hire Adda's own UTM
 * builder. Staff make a link to a page of the site with campaign tags for a
 * promotion, a post, an email or a WhatsApp message; what each link brought
 * is read from the visits that began with the same tags: visits, engaged
 * visits, conversions. And every campaign the visits came with, made here or
 * not, against the period before.
 */
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import {
  change,
  convertedCte,
  num,
  periodDays,
  rate,
  viewFilters,
  VIEW_DAY,
  type VisitsScope,
} from './sql';

const ENGAGED_MS = 10_000;
type Raw = Record<string, unknown>;

/** A campaign tag as it should be written: trimmed, lower case, spaces as dashes */
export function normaliseTag(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._~+-]/g, '')
    .slice(0, 150);
}

const tag = (max: number) =>
  z
    .string()
    .max(max)
    .transform(normaliseTag)
    .refine((v) => v.length > 0, 'Use letters, digits, dashes or underscores');
const optionalTag = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    tag(max).optional().nullable()
  );

/** A page of the site: a path (and query), never another site's address */
const destination = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((v) => v.startsWith('/') && !v.startsWith('//'), 'Start with / (a page of the site)')
  .refine((v) => {
    try {
      const url = new URL(v, 'https://example.invalid');
      return ![...url.searchParams.keys()].some((k) => k.startsWith('utm_'));
    } catch {
      return false;
    }
  }, 'Leave the utm_ tags out of the address: they are added from the fields');

export const campaignLinkInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  destination,
  utmSource: tag(100),
  utmMedium: tag(100),
  utmCampaign: tag(150),
  utmTerm: optionalTag(100),
  utmContent: optionalTag(100),
  notes: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(1000).nullable().optional()
  ),
});
export type CampaignLinkInput = z.infer<typeof campaignLinkInputSchema>;
export const campaignLinkUpdateSchema = campaignLinkInputSchema.partial().extend({
  archived: z.boolean().optional(),
});

/** The link itself: the page with its campaign tags */
export function campaignUrl(link: {
  destination: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm?: string | null;
  utmContent?: string | null;
}): string {
  const base = (env.NEXT_PUBLIC_APP_URL || 'https://hireadda.in').replace(/\/$/, '');
  const url = new URL(link.destination, `${base}/`);
  url.searchParams.set('utm_source', link.utmSource);
  url.searchParams.set('utm_medium', link.utmMedium);
  url.searchParams.set('utm_campaign', link.utmCampaign);
  if (link.utmTerm) url.searchParams.set('utm_term', link.utmTerm);
  if (link.utmContent) url.searchParams.set('utm_content', link.utmContent);
  return url.toString();
}

export interface CampaignPerformance {
  sessions: number;
  engaged: number;
  engagedRate: number | null;
  converting: number;
  conversionRate: number | null;
  views: number;
  firstAt: string | null;
  lastAt: string | null;
}

export interface CampaignLinkView {
  id: string;
  name: string;
  destination: string;
  url: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm: string | null;
  utmContent: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  performance: CampaignPerformance;
  trend: number[];
}

export interface CampaignLinksReport {
  links: CampaignLinkView[];
  /** Every campaign visits began with in the period, made here or not */
  campaigns: Array<{
    campaign: string;
    source: string | null;
    medium: string | null;
    sessions: number;
    engagedRate: number | null;
    converting: number;
    conversionRate: number | null;
    prevSessions: number;
    change: number | null;
    /** Made with the link builder */
    known: boolean;
  }>;
  days: string[];
}

const lower = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() : '');

/** The visits that began with campaign tags in the period, by their tags */
function campaignVisits(scope: VisitsScope, period: 'now' | 'before' = 'now') {
  const first = Prisma.sql`ORDER BY v."seq", v."createdAt"`;
  return Prisma.sql`s AS (
    SELECT v."sessionId",
           LOWER((ARRAY_AGG(v."utmCampaign" ${first}))[1]) AS campaign,
           LOWER((ARRAY_AGG(v."utmSource" ${first}))[1]) AS source,
           LOWER((ARRAY_AGG(v."utmMedium" ${first}))[1]) AS medium,
           LOWER((ARRAY_AGG(v."utmTerm" ${first}))[1]) AS term,
           LOWER((ARRAY_AGG(v."utmContent" ${first}))[1]) AS content,
           MIN(${VIEW_DAY}) AS day,
           MIN(v."createdAt") AS "firstAt",
           COUNT(*)::int AS views,
           SUM(v."activeMs")::bigint AS active
    FROM "PageView" v
    WHERE ${viewFilters(scope, period)} AND v."utmCampaign" IS NOT NULL
    GROUP BY v."sessionId"
    HAVING BOOL_OR(v."entry")
  )`;
}

export async function campaignLinksReport(
  scope: VisitsScope,
  archived: boolean
): Promise<CampaignLinksReport> {
  const [links, rows, prevRows, dayRows] = await Promise.all([
    prisma.trackingCampaignLink.findMany({
      where: archived ? { archivedAt: { not: null } } : { archivedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 500,
    }),
    prisma.$queryRaw<Raw[]>`
      WITH ${convertedCte(scope)}, ${campaignVisits(scope)}
      SELECT s.campaign, s.source, s.medium, s.term, s.content,
             COUNT(*)::int AS sessions, SUM(s.views)::int AS views,
             COUNT(*) FILTER (WHERE s.views >= 2 OR s.active >= ${ENGAGED_MS} OR cs."sessionId" IS NOT NULL)::int AS engaged,
             COUNT(cs."sessionId")::int AS converting,
             MIN(s."firstAt") AS "firstAt", MAX(s."firstAt") AS "lastAt"
      FROM s LEFT JOIN cs ON cs."sessionId" = s."sessionId"
      GROUP BY 1, 2, 3, 4, 5`,
    prisma.$queryRaw<Raw[]>`
      WITH ${campaignVisits(scope, 'before')}
      SELECT s.campaign, s.source, s.medium, COUNT(*)::int AS sessions FROM s GROUP BY 1, 2, 3`,
    prisma.$queryRaw<Raw[]>`
      WITH ${campaignVisits(scope)}
      SELECT s.campaign, s.source, s.medium, s.term, s.content, s.day, COUNT(*)::int AS sessions
      FROM s GROUP BY 1, 2, 3, 4, 5, 6`,
  ]);

  const days = periodDays(scope);
  const dayIndex = new Map(days.map((d, i) => [d, i]));
  const people = await prisma.user.findMany({
    where: { id: { in: [...new Set(links.map((l) => l.createdBy).filter(Boolean))] as string[] } },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  const nameOf = new Map(
    people.map((p) => [p.id, [p.firstName, p.lastName].filter(Boolean).join(' ').trim() || p.email])
  );

  // A visit matches a link when its tags are the link's (term and content only when the link has them)
  const matches = (
    r: Raw,
    l: {
      utmSource: string;
      utmMedium: string;
      utmCampaign: string;
      utmTerm: string | null;
      utmContent: string | null;
    }
  ) =>
    lower(r.campaign) === l.utmCampaign.toLowerCase() &&
    lower(r.source) === l.utmSource.toLowerCase() &&
    lower(r.medium) === l.utmMedium.toLowerCase() &&
    (!l.utmTerm || lower(r.term) === l.utmTerm.toLowerCase()) &&
    (!l.utmContent || lower(r.content) === l.utmContent.toLowerCase());

  const linkViews: CampaignLinkView[] = links.map((l) => {
    const mine = rows.filter((r) => matches(r, l));
    const sessions = mine.reduce((sum, r) => sum + num(r.sessions), 0);
    const engaged = mine.reduce((sum, r) => sum + num(r.engaged), 0);
    const converting = mine.reduce((sum, r) => sum + num(r.converting), 0);
    const firsts = mine.map((r) => r.firstAt).filter((d): d is Date => d instanceof Date);
    const lasts = mine.map((r) => r.lastAt).filter((d): d is Date => d instanceof Date);
    const trend = new Array<number>(days.length).fill(0);
    for (const r of dayRows) {
      if (!matches(r, l)) continue;
      const i = dayIndex.get(String(r.day));
      if (i !== undefined) trend[i] += num(r.sessions);
    }
    return {
      id: l.id,
      name: l.name,
      destination: l.destination,
      url: campaignUrl(l),
      utmSource: l.utmSource,
      utmMedium: l.utmMedium,
      utmCampaign: l.utmCampaign,
      utmTerm: l.utmTerm,
      utmContent: l.utmContent,
      notes: l.notes,
      createdBy: l.createdBy ? (nameOf.get(l.createdBy) ?? 'A staff member') : null,
      createdAt: l.createdAt.toISOString(),
      updatedAt: l.updatedAt.toISOString(),
      archived: Boolean(l.archivedAt),
      performance: {
        sessions,
        engaged,
        engagedRate: rate(engaged, sessions),
        converting,
        conversionRate: rate(converting, sessions),
        views: mine.reduce((sum, r) => sum + num(r.views), 0),
        firstAt: firsts.length
          ? new Date(Math.min(...firsts.map((d) => d.getTime()))).toISOString()
          : null,
        lastAt: lasts.length
          ? new Date(Math.max(...lasts.map((d) => d.getTime()))).toISOString()
          : null,
      },
      trend,
    };
  });

  // Every campaign seen, by campaign, source and medium
  const known = new Set(
    (
      await prisma.trackingCampaignLink.findMany({
        select: { utmCampaign: true, utmSource: true, utmMedium: true },
      })
    ).map((l) => `${l.utmCampaign}\u0000${l.utmSource}\u0000${l.utmMedium}`.toLowerCase())
  );
  const grouped = new Map<
    string,
    {
      campaign: string;
      source: string | null;
      medium: string | null;
      sessions: number;
      engaged: number;
      converting: number;
    }
  >();
  for (const r of rows) {
    const k = `${lower(r.campaign)}\u0000${lower(r.source)}\u0000${lower(r.medium)}`;
    const g = grouped.get(k) ?? {
      campaign: lower(r.campaign),
      source: (r.source as string | null) ?? null,
      medium: (r.medium as string | null) ?? null,
      sessions: 0,
      engaged: 0,
      converting: 0,
    };
    g.sessions += num(r.sessions);
    g.engaged += num(r.engaged);
    g.converting += num(r.converting);
    grouped.set(k, g);
  }
  const prev = new Map(
    prevRows.map((r) => [
      `${lower(r.campaign)}\u0000${lower(r.source)}\u0000${lower(r.medium)}`,
      num(r.sessions),
    ])
  );

  return {
    links: linkViews,
    campaigns: [...grouped.entries()]
      .map(([k, g]) => {
        const before = prev.get(k) ?? 0;
        return {
          campaign: g.campaign,
          source: g.source,
          medium: g.medium,
          sessions: g.sessions,
          engagedRate: rate(g.engaged, g.sessions),
          converting: g.converting,
          conversionRate: rate(g.converting, g.sessions),
          prevSessions: before,
          change: change(g.sessions, before),
          known: known.has(k),
        };
      })
      .sort((a, b) => b.sessions - a.sessions)
      .slice(0, 200),
    days,
  };
}

export async function createCampaignLink(input: CampaignLinkInput, userId: string) {
  return prisma.trackingCampaignLink.create({
    data: {
      name: input.name,
      destination: input.destination,
      utmSource: input.utmSource,
      utmMedium: input.utmMedium,
      utmCampaign: input.utmCampaign,
      utmTerm: input.utmTerm ?? null,
      utmContent: input.utmContent ?? null,
      notes: input.notes ?? null,
      createdBy: userId,
    },
  });
}

export async function updateCampaignLink(
  id: string,
  input: z.infer<typeof campaignLinkUpdateSchema>,
  now = new Date()
) {
  const link = await prisma.trackingCampaignLink.findUnique({ where: { id } });
  if (!link) return null;
  const { archived, ...fields } = input;
  const data: Prisma.TrackingCampaignLinkUpdateInput = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined) (data as Record<string, unknown>)[k] = v;
  }
  if (archived !== undefined) data.archivedAt = archived ? (link.archivedAt ?? now) : null;
  const updated = await prisma.trackingCampaignLink.update({ where: { id }, data });
  return { before: link, after: updated };
}

export async function deleteCampaignLink(id: string) {
  const link = await prisma.trackingCampaignLink.findUnique({ where: { id } });
  if (!link) return null;
  await prisma.trackingCampaignLink.delete({ where: { id } });
  return link;
}
