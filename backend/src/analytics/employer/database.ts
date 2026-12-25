/** Employer analytics, CV database: what the team searches for, whom it contacts, and what came of it. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { lineOf, percentOf, tileOf, type Block } from '../blocks';
import { inEither, measure, within } from '../measure';
import type { Period } from '../period';
import { recordsOf } from '../records';
import { furthest, MADE_BY_EMPLOYER } from '../pipeline';
import type { Part } from '../run';
import { byOurPeople, COMPANYS, ofCompany, type EmployerReportContext } from './context';

type C = EmployerReportContext;

const KINDS = [
  'searches',
  'opened',
  'saved',
  'unlocked',
  'resumes',
  'asked',
  'accepted',
  'added',
] as const;

/** Contacts unlocked for the company, with its credits or by its people */
const unlocks = (c: C, during: (at: Prisma.Sql) => Prisma.Sql) => Prisma.sql`
  SELECT l."createdAt" AS "at", l."refId" AS "candidate", l."userId"
  FROM "ResourceLedger" l
  LEFT JOIN "EntitlementResource" r ON r."id" = l."entitlementResourceId"
  LEFT JOIN "Entitlement" e ON e."id" = r."entitlementId"
  WHERE l."refType" = 'CV_UNLOCK' AND l."reason" = 'CONSUME'
    AND (${byOurPeople(Prisma.sql`l."userId"`, c)} OR e."userId" = ${c.ownerUserId})
    AND ${during(Prisma.sql`l."createdAt"`)}`;

async function outreach(c: C, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const s = await measure(
    KINDS,
    Prisma.sql`
      SELECT 'searches'::text AS "kind", e."createdAt" AS "at", e."searchId" AS "id"
      FROM "SearchEvent" e WHERE ${byOurPeople(Prisma.sql`e."userId"`, c)} AND e."surface" = 'CANDIDATES'
        AND e."kind" = 'SEARCH' AND ${during(Prisma.sql`e."createdAt"`)}
      UNION ALL
      SELECT 'opened', w."createdAt", w."profileUserId" FROM "ProfileView" w
      WHERE ${byOurPeople(Prisma.sql`w."viewerId"`, c)} AND ${during(Prisma.sql`w."createdAt"`)}
      UNION ALL
      SELECT 'saved', b."savedAt", b."candidateId" FROM "SavedCandidate" b
      WHERE ${byOurPeople(Prisma.sql`b."employerId"`, c)} AND ${during(Prisma.sql`b."savedAt"`)}
      UNION ALL
      SELECT 'unlocked', u."at", u."candidate" FROM (${unlocks(c, during)}) u
      UNION ALL
      SELECT 'resumes', d."createdAt", d."candidateUserId" FROM "CvDownload" d
      WHERE d."companyId" = ${c.companyId} AND ${during(Prisma.sql`d."createdAt"`)}
      UNION ALL
      SELECT 'asked', q."createdAt", q."id" FROM "CandidateConnectRequest" q
      WHERE q."companyId" = ${c.companyId} AND ${during(Prisma.sql`q."createdAt"`)}
      UNION ALL
      SELECT 'accepted', q."respondedAt", q."id" FROM "CandidateConnectRequest" q
      WHERE q."companyId" = ${c.companyId} AND q."status" = 'ACCEPTED' AND ${during(Prisma.sql`q."respondedAt"`)}
      UNION ALL
      SELECT 'added', a."appliedAt", a."id" FROM ${COMPANYS}
      WHERE ${ofCompany(c)} AND ${MADE_BY_EMPLOYER} AND ${during(Prisma.sql`a."appliedAt"`)}`,
    p,
    {
      distinct: true,
      recordsSince: await recordsOf({ searches: 'searches', opened: 'profileViews' }),
    }
  );
  const [reached] = await prisma.$queryRaw<
    Array<{ added: number; offered: number; hired: number }>
  >`
    SELECT COUNT(*)::int AS "added", (COUNT(*) FILTER (WHERE f."rank" >= 4))::int AS "offered",
           (COUNT(*) FILTER (WHERE f."rank" >= 5))::int AS "hired"
    FROM (${furthest(
      COMPANYS,
      Prisma.sql`${ofCompany(c)} AND ${MADE_BY_EMPLOYER} AND ${within(Prisma.sql`a."appliedAt"`, p)}`
    )}) f`;
  const steps = [
    { label: 'Profiles opened', value: s.opened.now },
    { label: 'Contacts unlocked', value: s.unlocked.now },
    { label: 'Added to a job', value: reached.added },
    { label: 'Offer', value: reached.offered },
    { label: 'Hired', value: reached.hired },
  ];
  return [
    {
      kind: 'tiles',
      key: 'outreach',
      title: 'Your team in the CV database',
      wide: true,
      tiles: [
        tileOf('searches', 'Searches', s.searches),
        tileOf('opened', 'Profiles opened', s.opened, {
          help: 'Different candidates whose profile someone in your team opened, applicants included.',
        }),
        tileOf('unlocked', 'Contacts unlocked', s.unlocked, {
          help: 'Each candidate once: a contact stays open for the whole team.',
        }),
        tileOf('added', 'Added to a job', s.added, {
          help: 'People you shortlisted or selected without them applying.',
        }),
        tileOf('saved', 'Candidates saved', s.saved, { href: '/employer/candidates' }),
        tileOf('resumes', 'Resumes downloaded', s.resumes),
        tileOf('asked', 'Requests to connect', s.asked, {
          help: 'Sent to anonymous candidates.',
        }),
        tileOf('accepted', 'Requests accepted', s.accepted, {
          note:
            s.asked.now > 0
              ? `${Math.round(percentOf(s.accepted.now, s.asked.now) ?? 0)}% of those sent`
              : undefined,
        }),
      ],
    },
    {
      kind: 'trend',
      key: 'work',
      title: 'Searching over time',
      text: 'Profiles your team opened and contacts it unlocked.',
      series: [
        lineOf('opened', 'Profiles opened', s.opened),
        lineOf('unlocked', 'Contacts unlocked', s.unlocked),
      ],
      empty: {
        text: 'Nobody in your team used the CV database in this period.',
        action: { label: 'Search candidates', href: '/employer/candidates' },
      },
    },
    {
      kind: 'funnel',
      key: 'funnel',
      title: 'From a profile to a hire',
      text: 'People you found yourself in this period.',
      steps: steps.some((x) => x.value > 0) ? steps : [],
      empty: { text: 'Shows once your team has opened profiles in this period.' },
    },
  ];
}

