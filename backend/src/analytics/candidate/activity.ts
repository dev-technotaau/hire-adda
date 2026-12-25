/** Candidate analytics, Your activity: searches, alerts, saved jobs, companies followed, resume tools and plan. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { getResumeParseQuota } from '../../services/resume-parse-quota.service';
import { lineOf, many, plain, tileOf, type Block, type Tile } from '../blocks';
import { indiaTime, inEither, measure, within } from '../measure';
import type { Period } from '../period';
import { recordsOf } from '../records';
import type { Part } from '../run';
import { jobsOpened, type CandidateContext } from './context';

const KINDS = [
  'days',
  'opened',
  'searches',
  'saved',
  'followed',
  'shared',
  'dismissed',
  'documents',
] as const;

/** What they did themselves: a change is neither good nor bad news */
const PLAIN = { good: undefined };

async function did(c: CandidateContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const s = await measure(
    KINDS,
    Prisma.sql`
      SELECT 'days'::text AS "kind", v."createdAt" AS "at",
             to_char(${indiaTime(Prisma.sql`v."createdAt"`)}, 'YYYY-MM-DD') AS "id"
      FROM "PageView" v WHERE v."userId" = ${c.userId} AND ${during(Prisma.sql`v."createdAt"`)}
      UNION ALL
      SELECT 'opened', o."at", o."id" FROM (${jobsOpened(c, during)}) o
      UNION ALL
      SELECT 'searches', e."createdAt", e."searchId" FROM "SearchEvent" e
      WHERE e."userId" = ${c.userId} AND e."kind" = 'SEARCH' AND ${during(Prisma.sql`e."createdAt"`)}
      UNION ALL
      SELECT 'saved', b."createdAt", b."id" FROM "SavedJob" b
      WHERE b."userId" = ${c.userId} AND ${during(Prisma.sql`b."createdAt"`)}
      UNION ALL
      SELECT 'followed', f."createdAt", f."id" FROM "CompanyFollow" f
      WHERE f."userId" = ${c.userId} AND ${during(Prisma.sql`f."createdAt"`)}
      UNION ALL
      SELECT 'shared', s."createdAt", s."id" FROM "JobShare" s
      WHERE s."sharerId" = ${c.userId} AND s."status" = 'SHARED' AND ${during(Prisma.sql`s."createdAt"`)}
      UNION ALL
      SELECT 'dismissed', d."createdAt", d."id" FROM "DismissedRecommendation" d
      WHERE d."userId" = ${c.userId} AND ${during(Prisma.sql`d."createdAt"`)}
      UNION ALL
      SELECT 'documents', r."createdAt", r."id" FROM "ResumeBuilderEvent" r
      WHERE r."userId" = ${c.userId} AND r."action" = 'GENERATE' AND r."outcome" = 'SUCCEEDED'
        AND ${during(Prisma.sql`r."createdAt"`)}`,
    p,
    {
      distinct: true,
      recordsSince: await recordsOf({ days: 'visits', opened: 'visits', searches: 'searches' }),
    }
  );
  return [
    {
      kind: 'tiles',
      key: 'did',
      title: 'What you did',
      wide: true,
      tiles: [
        tileOf('days', 'Days you were here', s.days, { ...PLAIN, unit: 'days' }),
        tileOf('opened', 'Jobs opened', s.opened, PLAIN),
        tileOf('searches', 'Searches', s.searches, { ...PLAIN, href: '/candidate/jobs' }),
        tileOf('saved', 'Jobs saved', s.saved, { ...PLAIN, href: '/candidate/saved-jobs' }),
        tileOf('followed', 'Companies followed', s.followed, {
          ...PLAIN,
          href: '/candidate/following',
        }),
        tileOf('shared', 'Jobs shared', s.shared, PLAIN),
        tileOf('dismissed', 'Suggestions turned down', s.dismissed, {
          ...PLAIN,
          help: 'Each one teaches your suggestions what not to show.',
        }),
        tileOf('documents', 'Resume PDFs made', s.documents, {
          ...PLAIN,
          href: '/candidate/resume-builder',
        }),
      ],
    },
    {
      kind: 'trend',
      key: 'activity',
      title: 'Searching and reading over time',
      text: 'Jobs you opened and searches you made.',
      wide: true,
      series: [
        lineOf('opened', 'Jobs opened', s.opened),
        lineOf('searches', 'Searches', s.searches),
      ],
      empty: {
        text: 'No searches or jobs opened in this period.',
        action: { label: 'Find jobs', href: '/candidate/jobs' },
      },
    },
  ];
}

