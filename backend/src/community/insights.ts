import { Prisma, type CommunityPostStatus } from '@prisma/client';
import { z } from 'zod';
import { csvCell } from '../audit/export';
import { prisma } from '../config/prisma';
import { assertMay, type Actor } from './access';
import { communityAudit } from './audit';
import { maskText } from './contact-text';
import { isDay } from './content';
import { addDays, dateColumn, endOfIndiaDay, indiaDay, startOfIndiaDay } from './india-time';
import { namesOf } from './people';
import { getSettings } from './settings';

/**
 * Insights (docs/community-feed/PLAN.md 6.9): how the feed did on some days,
 * and on as many days before them.
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Counts come from each post's daily ones, so they're for what people did on
 * those days, whenever the post was published. Nothing here says who anyone
 * was. Headlines and group names never show a contact detail, as someone
 * who can see Insights may not be able to see posts.
 */

// ── The days ──────────────────────────────────────────────────────────

export const MAX_DAYS = 366;
const DAY_MS = 24 * 60 * 60_000;

const daysIn = (from: string, to: string): number =>
  Math.round((dateColumn(to).getTime() - dateColumn(from).getTime()) / DAY_MS) + 1;

const day = z.string().refine(isDay, 'Choose a day');
const period = z.object({ from: day, to: day });
const inOrder = { message: 'The first day must be before the last one.' };
const notTooLong = { message: `Choose up to ${MAX_DAYS} days.` };
const right = (p: { from: string; to: string }) => p.from <= p.to;
const short = (p: { from: string; to: string }) => daysIn(p.from, p.to) <= MAX_DAYS;

export const periodQuery = period.refine(right, inOrder).refine(short, notTooLong);
export type Period = z.infer<typeof period>;

/** As many days, straight before */
export const periodBefore = ({ from, to }: Period): Period => ({
  from: addDays(from, -daysIn(from, to)),
  to: addDays(from, -1),
});

const daysWhere = ({ from, to }: Period) => ({
  day: { gte: dateColumn(from), lte: dateColumn(to) },
});
const publishedWhere = ({ from, to }: Period) => ({
  publishedAt: { gte: startOfIndiaDay(from), lte: endOfIndiaDay(to) },
});

// ── What's counted ────────────────────────────────────────────────────

export const METRICS = [
  'views',
  'visitors',
  'contacts',
  'calls',
  'whatsapps',
  'emails',
  'applies',
  'links',
  'shares',
  'shareOpens',
  'votes',
  'useful',
  'notUseful',
  'reports',
] as const;
export type Metric = (typeof METRICS)[number];
export type Counts = Record<Metric, number>;

const SUMS = Object.fromEntries(METRICS.map((metric) => [metric, true])) as Record<Metric, true>;

const counted = (sums: Partial<Record<Metric, number | null>> | undefined): Counts =>
  Object.fromEntries(METRICS.map((metric) => [metric, sums?.[metric] ?? 0])) as Counts;

export interface Totals extends Counts {
  /** Posts published for the first time */
  posts: number;
  /** Answers to "How useful is this feed?", from 1 (not useful) to 3 (very useful) */
  feedback: [number, number, number];
}

async function totalsOf(when: Period): Promise<Totals> {
  const [sums, posts, answers] = await Promise.all([
    prisma.communityPostDaily.aggregate({ where: daysWhere(when), _sum: SUMS }),
    prisma.communityPost.count({ where: publishedWhere(when) }),
    prisma.communityFeedback.groupBy({
      by: ['rating'],
      where: { createdAt: { gte: startOfIndiaDay(when.from), lte: endOfIndiaDay(when.to) } },
      _count: { _all: true },
    }),
  ]);
  const gave = (rating: number) => answers.find((a) => a.rating === rating)?._count._all ?? 0;
  return { ...counted(sums._sum), posts, feedback: [gave(1), gave(2), gave(3)] };
}

export interface InsightsDay extends Counts {
  day: string;
  posts: number;
}