/** "Noida, Uttar Pradesh|Gurugram, Haryana" → "Noida or Gurugram" */
export const placesOf = (location: string | null) =>
  (location ?? '')
    .split('|')
    .map((x) => x.split(',')[0].trim())
    .filter(Boolean)
    .join(' or ');

async function searches(c: C, p: Period): Promise<Block[]> {
  const rows = await prisma.$queryRaw<
    Array<{ query: string | null; location: string | null; times: number; found: number | null }>
  >`
    SELECT e."query", e."location", COUNT(DISTINCT e."searchId")::int AS "times",
           (ARRAY_AGG(e."resultCount" ORDER BY e."createdAt" DESC))[1]::int AS "found"
    FROM "SearchEvent" e
    WHERE ${byOurPeople(Prisma.sql`e."userId"`, c)} AND e."surface" = 'CANDIDATES' AND e."kind" = 'SEARCH'
      AND COALESCE(e."query", e."location") IS NOT NULL AND ${within(Prisma.sql`e."createdAt"`, p)}
    GROUP BY 1, 2 ORDER BY 3 DESC, 4 LIMIT 40`;
  const named = rows.map((r) => {
    const place = placesOf(r.location);
    const q = new URLSearchParams();
    if (r.query) q.set('keyword', r.query);
    if (r.location) q.set('location', r.location);
    return {
      search: [r.query, place && `in ${place}`].filter(Boolean).join(' '),
      href: `/employer/candidates?${q.toString()}`,
      times: r.times,
      found: r.found,
    };
  });
  const columns = [
    { key: 'search', label: 'Search' },
    { key: 'times', label: 'Times', unit: 'count' as const },
    { key: 'found', label: 'Candidates found', unit: 'count' as const },
  ];
  return [
    {
      kind: 'table',
      key: 'searches',
      title: 'What your team searches for',
      text: 'The most frequent searches in this period.',
      columns,
      rows: named.slice(0, 10),
      empty: { text: 'No search with words or a place in this period.' },
    },
    {
      kind: 'table',
      key: 'few',
      title: 'Searches that found almost nobody',
      text: 'Fewer than 5 candidates. Fewer words or a wider place finds more.',
      columns,
      rows: named.filter((r) => r.found !== null && r.found < 5).slice(0, 10),
      empty: { text: 'Every search found candidates.' },
    },
  ];
}

async function whom(c: C, p: Period): Promise<Block> {
  // Only what they are, never who: anonymous candidates are among them
  const rows = await prisma.$queryRaw<Array<{ label: string; value: number }>>`
    SELECT COALESCE(NULLIF(TRIM(q."currentRole"), ''), NULLIF(TRIM(q."headline"), ''), 'Role not given') AS "label",
           COUNT(DISTINCT q."id")::int AS "value"
    FROM "ProfileView" w JOIN "CandidateProfile" q ON q."userId" = w."profileUserId"
    WHERE ${byOurPeople(Prisma.sql`w."viewerId"`, c)} AND ${within(Prisma.sql`w."createdAt"`, p)}
    GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 8`;
  return {
    kind: 'bars',
    key: 'whom',
    title: 'Whose profiles your team opens',
    text: 'By the role on the profile.',
    valueName: 'Candidates',
    rows: rows.map((r) => ({
      ...r,
      label: r.label.length > 60 ? `${r.label.slice(0, 59)}…` : r.label,
    })),
    empty: { text: 'Nobody in your team opened a profile in this period.' },
  };
}

export const DATABASE: Array<Part<C>> = [
  { key: 'outreach', title: 'Your team in the CV database', load: outreach },
  { key: 'searches', title: 'What your team searches for', load: searches },
  { key: 'whom', title: 'Whose profiles your team opens', load: whom },
];