async function searched(c: CandidateContext, p: Period): Promise<Block> {
  // Kept on their account since they signed up; the last look decides the period
  const rows = await prisma.$queryRaw<
    Array<{ query: string | null; location: string | null; hits: number; found: number | null }>
  >`
    SELECT h."query", h."location", SUM(h."hits")::int AS "hits",
           (ARRAY_AGG(COALESCE(h."matchCount", h."resultsCount") ORDER BY h."lastSeenAt" DESC))[1]::int AS "found"
    FROM "SearchHistory" h
    WHERE h."userId" = ${c.userId} AND h."searchType" = 'JOB' AND ${within(Prisma.sql`h."lastSeenAt"`, p)}
      AND COALESCE(NULLIF(TRIM(h."query"), ''), NULLIF(TRIM(h."location"), '')) IS NOT NULL
    GROUP BY 1, 2 ORDER BY 3 DESC, MAX(h."lastSeenAt") DESC LIMIT 10`;
  return {
    kind: 'table',
    key: 'searched',
    title: 'What you search for',
    text: 'Your searches in this period and how many jobs each found last time.',
    columns: [
      { key: 'search', label: 'Search' },
      { key: 'hits', label: 'Times', unit: 'count' },
      { key: 'found', label: 'Jobs found', unit: 'count' },
    ],
    rows: rows.map((r) => {
      const place = r.location
        ?.split('|')
        .map((x) => x.split(',')[0].trim())
        .filter(Boolean)
        .join(' or ');
      const q = new URLSearchParams();
      if (r.query) q.set('keyword', r.query);
      if (r.location) q.set('location', r.location);
      return {
        search: [r.query, place && `in ${place}`].filter(Boolean).join(' '),
        href: `/candidate/jobs?${q.toString()}`,
        hits: r.hits,
        found: r.found,
      };
    }),
    empty: { text: 'No searches with words or a place in this period.' },
  };
}

async function alerts(c: CandidateContext): Promise<Block> {
  const rows = await prisma.$queryRaw<
    Array<{ name: string; frequency: string; active: boolean; matches: number; last: Date | null }>
  >`
    SELECT l."name", l."frequency"::text AS "frequency", l."isActive" AS "active",
           l."newMatchCount"::int AS "matches", l."lastNotifiedAt" AS "last"
    FROM "JobAlert" l WHERE l."userId" = ${c.userId}
    ORDER BY l."isActive" DESC, l."newMatchCount" DESC LIMIT 10`;
  return {
    kind: 'table',
    key: 'alerts',
    title: 'Your job alerts',
    text: 'New jobs each one found the last time it ran.',
    link: { label: 'Manage alerts', href: '/candidate/job-alerts' },
    columns: [
      { key: 'name', label: 'Alert' },
      { key: 'how', label: 'How often', pill: true },
      { key: 'matches', label: 'New jobs', unit: 'count' },
      { key: 'last', label: 'Last sent', date: true },
    ],
    rows: rows.map((r) => {
      const on = r.active && r.frequency !== 'OFF';
      return {
        name: r.name,
        how: on ? (r.frequency === 'INSTANT' ? 'Every hour' : plain(r.frequency)) : 'Off',
        howTone: on ? 'good' : 'neutral',
        matches: r.matches,
        last: r.last?.toISOString() ?? null,
      };
    }),
    empty: {
      text: 'You have no job alert. One brings new jobs to you while you do something else.',
      action: { label: 'Create an alert', href: '/candidate/job-alerts' },
    },
  };
}

async function following(c: CandidateContext, p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<
    Array<{ name: string; slug: string | null; open: number; fresh: number }>
  >`
    SELECT k."companyName" AS "name", CASE WHEN k."publicSearchable" THEN k."slug" END AS "slug",
           (COUNT(j."id") FILTER (WHERE j."status" = 'OPEN'))::int AS "open",
           (COUNT(j."id") FILTER (WHERE j."status" = 'OPEN' AND ${within(Prisma.sql`j."publishedAt"`, p)}))::int AS "fresh"
    FROM "CompanyFollow" f JOIN "CompanyProfile" k ON k."id" = f."companyId"
    -- A confidential job says nothing of its company, here either
    LEFT JOIN "JobPost" j ON j."companyId" = k."id" AND NOT j."isConfidential"
    WHERE f."userId" = ${c.userId}
    GROUP BY k."id", k."companyName", k."publicSearchable", k."slug"
    ORDER BY 4 DESC, 3 DESC, 1 LIMIT 10`;
  return {
    kind: 'table',
    key: 'following',
    title: 'Companies you follow',
    text: 'Their open jobs, and those posted in this period.',
    link: { label: 'All of them', href: '/candidate/following' },
    columns: [
      { key: 'company', label: 'Company' },
      { key: 'fresh', label: 'New jobs', unit: 'count' },
      { key: 'open', label: 'Open now', unit: 'count' },
    ],
    rows: rows.map((r) => ({
      company: r.name,
      href: r.slug ? `/companies/${r.slug}` : null,
      fresh: r.fresh,
      open: r.open,
    })),
    empty: {
      text: 'You follow no company. Follow some, and their new jobs come to you.',
      action: { label: 'Find companies', href: '/candidate/companies' },
    },
  };
}