/** Every day, including ones when nothing happened */
async function daily(when: Period): Promise<InsightsDay[]> {
  const [sums, published] = await Promise.all([
    prisma.communityPostDaily.groupBy({ by: ['day'], where: daysWhere(when), _sum: SUMS }),
    prisma.communityPost.findMany({
      where: publishedWhere(when),
      select: { publishedAt: true },
    }),
  ]);
  const byDay = new Map(sums.map((s) => [s.day.toISOString().slice(0, 10), s._sum]));
  const posts = new Map<string, number>();
  for (const { publishedAt } of published) {
    const on = indiaDay(publishedAt as Date);
    posts.set(on, (posts.get(on) ?? 0) + 1);
  }
  return Array.from({ length: daysIn(when.from, when.to) }, (_, i) => {
    const on = addDays(when.from, i);
    return { day: on, posts: posts.get(on) ?? 0, ...counted(byDay.get(on)) };
  });
}

/** How posts did in their first few days: posts still being seen aren't compared with older ones */
const FIRST_DAYS = 3;
/** India's clock: publishedAt is kept in UTC */
const INDIA = Prisma.sql`INTERVAL '330 minutes'`;

export interface PostingTime {
  /** 1: Monday, to 7: Sunday */
  weekday: number;
  /** From 0, in India */
  hour: number;
  /** How many posts were published then */
  posts: number;
  /** Altogether, in their first 3 days */
  views: number;
  contacts: number;
}

/** When posts were published, and how they then did */
const postingTimes = (when: Period): Promise<PostingTime[]> => prisma.$queryRaw<PostingTime[]>`
  SELECT EXTRACT(ISODOW FROM t."at")::int AS "weekday",
         EXTRACT(HOUR FROM t."at")::int AS "hour",
         COUNT(*)::int AS "posts",
         SUM(t."views")::int AS "views",
         SUM(t."contacts")::int AS "contacts"
  FROM (
    SELECT p."publishedAt" + ${INDIA} AS "at",
           COALESCE(f."views", 0) AS "views",
           COALESCE(f."contacts", 0) AS "contacts"
    FROM "CommunityPost" p
    LEFT JOIN LATERAL (
      SELECT SUM(d."views") AS "views", SUM(d."contacts") AS "contacts"
      FROM "CommunityPostDaily" d
      WHERE d."postId" = p."id"
        AND d."day" < (p."publishedAt" + ${INDIA})::date + ${FIRST_DAYS}::int
    ) f ON TRUE
    WHERE p."publishedAt" >= ${startOfIndiaDay(when.from)}
      AND p."publishedAt" <= ${endOfIndiaDay(when.to)}
  ) t
  GROUP BY 1, 2
  ORDER BY 1, 2`;

export interface Insights {
  period: Period;
  before: Period;
  totals: Totals;
  totalsBefore: Totals;
  days: InsightsDay[];
  daysBefore: InsightsDay[];
  times: PostingTime[];
}

export async function insights(when: Period): Promise<Insights> {
  const before = periodBefore(when);
  const [totals, totalsBefore, days, daysBefore, times] = await Promise.all([
    totalsOf(when),
    totalsOf(before),
    daily(when),
    daily(before),
    postingTimes(when),
  ]);
  return { period: when, before, totals, totalsBefore, days, daysBefore, times };
}

// ── The posts ─────────────────────────────────────────────────────────

export const postsQuery = period
  .extend({
    sort: z.enum(METRICS).default('views'),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(10),
  })
  .refine(right, inOrder)
  .refine(short, notTooLong);

export interface InsightsPost extends Counts {
  id: string;
  number: number;
  headline: string;
  type: 'SOCIAL' | 'REQUIREMENT';
  status: CommunityPostStatus;
  publishedAt: string | null;
}

