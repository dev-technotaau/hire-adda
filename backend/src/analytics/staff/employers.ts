/** Staff analytics, Employers: who joins, whether they get to a hire, and which companies are busiest. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { peopleSeen } from '../../staff-dashboard/people-active';
import { lineOf, percentOf, tileOf, type Block } from '../blocks';
import { inEither, measure, within, type Counted } from '../measure';
import { placeOf } from '../names';
import type { Period } from '../period';
import type { Part } from '../run';
import { cameBack, signUpWays } from './candidates';
import { KEEP, namedRows, type StaffContext } from './context';
import { recordsBegan } from '../records';

const can = (c: StaffContext) => c.can('analytics.users');
/** Companies someone here runs; the rest are the ones external jobs name */
const REGISTERED = Prisma.sql`k."userId" IS NOT NULL AND k."mergedIntoId" IS NULL`;

async function companies(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const recordsSince = await recordsBegan('visits');
  const [s, active, [now]] = await Promise.all([
    measure(
      ['joined', 'verified', 'jobs', 'claims'] as const,
      Prisma.sql`
        SELECT 'joined'::text AS "kind", u."createdAt" AS "at", u."id" AS "id" FROM "User" u
        WHERE u."role" = 'EMPLOYER' AND ${during(Prisma.sql`u."createdAt"`)}
        UNION ALL
        SELECT 'verified', k."verifiedAt", k."id" FROM "CompanyProfile" k
        WHERE ${REGISTERED} AND k."isVerified" AND ${during(Prisma.sql`k."verifiedAt"`)}
        UNION ALL
        SELECT 'jobs', j."createdAt", j."id" FROM "JobPost" j
        WHERE j."origin" = 'NATIVE' AND ${during(Prisma.sql`j."createdAt"`)}
        UNION ALL
        SELECT 'claims', c."createdAt", c."id" FROM "CompanyClaim" c WHERE ${during(Prisma.sql`c."createdAt"`)}`,
      p,
      { distinct: true }
    ),
    measure(
      ['active'] as const,
      Prisma.sql`SELECT 'active'::text AS "kind", s."at", s."id"
        FROM (${peopleSeen(p.before?.from ?? p.from)}) s WHERE s."role" = 'EMPLOYER'`,
      p,
      { distinct: true, recordsSince }
    ),
    prisma.$queryRaw<
      Array<{
        accounts: number;
        companies: number;
        verified: number;
        hiring: number;
        teams: number;
        paying: number;
      }>
    >`
      SELECT (SELECT COUNT(*)::int FROM "User" u WHERE u."role" = 'EMPLOYER') AS "accounts",
             COUNT(*)::int AS "companies", (COUNT(*) FILTER (WHERE k."isVerified"))::int AS "verified",
             (COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM "JobPost" j WHERE j."companyId" = k."id"
                AND j."status" = 'OPEN' AND j."origin" = 'NATIVE')))::int AS "hiring",
             (SELECT COUNT(DISTINCT m."companyId")::int FROM "EmployerTeamMember" m WHERE m."status" = 'ACTIVE') AS "teams",
             (SELECT COUNT(DISTINCT e."userId")::int FROM "Entitlement" e JOIN "Plan" l ON l."id" = e."planId"
               JOIN "User" u ON u."id" = e."userId" AND u."role" = 'EMPLOYER'
               WHERE e."status" = 'ACTIVE' AND e."validUntil" > ${p.now} AND l."basePricePaise" > 0) AS "paying"
      FROM "CompanyProfile" k WHERE ${REGISTERED}`,
  ]);
  return [
    {
      kind: 'tiles',
      key: 'companies',
      title: 'Employers',
      wide: true,
      link: { label: 'All employers', href: '/super-admin/users?role=EMPLOYER' },
      tiles: [
        tileOf('joined', 'New employers', s.joined, {
          note: `${now.accounts.toLocaleString('en-IN')} in all`,
        }),
        tileOf('active', 'Here in the period', active.active, {
          help: 'Different employer accounts, team members included, that opened a page or did something.',
        }),
        tileOf('jobs', 'Jobs they made', s.jobs),
        tileOf('verified', 'Companies verified', s.verified, {
          note: `${now.verified} of ${now.companies} companies carry the badge`,
        }),
        {
          key: 'hiring',
          label: 'With an open job now',
          value: percentOf(now.hiring, now.companies),
          unit: 'percent',
          note: `${now.hiring} of ${now.companies}`,
        },
        { key: 'teams', label: 'Companies with a team', value: now.teams },
        { key: 'paying', label: 'On a paid plan', value: now.paying },
        tileOf('claims', 'Company claims', s.claims, { good: undefined }),
      ],
    },
    {
      kind: 'trend',
      key: 'growth',
      title: 'New and active employers',
      wide: true,
      series: [lineOf('active', 'Here', active.active), lineOf('joined', 'New', s.joined)],
      empty: { text: 'No employer signed up or came by in this period.' },
    },
  ];
}