async function hours(c: CandidateContext, p: Period): Promise<Block> {
  const cells = await prisma.$queryRaw<Array<{ dow: number; hour: number; value: number }>>`
    SELECT EXTRACT(ISODOW FROM ${indiaTime(Prisma.sql`v."createdAt"`)})::int AS "dow",
           EXTRACT(HOUR FROM ${indiaTime(Prisma.sql`v."createdAt"`)})::int AS "hour", COUNT(*)::int AS "value"
    FROM "PageView" v WHERE v."userId" = ${c.userId} AND ${within(Prisma.sql`v."createdAt"`, p)}
    GROUP BY 1, 2`;
  return {
    kind: 'hours',
    key: 'hours',
    title: 'When you look for work',
    text: 'Pages you opened, by day and hour, India time.',
    valueName: 'Pages',
    wide: true,
    cells,
    empty: { text: 'Shows once you have opened a few pages in this period.' },
  };
}

/** What the resume tools and the plan did for them, and what is left */
async function tools(c: CandidateContext, p: Period): Promise<Block> {
  const [quota, [row], [plan]] = await Promise.all([
    getResumeParseQuota(c.userId, p.now),
    prisma.$queryRaw<
      Array<{
        versions: number;
        read: number;
        opens: number;
        reviews: number;
        helpful: number;
        boosts: number;
      }>
    >`
      SELECT (SELECT COUNT(*)::int FROM "ResumeDesign" d WHERE d."userId" = ${c.userId}) AS "versions",
             (SELECT COUNT(*)::int FROM "ResumeParseUsage" u WHERE u."userId" = ${c.userId}
               AND u."status" = 'SUCCEEDED' AND ${within(Prisma.sql`u."createdAt"`, p)}) AS "read",
             (SELECT COALESCE(SUM(s."openCount"), 0)::int FROM "JobShare" s WHERE s."sharerId" = ${c.userId}
               AND s."status" = 'SHARED' AND ${within(Prisma.sql`s."createdAt"`, p)}) AS "opens",
             (SELECT COUNT(*)::int FROM "CompanyReview" r WHERE r."userId" = ${c.userId}
               AND r."status" <> 'DELETED') AS "reviews",
             (SELECT COALESCE(SUM(r."helpfulCount"), 0)::int FROM "CompanyReview" r WHERE r."userId" = ${c.userId}
               AND r."status" = 'APPROVED') AS "helpful",
             (SELECT COALESCE(-SUM(l."delta"), 0)::int FROM "ResourceLedger" l WHERE l."userId" = ${c.userId}
               AND l."refType" = 'PROFILE_BOOST' AND l."reason" = 'CONSUME'
               AND ${within(Prisma.sql`l."createdAt"`, p)}) AS "boosts"`,
    prisma.$queryRaw<Array<{ name: string; until: Date }>>`
      SELECT pl."name", e."validUntil" AS "until"
      FROM "Entitlement" e JOIN "Plan" pl ON pl."id" = e."planId"
      WHERE e."userId" = ${c.userId} AND e."status" = 'ACTIVE' AND e."validUntil" > ${p.now}
        AND pl."category" = 'CANDIDATE_PREMIUM'
      ORDER BY e."validUntil" DESC LIMIT 1`,
  ]);
  const tiles: Tile[] = [
    {
      key: 'versions',
      label: 'Resume versions kept',
      value: row.versions,
      href: '/candidate/resume-builder',
    },
    {
      key: 'read',
      label: 'AI resume readings left this month',
      value: quota.remaining,
      note: row.read ? `${many(row.read, 'resume')} read in this period` : undefined,
    },
    {
      key: 'opens',
      label: 'Times your shared jobs were opened',
      value: row.opens,
    },
    {
      key: 'reviews',
      label: 'Company reviews you wrote',
      value: row.reviews,
      note: row.helpful ? `Marked helpful ${many(row.helpful, 'time')}` : undefined,
      href: '/candidate/reviews',
    },
  ];
  if (plan) {
    tiles.push({
      key: 'plan',
      label: `${plan.name}: days left`,
      value: Math.max(0, Math.ceil((plan.until.getTime() - p.now.getTime()) / 86_400_000)),
      unit: 'days',
      note: row.boosts ? `${many(row.boosts, 'boost day')} used in this period` : undefined,
      href: '/billing/plans',
    });
  }
  return {
    kind: 'tiles',
    key: 'tools',
    title: plan ? 'Your tools and plan' : 'Your tools',
    wide: true,
    tiles,
  };
}

export const ACTIVITY: Array<Part<CandidateContext>> = [
  { key: 'did', title: 'What you did', load: did },
  { key: 'searched', title: 'What you search for', load: searched },
  { key: 'alerts', title: 'Your job alerts', load: alerts },
  { key: 'following', title: 'Companies you follow', load: following },
  { key: 'tools', title: 'Your tools', load: tools },
  { key: 'hours', title: 'When you look for work', load: hours },
];
