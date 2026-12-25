/** Employer analytics, Company page: who visits it, who follows, and what people say. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { employerService } from '../../services/employer.service';
import { sourceSql } from '../../tracking/click-ids';
import { lineOf, many, tileOf, topRows, type Block, type Row } from '../blocks';
import { inEither, measure, within } from '../measure';
import { addedUp, DEVICES, placeOf, sourceName } from '../names';
import type { Period } from '../period';
import { recordsBegan } from '../records';
import type { Part } from '../run';
import { companyViewsCte } from '../visits';
import type { EmployerReportContext } from './context';

type C = EmployerReportContext;

async function page(c: C, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const [visits, s, [now], completeness] = await Promise.all([
    c.slug
      ? measure(
          ['visits', 'jobs', 'reviews'] as const,
          Prisma.sql`WITH ${companyViewsCte(c.slug, c.ownPeople, p)}
            SELECT 'visits'::text AS "kind", v."at", v."sessionId" AS "id" FROM cv v
            UNION ALL
            SELECT 'jobs', v."at", v."sessionId" FROM cv v WHERE v."path" LIKE ${`/companies/${c.slug}/jobs%`}
            UNION ALL
            SELECT 'reviews', v."at", v."sessionId" FROM cv v WHERE v."path" LIKE ${`/companies/${c.slug}/reviews%`}`,
          p,
          { distinct: true, recordsSince: await recordsBegan('visits') }
        )
      : null,
    measure(
      ['followers', 'reviews'] as const,
      Prisma.sql`
        SELECT 'followers'::text AS "kind", f."createdAt" AS "at", f."id" AS "id"
        FROM "CompanyFollow" f WHERE f."companyId" = ${c.companyId} AND ${during(Prisma.sql`f."createdAt"`)}
        UNION ALL
        SELECT 'reviews', r."createdAt", r."id" FROM "CompanyReview" r
        WHERE r."companyId" = ${c.companyId} AND r."status" = 'APPROVED' AND ${during(Prisma.sql`r."createdAt"`)}`,
      p,
      { distinct: true }
    ),
    prisma.$queryRaw<
      Array<{ followers: number; reviews: number; rating: number | null; industry: number | null }>
    >`
      SELECT (SELECT COUNT(*)::int FROM "CompanyFollow" f WHERE f."companyId" = ${c.companyId}) AS "followers",
             COALESCE(g."totalReviews", 0)::int AS "reviews",
             CASE WHEN g."totalReviews" > 0 THEN g."averageOverall"::float8 END AS "rating",
             g."industryAverage"::float8 AS "industry"
      FROM (SELECT 1) one LEFT JOIN "CompanyReviewAggregate" g ON g."companyId" = ${c.companyId}`,
    employerService.getProfileCompleteness(c.actorUserId),
  ]);
  const percent = Math.round(completeness?.percentage ?? 0);
  return [
    {
      kind: 'tiles',
      key: 'page',
      title: 'Your company page',
      wide: true,
      tiles: [
        ...(visits
          ? [
              tileOf('visits', 'Visits', visits.visits, {
                help: 'People who opened your company page, its jobs or its reviews. Your own team isn’t counted.',
              }),
              tileOf('jobs', 'Went on to your jobs list', visits.jobs),
              tileOf('readReviews', 'Read your reviews', visits.reviews),
            ]
          : [
              {
                key: 'visits',
                label: 'Visits',
                value: null,
                note: 'Your company has no public page yet',
              },
            ]),
        tileOf('followers', 'New followers', s.followers, {
          note: `${now.followers.toLocaleString('en-IN')} in all`,
          href: '/employer/followers',
        }),
        tileOf('reviews', 'New reviews', s.reviews, {
          note: `${now.reviews.toLocaleString('en-IN')} in all`,
          href: '/employer/reviews',
          good: undefined,
        }),
        {
          key: 'rating',
          label: 'Average rating',
          value: now.rating,
          unit: 'rating',
          note:
            now.rating === null
              ? 'No reviews yet'
              : now.industry
                ? `Your industry: ${now.industry.toFixed(1)}`
                : undefined,
        },
        {
          key: 'complete',
          label: 'Page filled in',
          value: percent,
          unit: 'percent',
          note:
            percent < 100 ? 'Candidates see what is on it before they apply' : 'Nothing is missing',
          href: '/employer/profile',
        },
      ],
    },
    {
      kind: 'trend',
      key: 'visits',
      title: 'Visits and followers over time',
      wide: true,
      series: [
        ...(visits ? [lineOf('visits', 'Visits', visits.visits)] : []),
        lineOf('followers', 'New followers', s.followers),
      ],
      empty: {
        text: 'No visits or new followers in this period. Every job you post leads people here.',
        action: { label: 'Edit your page', href: '/employer/profile' },
      },
    },
  ];
}

async function visitors(c: C, p: Period): Promise<Block[]> {
  const rows = c.slug
    ? await prisma.$queryRaw<Array<{ source: string; device: string | null; city: string | null }>>`
        WITH ${companyViewsCte(c.slug, c.ownPeople, { ...p, before: null })}
        SELECT DISTINCT ON (v."sessionId") ${sourceSql('v')} AS "source", v."device",
               CASE WHEN v."country" = 'IN' OR v."country" IS NULL THEN v."city" END AS "city"
        FROM cv v ORDER BY v."sessionId", v."at"`
    : [];
  const tally = (of: (v: (typeof rows)[number]) => string | null): Row[] => {
    const by = new Map<string, number>();
    for (const v of rows) {
      const label = of(v);
      if (label) by.set(label, (by.get(label) ?? 0) + 1);
    }
    return addedUp([...by].map(([label, value]) => ({ label, value })));
  };
  const empty = { text: 'Nobody visited your page in this period.' };
  return [
    {
      kind: 'bars',
      key: 'sources',
      title: 'How people find your page',
      valueName: 'Visits',
      rows: tally((v) => sourceName(v.source)).slice(0, 8),
      total: rows.length,
      empty,
    },
    {
      kind: 'bars',
      key: 'places',
      title: 'Where they are',
      valueName: 'Visits',
      rows: tally((v) => v.city && placeOf(v.city)).slice(0, 8),
      total: rows.length,
      empty,
    },
    {
      kind: 'split',
      key: 'devices',
      title: 'On what they read it',
      valueName: 'Visits',
      parts: tally((v) => (v.device ? (DEVICES[v.device] ?? v.device) : null)).map((r) => ({
        key: r.label,
        label: r.label,
        value: r.value,
      })),
      empty,
    },
  ];
}

const POINTS = [
  ['averageWorkLifeBalance', 'Work-life balance'],
  ['averageSalary', 'Salary and benefits'],
  ['averagePromotions', 'Promotions'],
  ['averageJobSecurity', 'Job security'],
  ['averageSkillDev', 'Skill development'],
  ['averageWorkSatisfaction', 'Work satisfaction'],
  ['averageCompanyCulture', 'Company culture'],
] as const;

async function ratings(c: C): Promise<Block[]> {
  const [row] = await prisma.$queryRaw<Array<Record<string, number> | undefined>>`
    SELECT "totalReviews"::float8 AS "totalReviews",
           "averageWorkLifeBalance"::float8 AS "averageWorkLifeBalance", "averageSalary"::float8 AS "averageSalary",
           "averagePromotions"::float8 AS "averagePromotions", "averageJobSecurity"::float8 AS "averageJobSecurity",
           "averageSkillDev"::float8 AS "averageSkillDev", "averageWorkSatisfaction"::float8 AS "averageWorkSatisfaction",
           "averageCompanyCulture"::float8 AS "averageCompanyCulture",
           "count5"::float8 AS "count5", "count4"::float8 AS "count4", "count3"::float8 AS "count3",
           "count2"::float8 AS "count2", "count1"::float8 AS "count1"
    FROM "CompanyReviewAggregate" WHERE "companyId" = ${c.companyId} AND "totalReviews" > 0`;
  const empty = {
    text: 'No reviews yet. They appear here once people who worked with you write one.',
    action: { label: 'Reviews', href: '/employer/reviews' },
  };
  return [
    {
      kind: 'bars',
      key: 'points',
      title: 'What people rate you on',
      text: 'The average on each point, out of 5.',
      unit: 'rating',
      valueName: 'Rating',
      rows: row ? topRows(POINTS.map(([key, label]) => ({ label, value: row[key] ?? 0 }))) : [],
      link: { label: 'Read the reviews', href: '/employer/reviews' },
      empty,
    },
    {
      kind: 'columns',
      key: 'stars',
      title: 'Reviews by stars',
      valueName: 'Reviews',
      rows: row
        ? [1, 2, 3, 4, 5].map((n) => ({
            label: n === 1 ? '1 star' : `${n} stars`,
            value: row[`count${n}`] ?? 0,
          }))
        : [],
      empty,
    },
  ];
}

async function followers(c: C, p: Period): Promise<Block[]> {
  const rows = await prisma.$queryRaw<
    Array<{ role: string | null; city: string | null; fresh: boolean }>
  >`
    SELECT NULLIF(TRIM(q."currentRole"), '') AS "role",
           COALESCE(NULLIF(TRIM(q."city"), ''), q."currentLocation") AS "city",
           (${within(Prisma.sql`f."createdAt"`, p)}) AS "fresh"
    FROM "CompanyFollow" f LEFT JOIN "CandidateProfile" q ON q."userId" = f."userId"
    WHERE f."companyId" = ${c.companyId} LIMIT 5000`;
  const by = new Map<string, number>();
  for (const r of rows) {
    const place = r.city && placeOf(r.city);
    if (place) by.set(place, (by.get(place) ?? 0) + 1);
  }
  return [
    {
      kind: 'bars',
      key: 'followers',
      title: 'Where your followers live',
      text: `${many(rows.length, 'follower')}: they hear about each new job you post.`,
      valueName: 'Followers',
      rows: topRows(
        [...by].map(([label, value]) => ({ label, value })),
        8
      ),
      total: rows.length,
      link: { label: 'See your followers', href: '/employer/followers' },
      empty: { text: 'Nobody follows your company yet.' },
    },
  ];
}

export const COMPANY: Array<Part<C>> = [
  { key: 'page', title: 'Your company page', load: page },
  { key: 'visitors', title: 'How people find your page', load: visitors },
  { key: 'followers', title: 'Where your followers live', load: followers },
  { key: 'ratings', title: 'What people rate you on', load: ratings },
];