async function postCounts(
  when: Period,
  sort: Metric,
  opts: { skip: number; take: number }
): Promise<InsightsPost[]> {
  const sums = await prisma.communityPostDaily.groupBy({
    by: ['postId'],
    where: daysWhere(when),
    _sum: SUMS,
    orderBy: [{ _sum: { [sort]: 'desc' } }, { postId: 'asc' }],
    ...opts,
  });
  const posts = await prisma.communityPost.findMany({
    where: { id: { in: sums.map((s) => s.postId) } },
    select: {
      id: true,
      number: true,
      headline: true,
      type: true,
      status: true,
      publishedAt: true,
    },
  });
  const byId = new Map(posts.map((post) => [post.id, post]));
  return sums.flatMap(({ postId, _sum }) => {
    const post = byId.get(postId);
    return post
      ? [
          {
            ...post,
            headline: maskText(post.headline),
            publishedAt: post.publishedAt?.toISOString() ?? null,
            ...counted(_sum),
          },
        ]
      : [];
  });
}

/** Posts that were seen on those days, the most first */
export async function insightsPosts(query: z.infer<typeof postsQuery>): Promise<{
  rows: InsightsPost[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const seen = await prisma.communityPostDaily.groupBy({
    by: ['postId'],
    where: daysWhere(query),
  });
  const total = seen.length;
  const { pageSize } = query;
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / pageSize)));
  const rows = await postCounts(query, query.sort, {
    skip: (page - 1) * pageSize,
    take: pageSize,
  });
  return { rows, total, page, pageSize };
}

// ── Split into groups ─────────────────────────────────────────────────

export const SPLITS = ['type', 'place', 'role', 'label', 'source', 'publisher', 'author'] as const;
export type Split = (typeof SPLITS)[number];

const MAX_GROUPS = 50;

/** The groups a post (`p`) is in, each with its name: none, one or several */
const GROUPS: Record<Split, Prisma.Sql> = {
  type: Prisma.sql`SELECT p."type"::text, p."type"::text`,
  place: Prisma.sql`SELECT v, v FROM UNNEST(p."places") AS v`,
  role: Prisma.sql`
    SELECT r."titleKey", MIN(r."title") FROM "CommunityRequirementRole" r
    WHERE r."postId" = p."id" AND r."titleKey" <> ''
    GROUP BY r."titleKey"`,
  label: Prisma.sql`SELECT v, v FROM UNNEST(p."labels") AS v`,
  source: Prisma.sql`SELECT COALESCE(p."source", ''), COALESCE(p."source", '')`,
  publisher: Prisma.sql`SELECT COALESCE(p."publisherName", ''), COALESCE(p."publisherName", '')`,
  author: Prisma.sql`
    SELECT COALESCE(p."publishedById", p."createdById", ''),
           COALESCE(p."publishedById", p."createdById", '')`,
};

export const splitQuery = period
  .extend({ by: z.enum(SPLITS) })
  .refine(right, inOrder)
  .refine(short, notTooLong);

export interface SplitRow extends Counts {
  key: string;
  label: string;
  /** Posts in the group that were seen on those days */
  posts: number;
}

const TYPES: Record<string, string> = { REQUIREMENT: 'Requirements', SOCIAL: 'Social posts' };

/** What's shown for each group */
async function labelsFor(by: Split, rows: SplitRow[]): Promise<(row: SplitRow) => string> {
  switch (by) {
    case 'type':
      return ({ key }) => TYPES[key] ?? key;
    case 'publisher': {
      const { publisher } = await getSettings();
      return ({ label }) => label || publisher.name;
    }
    case 'source':
      return ({ label }) => label || 'Not given';
    case 'author': {
      const people = await namesOf(rows.map((row) => row.key));
      return ({ key }) => people(key)?.name ?? 'Not known';
    }
    default:
      return ({ label }) => label;
  }
}