async function journey(_c: StaffContext, p: Period): Promise<Block> {
  const [r] = await prisma.$queryRaw<
    Array<{
      joined: number;
      setUp: number;
      verified: number;
      posted: number;
      applicants: number;
      hired: number;
    }>
  >`
    WITH n AS (
      SELECT u."id", k."id" AS "company", k."onboardingCompletedAt" IS NOT NULL AS "setUp",
             COALESCE(k."isVerified", FALSE) AS "verified",
             EXISTS (SELECT 1 FROM "JobPost" j WHERE j."companyId" = k."id" AND j."publishedAt" IS NOT NULL) AS "posted",
             EXISTS (SELECT 1 FROM "JobApplication" a JOIN "JobPost" j ON j."id" = a."jobId"
                     WHERE j."companyId" = k."id") AS "applicants",
             EXISTS (SELECT 1 FROM "JobApplication" a JOIN "JobPost" j ON j."id" = a."jobId"
                     WHERE j."companyId" = k."id" AND a."status" = 'HIRED') AS "hired"
      FROM "User" u LEFT JOIN "CompanyProfile" k ON k."userId" = u."id"
      WHERE u."role" = 'EMPLOYER' AND ${within(Prisma.sql`u."createdAt"`, p)}
        -- Someone who joined another company's team has no company of their own to set up
        AND NOT (k."id" IS NULL AND EXISTS (SELECT 1 FROM "EmployerTeamMember" m WHERE m."userId" = u."id"))
    )
    SELECT COUNT(*)::int AS "joined", (COUNT(*) FILTER (WHERE "setUp"))::int AS "setUp",
           (COUNT(*) FILTER (WHERE "verified"))::int AS "verified", (COUNT(*) FILTER (WHERE "posted"))::int AS "posted",
           (COUNT(*) FILTER (WHERE "applicants"))::int AS "applicants", (COUNT(*) FILTER (WHERE "hired"))::int AS "hired"
    FROM n`;
  return {
    kind: 'funnel',
    key: 'journey',
    title: 'From signing up to a hire',
    text: 'Employers who joined in this period, team members left out. Each step counts everyone who did it, in any order.',
    steps: r.joined
      ? [
          { label: 'Signed up', value: r.joined },
          { label: 'Set up the company', value: r.setUp },
          { label: 'Verified', value: r.verified },
          { label: 'Had a job live', value: r.posted },
          { label: 'Got an applicant', value: r.applicants },
          { label: 'Hired someone', value: r.hired },
        ]
      : [],
    empty: { text: 'No employer signed up in this period.' },
  };
}

async function whoTheyAre(_c: StaffContext): Promise<Block[]> {
  const group = (label: Prisma.Sql) => prisma.$queryRaw<Counted[]>`
    SELECT ${label} AS "label", COUNT(*)::int AS "value", NULL::int AS "before"
    FROM "CompanyProfile" k WHERE ${REGISTERED} GROUP BY 1 ORDER BY 2 DESC LIMIT 60`;
  const [industries, sizes, places, kinds] = await Promise.all([
    group(Prisma.sql`NULLIF(TRIM(k."industry"), '')`),
    group(Prisma.sql`NULLIF(TRIM(k."companySize"), '')`),
    group(Prisma.sql`COALESCE(NULLIF(TRIM(k."city"), ''), NULLIF(TRIM(k."headquarters"), ''))`),
    group(Prisma.sql`CASE WHEN k."accountType"::text = 'INDIVIDUAL' THEN 'Individual'
      WHEN k."hiringType"::text = 'CONSULTANCY' THEN 'Agency or consultancy' ELSE 'Company hiring for itself' END`),
  ]);
  const empty = { text: 'No company yet.' };
  return [
    {
      kind: 'bars',
      key: 'industries',
      title: 'Industries',
      text: 'Every registered company, whatever the period.',
      valueName: 'Companies',
      rows: namedRows(industries, (x) => x, 10, 'Not given'),
      empty,
    },
    {
      kind: 'bars',
      key: 'places',
      title: 'Where they are',
      valueName: 'Companies',
      rows: namedRows(places, placeOf, 10, 'Not given'),
      empty,
    },
    {
      kind: 'split',
      key: 'kinds',
      title: 'Kinds of employers',
      valueName: 'Companies',
      parts: namedRows(kinds).map((r) => ({ key: r.label, label: r.label, value: r.value })),
      empty,
    },
    {
      kind: 'bars',
      key: 'sizes',
      title: 'Company size',
      valueName: 'Companies',
      rows: namedRows(sizes, (x) => `${x.replace('-', '–')} people`, 8, 'Not given'),
      empty,
    },
  ];
}

async function busiest(_c: StaffContext, p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<
    Array<{
      id: string;
      name: string;
      verified: boolean;
      open: number;
      jobs: number;
      applicants: number;
      profiles: number;
      unlocked: number;
    }>
  >`
    SELECT * FROM (
      SELECT k."id", k."companyName" AS "name", k."isVerified" AS "verified",
             (SELECT COUNT(*)::int FROM "JobPost" j WHERE j."companyId" = k."id" AND j."status" = 'OPEN') AS "open",
             (SELECT COUNT(*)::int FROM "JobPost" j WHERE j."companyId" = k."id" AND j."origin" = 'NATIVE'
               AND ${within(Prisma.sql`j."createdAt"`, p)}) AS "jobs",
             (SELECT COUNT(*)::int FROM "JobApplication" a JOIN "JobPost" j ON j."id" = a."jobId"
               WHERE j."companyId" = k."id" AND ${within(Prisma.sql`a."appliedAt"`, p)}) AS "applicants",
             (SELECT COUNT(DISTINCT w."profileUserId")::int FROM "ProfileView" w
               WHERE (w."viewerId" = k."userId" OR w."viewerId" IN (SELECT m."userId" FROM "EmployerTeamMember" m WHERE m."companyId" = k."id"))
                 AND ${within(Prisma.sql`w."createdAt"`, p)}) AS "profiles",
             (SELECT COUNT(*)::int FROM "ResourceLedger" l
               WHERE (l."userId" = k."userId" OR l."userId" IN (SELECT m."userId" FROM "EmployerTeamMember" m WHERE m."companyId" = k."id"))
                 AND l."refType" = 'CV_UNLOCK' AND l."reason" = 'CONSUME' AND ${within(Prisma.sql`l."createdAt"`, p)}) AS "unlocked"
      FROM "CompanyProfile" k WHERE ${REGISTERED}
    ) x
    WHERE x."jobs" + x."applicants" + x."profiles" + x."unlocked" > 0
    ORDER BY x."applicants" DESC, x."unlocked" DESC, x."jobs" DESC, x."profiles" DESC LIMIT 15`;
  return {
    kind: 'table',
    key: 'busiest',
    title: 'Busiest companies',
    text: 'Registered companies that posted, got applicants or used the CV database in this period.',
    wide: true,
    columns: [
      { key: 'name', label: 'Company' },
      { key: 'state', label: 'Badge', pill: true },
      { key: 'open', label: 'Open jobs', unit: 'count' },
      { key: 'jobs', label: 'Jobs made', unit: 'count' },
      { key: 'applicants', label: 'Applicants', unit: 'count' },
      { key: 'profiles', label: 'Profiles opened', unit: 'count' },
      { key: 'unlocked', label: 'Contacts unlocked', unit: 'count' },
    ],
    rows: rows.map((r) => ({
      name: r.name,
      state: r.verified ? 'Verified' : 'Not verified',
      stateTone: r.verified ? 'good' : 'neutral',
      open: r.open,
      jobs: r.jobs,
      applicants: r.applicants,
      profiles: r.profiles,
      unlocked: r.unlocked,
    })),
    empty: { text: 'No registered company did any of it in this period.' },
  };
}

export const EMPLOYERS: Array<Part<StaffContext>> = [
  { key: 'companies', title: 'Employers', can, keep: KEEP.events, load: companies },
  { key: 'journey', title: 'From signing up to a hire', can, keep: KEEP.events, load: journey },
  {
    key: 'back',
    title: 'Do new employers come back?',
    can,
    keep: KEEP.heavy,
    load: (_c, p) => cameBack('EMPLOYER', p),
  },
  { key: 'busiest', title: 'Busiest companies', can, keep: KEEP.events, load: busiest },
  {
    key: 'ways',
    title: 'How they signed up',
    can,
    keep: KEEP.events,
    load: (_c, p) => signUpWays('EMPLOYER', p),
  },
  { key: 'who', title: 'Who they are', can, keep: KEEP.heavy, load: whoTheyAre },
];