/** The same counts in groups. A post with two places counts in both. */
export async function splitBy(when: Period, by: Split): Promise<{ rows: SplitRow[] }> {
  const column = (metric: Metric) => Prisma.raw(`"${metric}"`);
  const rows = await prisma.$queryRaw<SplitRow[]>`
    WITH counts AS (
      SELECT d."postId", ${Prisma.join(
        METRICS.map((m) => Prisma.sql`SUM(d.${column(m)}) AS ${column(m)}`)
      )}
      FROM "CommunityPostDaily" d
      WHERE d."day" BETWEEN ${dateColumn(when.from)}::date AND ${dateColumn(when.to)}::date
      GROUP BY d."postId"
    )
    SELECT g."key", MIN(g."label") AS "label", COUNT(*)::int AS "posts", ${Prisma.join(
      METRICS.map((m) => Prisma.sql`SUM(c.${column(m)})::int AS ${column(m)}`)
    )}
    FROM counts c
    JOIN "CommunityPost" p ON p."id" = c."postId"
    CROSS JOIN LATERAL (${GROUPS[by]}) AS g("key", "label")
    GROUP BY g."key"
    ORDER BY "views" DESC, g."key"
    LIMIT ${MAX_GROUPS}`;
  const labelOf = await labelsFor(by, rows);
  return { rows: rows.map((row) => ({ ...row, label: maskText(labelOf(row)) })) };
}

// ── Exports ───────────────────────────────────────────────────────────

export const exportInput = period
  .extend({ what: z.enum(['days', 'posts', ...SPLITS]) })
  .refine(right, inOrder)
  .refine(short, notTooLong);

/** The most posts in one file */
const MAX_POSTS = 5_000;

const METRIC_NAMES: Record<Metric, string> = {
  views: 'Views',
  visitors: 'Visitors',
  contacts: 'Contact taps',
  calls: 'Calls',
  whatsapps: 'WhatsApp',
  emails: 'Emails',
  applies: 'Apply clicks',
  links: 'Link clicks',
  shares: 'Shares',
  shareOpens: 'Opens from shares',
  votes: 'Poll votes',
  useful: 'Useful',
  notUseful: 'Not useful',
  reports: 'Reports',
};

const SPLIT_NAMES: Record<Split, string> = {
  type: 'Type',
  place: 'Place',
  role: 'Role',
  label: 'Label',
  source: 'Source',
  publisher: 'Publisher',
  author: 'Who posted it',
};

const metricNames = METRICS.map((metric) => METRIC_NAMES[metric]);
const metricValues = (counts: Counts) => METRICS.map((metric) => counts[metric]);

async function exportRows(
  when: Period,
  what: z.infer<typeof exportInput>['what']
): Promise<unknown[][]> {
  if (what === 'days') {
    return [
      ['Day', 'Posts published', ...metricNames],
      ...(await daily(when)).map((row) => [row.day, row.posts, ...metricValues(row)]),
    ];
  }
  if (what === 'posts') {
    const rows = await postCounts(when, 'views', { skip: 0, take: MAX_POSTS });
    return [
      ['Post', 'Headline', 'Type', 'Published', ...metricNames],
      ...rows.map((row) => [
        `CF-${row.number}`,
        row.headline,
        row.type === 'REQUIREMENT' ? 'Requirement' : 'Social post',
        row.publishedAt ? indiaDay(new Date(row.publishedAt)) : '',
        ...metricValues(row),
      ]),
    ];
  }
  const { rows } = await splitBy(when, what);
  return [
    [SPLIT_NAMES[what], 'Posts seen', ...metricNames],
    ...rows.map((row) => [row.label, row.posts, ...metricValues(row)]),
  ];
}

/** Part of Insights as a CSV file. Its first character tells Excel it's UTF-8. */
export async function exportInsights(
  { from, to, what }: z.infer<typeof exportInput>,
  actor: Actor
): Promise<string> {
  assertMay(actor, 'community.insights.view');
  const rows = await exportRows({ from, to }, what);
  await communityAudit('COMMUNITY_INSIGHTS_EXPORTED', {
    actor,
    entityId: null,
    details: { what, from, to, rows: rows.length - 1 },
  });
  return (
    String.fromCharCode(0xfeff) + rows.map((row) => `${row.map(csvCell).join(',')}\r\n`).join('')
  );
}
