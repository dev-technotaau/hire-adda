/** Staff analytics, Candidates: who joins, how far they get, who comes back and who they are. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { addDays, startOfIndiaDay } from '../../community/india-time';
import { candidatesSkillsAndPlaces } from '../../staff-dashboard/candidate-tops';
import { peopleSeen } from '../../staff-dashboard/people-active';
import { getResumeParseUsage } from '../../services/admin-insights.service';
import { lineOf, many, percentOf, plain, tileOf, type Block } from '../blocks';
import { groupName, groupStart } from '../groups';
import { inEither, indiaTime, measure, nowAndBefore, within, type Counted } from '../measure';
import { EDUCATION, NOTICE } from '../names';
import type { Period } from '../period';
import type { Part } from '../run';
import { KEEP, namedRows, type StaffContext } from './context';
import { recordsBegan } from '../records';

const can = (c: StaffContext) => c.can('analytics.users');
const none = { text: 'No candidate signed up in this period.' };

async function people(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const recordsSince = await recordsBegan('visits');
  const [joined, active, [now]] = await Promise.all([
    measure(
      ['joined', 'setUp'] as const,
      Prisma.sql`
        SELECT 'joined'::text AS "kind", u."createdAt" AS "at", u."id" AS "id" FROM "User" u
        WHERE u."role" = 'CANDIDATE' AND ${during(Prisma.sql`u."createdAt"`)}
        UNION ALL
        SELECT 'setUp', c."onboardingCompletedAt", c."id" FROM "CandidateProfile" c
        WHERE ${during(Prisma.sql`c."onboardingCompletedAt"`)}`,
      p,
      { distinct: true }
    ),
    measure(
      ['active'] as const,
      Prisma.sql`SELECT 'active'::text AS "kind", s."at", s."id"
        FROM (${peopleSeen(p.before?.from ?? p.from)}) s WHERE s."role" = 'CANDIDATE'`,
      p,
      { distinct: true, recordsSince }
    ),
    prisma.$queryRaw<
      Array<{
        all: number;
        profiles: number;
        resume: number;
        verified: number;
        looking: number;
        premium: number;
        hidden: number;
        complete: number | null;
      }>
    >`
      SELECT (SELECT COUNT(*)::int FROM "User" u WHERE u."role" = 'CANDIDATE') AS "all",
             COUNT(*)::int AS "profiles",
             (COUNT(*) FILTER (WHERE c."resume" IS NOT NULL OR c."generatedResumeUrl" IS NOT NULL))::int AS "resume",
             (SELECT COUNT(DISTINCT v."userId")::int FROM "VerificationRequest" v
               WHERE v."type" = 'IDENTITY' AND v."status" = 'APPROVED') AS "verified",
             (COUNT(*) FILTER (WHERE c."openToWork"::text = 'ACTIVELY_LOOKING'))::int AS "looking",
             (SELECT COUNT(DISTINCT e."userId")::int FROM "Entitlement" e JOIN "Plan" l ON l."id" = e."planId"
               WHERE e."status" = 'ACTIVE' AND e."validUntil" > ${p.now} AND l."category" = 'CANDIDATE_PREMIUM') AS "premium",
             (COUNT(*) FILTER (WHERE c."profileVisibility"::text = 'PRIVATE' OR NOT c."resumeSearchable"))::int AS "hidden",
             AVG(c."profileCompleteness")::float8 AS "complete"
      FROM "CandidateProfile" c`,
  ]);
  return [
    {
      kind: 'tiles',
      key: 'people',
      title: 'Candidates',
      wide: true,
      link: { label: 'All candidates', href: '/super-admin/users?role=CANDIDATE' },
      tiles: [
        tileOf('joined', 'New candidates', joined.joined, {
          note: `${now.all.toLocaleString('en-IN')} in all`,
        }),
        tileOf('active', 'Here in the period', active.active, {
          help: 'Different candidates who opened a page while signed in, or did something.',
        }),
        tileOf('setUp', 'Finished setting up', joined.setUp),
        {
          key: 'complete',
          label: 'Average profile strength',
          value: now.complete,
          unit: 'percent',
        },
        {
          key: 'resume',
          label: 'With a resume',
          value: percentOf(now.resume, now.profiles),
          unit: 'percent',
          note: `${now.resume} of ${now.profiles} profiles`,
        },
        {
          key: 'looking',
          label: 'Actively looking',
          value: percentOf(now.looking, now.profiles),
          unit: 'percent',
          note: now.hidden ? `${now.hidden} hide from employers’ search` : undefined,
        },
        { key: 'verified', label: 'ID verified', value: now.verified },
        { key: 'premium', label: 'On Candidate Premium', value: now.premium },
      ],
    },
    {
      kind: 'trend',
      key: 'growth',
      title: 'New and active candidates',
      wide: true,
      series: [lineOf('active', 'Here', active.active), lineOf('joined', 'New', joined.joined)],
      empty: { text: 'No candidate signed up or came by in this period.' },
    },
  ];
}

/** Those who signed up in the period: how far each has got by now */
async function journey(_c: StaffContext, p: Period): Promise<Block> {
  const [r] = await prisma.$queryRaw<
    Array<{
      joined: number;
      email: number;
      setUp: number;
      resume: number;
      opened: number;
      applied: number;
    }>
  >`
    WITH n AS (
      SELECT u."id", u."isEmailVerified" AS "email", c."onboardingCompletedAt" IS NOT NULL AS "setUp",
             (c."resume" IS NOT NULL OR c."generatedResumeUrl" IS NOT NULL) AS "resume",
             -- In any visit of theirs: a job read before they signed up in it is theirs too
             EXISTS (SELECT 1 FROM "PageView" m JOIN "PageView" v ON v."sessionId" = m."sessionId"
                     WHERE m."userId" = u."id" AND v."route" IN ('/jobs/[job]', '/candidate/jobs/[id]')) AS "opened",
             (EXISTS (SELECT 1 FROM "JobApplication" a WHERE a."candidateId" = c."id"
                      AND COALESCE(a."source", '') NOT IN ('EMPLOYER_SHORTLISTED', 'EMPLOYER_SELECTED'))
              OR EXISTS (SELECT 1 FROM "ExternalApplyLead" l WHERE l."userId" = u."id")) AS "applied"
      FROM "User" u LEFT JOIN "CandidateProfile" c ON c."userId" = u."id"
      WHERE u."role" = 'CANDIDATE' AND ${within(Prisma.sql`u."createdAt"`, p)}
    )
    SELECT COUNT(*)::int AS "joined", (COUNT(*) FILTER (WHERE "email"))::int AS "email",
           (COUNT(*) FILTER (WHERE "setUp"))::int AS "setUp", (COUNT(*) FILTER (WHERE "resume"))::int AS "resume",
           (COUNT(*) FILTER (WHERE "opened" OR "applied"))::int AS "opened",
           (COUNT(*) FILTER (WHERE "applied"))::int AS "applied"
    FROM n`;
  return {
    kind: 'funnel',
    key: 'journey',
    title: 'From signing up to applying',
    text: 'Candidates who joined in this period. Each step counts everyone who did it, in any order.',
    steps: r.joined
      ? [
          { label: 'Signed up', value: r.joined },
          { label: 'Confirmed the email', value: r.email },
          { label: 'Finished setting up', value: r.setUp },
          { label: 'Added a resume', value: r.resume },
          { label: 'Opened a job', value: r.opened },
          { label: 'Applied', value: r.applied, note: 'Here or on the employer’s site' },
        ]
      : [],
    link: { label: 'Funnels, step by step', href: '/super-admin/conversions?tab=funnels' },
    empty: none,
  };
}

const WEEKS = 4;
const COHORTS = 8;

/** Of those who joined in a week, the share seen again in each of the weeks after */
export async function cameBack(role: 'CANDIDATE' | 'EMPLOYER', p: Period): Promise<Block> {
  const last = groupStart(p.lastDay, 'week');
  const first = addDays(last, -7 * (COHORTS - 1));
  const from = startOfIndiaDay(first);
  const rows = await prisma.$queryRaw<
    Array<{ week: string; joined: number; w1: number; w2: number; w3: number; w4: number }>
  >`
    WITH n AS MATERIALIZED (
      SELECT u."id", date_trunc('week', ${indiaTime(Prisma.sql`u."createdAt"`)})::date AS "week"
      FROM "User" u WHERE u."role"::text = ${role} AND u."createdAt" >= ${from}
    ),
    -- Once each: joined as it stands, every sign of anyone was read again for each new member
    s AS MATERIALIZED (
      SELECT DISTINCT x."id", date_trunc('week', ${indiaTime(Prisma.sql`x."at"`)})::date AS "week"
      FROM (${peopleSeen(from)}) x
    ),
    d AS (
      SELECT n."id", n."week", (s."week" - n."week") / 7 AS "after" FROM n JOIN s ON s."id" = n."id"
    )
    SELECT to_char(n."week", 'YYYY-MM-DD') AS "week", COUNT(DISTINCT n."id")::int AS "joined",
           (COUNT(DISTINCT d."id") FILTER (WHERE d."after" = 1))::int AS "w1",
           (COUNT(DISTINCT d."id") FILTER (WHERE d."after" = 2))::int AS "w2",
           (COUNT(DISTINCT d."id") FILTER (WHERE d."after" = 3))::int AS "w3",
           (COUNT(DISTINCT d."id") FILTER (WHERE d."after" = 4))::int AS "w4"
    FROM n LEFT JOIN d ON d."id" = n."id" GROUP BY 1 ORDER BY 1 DESC`;
  const who = role === 'CANDIDATE' ? 'candidates' : 'employers';
  // A week nobody joined in is a week too: left out, the list looked as if it had holes
  const weeks = Array.from({ length: COHORTS }, (_, i) => addDays(last, -7 * i)).map(
    (week) => rows.find((r) => r.week === week) ?? { week, joined: 0, w1: 0, w2: 0, w3: 0, w4: 0 }
  );
  return {
    kind: 'table',
    key: 'back',
    title: `Do new ${who} come back?`,
    text: `The last ${COHORTS} weeks of sign-ups: how many were here again in the weeks after. The period chosen above only sets the last week.`,
    columns: [
      { key: 'week', label: 'Joined in' },
      { key: 'joined', label: 'New', unit: 'count' },
      ...Array.from({ length: WEEKS }, (_, i) => ({
        key: `w${i + 1}`,
        label: `Week ${i + 1}`,
        unit: 'percent' as const,
      })),
    ],
    rows: (rows.length ? weeks : []).map((r) => ({
      week: groupName(r.week, 'week'),
      joined: r.joined,
      ...Object.fromEntries(
        ([1, 2, 3, 4] as const).map((n) => [
          `w${n}`,
          // A week that hasn't begun yet isn't a nought
          addDays(r.week, 7 * n) > p.lastDay ? null : percentOf(r[`w${n}`], r.joined),
        ])
      ),
    })),
    empty: { text: `No ${who} joined in the last ${COHORTS} weeks.` },
  };
}

const group = (label: Prisma.Sql) => prisma.$queryRaw<Counted[]>`
  SELECT ${label} AS "label", COUNT(*)::int AS "value", NULL::int AS "before"
  FROM "CandidateProfile" c GROUP BY 1 ORDER BY 2 DESC LIMIT 30`;

async function whoTheyAre(_c: StaffContext): Promise<Block[]> {
  const [years, education, notice, strength, tops] = await Promise.all([
    group(Prisma.sql`CASE WHEN COALESCE(c."experienceYears", 0) < 0.5
             THEN (CASE WHEN c."experienceLevel"::text = 'FRESHER' THEN 'Fresher' ELSE 'Not given' END)
      WHEN c."experienceYears" < 2 THEN 'Up to 2 years' WHEN c."experienceYears" < 5 THEN '2 to 5 years'
      WHEN c."experienceYears" < 10 THEN '5 to 10 years' ELSE 'Over 10 years' END`),
    group(Prisma.sql`c."highestEducationLevel"::text`),
    group(Prisma.sql`c."noticePeriod"::text`),
    group(Prisma.sql`CASE WHEN c."profileCompleteness" >= 100 THEN 'Complete'
      WHEN c."profileCompleteness" >= 75 THEN '75 to 99%' WHEN c."profileCompleteness" >= 50 THEN '50 to 74%'
      WHEN c."profileCompleteness" >= 25 THEN '25 to 49%' ELSE 'Under 25%' END`),
    candidatesSkillsAndPlaces(),
  ]);
  const inOrder = (rows: Counted[], order: string[]) =>
    rows.length
      ? order.map((label) => ({ label, value: rows.find((r) => r.label === label)?.value ?? 0 }))
      : [];
  const empty = { text: 'No candidate has a profile yet.' };
  return [
    {
      kind: 'columns',
      key: 'years',
      title: 'Experience',
      text: 'Every candidate with a profile, whatever the period.',
      valueName: 'Candidates',
      rows: inOrder(years, [
        'Not given',
        'Fresher',
        'Up to 2 years',
        '2 to 5 years',
        '5 to 10 years',
        'Over 10 years',
      ]),
      empty,
    },
    {
      kind: 'columns',
      key: 'strength',
      title: 'Profile strength',
      text: 'How complete their profiles are.',
      valueName: 'Candidates',
      rows: inOrder(strength, ['Under 25%', '25 to 49%', '50 to 74%', '75 to 99%', 'Complete']),
      empty,
    },
    {
      kind: 'bars',
      key: 'skills',
      title: 'Skills they have',
      valueName: 'Candidates',
      rows: tops.topSkills.slice(0, 10).map((s) => ({ label: s.skill, value: s.count })),
      empty: { text: 'No candidate has listed a skill yet.' },
    },
    {
      kind: 'bars',
      key: 'places',
      title: 'Where they live',
      valueName: 'Candidates',
      rows: tops.topLocations.slice(0, 10).map((s) => ({ label: s.location, value: s.count })),
      empty: { text: 'No candidate has said where they live yet.' },
    },
    {
      kind: 'bars',
      key: 'education',
      title: 'Highest education',
      valueName: 'Candidates',
      rows: namedRows(education, (x) => EDUCATION[x] ?? plain(x), 8, 'Not given'),
      empty,
    },
    {
      kind: 'bars',
      key: 'notice',
      title: 'Notice period',
      valueName: 'Candidates',
      rows: namedRows(notice, (x) => NOTICE[x] ?? plain(x), 8, 'Not given'),
      empty,
    },
  ];
}

/** What the resume tools did for them */
async function resumes(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const [s, usage, designs] = await Promise.all([
    measure(
      ['read', 'failed', 'made', 'previews'] as const,
      Prisma.sql`
        SELECT CASE WHEN u."status" = 'SUCCEEDED' THEN 'read' ELSE 'failed' END AS "kind", u."createdAt" AS "at", 1 AS "n"
        FROM "ResumeParseUsage" u WHERE u."status" IN ('SUCCEEDED', 'FAILED') AND ${during(Prisma.sql`u."createdAt"`)}
        UNION ALL
        SELECT 'made', r."createdAt", 1 FROM "ResumeBuilderEvent" r
        WHERE r."action" = 'GENERATE' AND r."outcome" = 'SUCCEEDED' AND ${during(Prisma.sql`r."createdAt"`)}
        UNION ALL
        SELECT 'previews', r."createdAt", 1 FROM "ResumeBuilderEvent" r
        WHERE r."action" = 'PREVIEW' AND ${during(Prisma.sql`r."createdAt"`)}`,
      p
    ),
    getResumeParseUsage(p.now),
    prisma.$queryRaw<Counted[]>`
      SELECT r."templateId" AS "label", ${nowAndBefore(Prisma.sql`r."createdAt"`, p)}
      FROM "ResumeBuilderEvent" r WHERE r."action" = 'GENERATE' AND r."outcome" = 'SUCCEEDED' AND ${during(Prisma.sql`r."createdAt"`)}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
  ]);
  const atLimit = usage.atLimit.free + usage.atLimit.premium;
  return [
    {
      kind: 'tiles',
      key: 'resumes',
      title: 'Resume tools',
      wide: true,
      link: { label: 'Resume insights', href: '/super-admin/resume-insights' },
      tiles: [
        tileOf('read', 'Resumes read by AI', s.read, {
          note: s.failed.now ? `${s.failed.now} couldn’t be read` : undefined,
        }),
        {
          key: 'limit',
          label: 'Used up this month’s AI readings',
          value: atLimit,
          note: `of ${many(usage.candidates, 'candidate')} who used one this month`,
        },
        tileOf('made', 'Resume PDFs made', s.made),
        tileOf('previews', 'Design previews', s.previews),
      ],
    },
    {
      kind: 'bars',
      key: 'designs',
      title: 'Resume designs chosen',
      valueName: 'PDFs',
      rows: namedRows(designs, (x) => plain(x.toUpperCase().replace(/[^A-Z0-9]+/g, '_'))),
      empty: { text: 'No resume was made in this period.' },
    },
  ];
}

const METHODS: Record<string, string> = {
  email: 'Email and password',
  google: 'Google',
  linkedin: 'LinkedIn',
  team_invite: 'Invited to a team',
};

/** How accounts of a role were made, and where the visit that made them came from */
export async function signUpWays(role: 'CANDIDATE' | 'EMPLOYER', p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<Counted[]>`
    SELECT CASE WHEN u."googleId" IS NOT NULL AND u."password" IS NULL THEN 'google'
                WHEN u."linkedinId" IS NOT NULL AND u."password" IS NULL THEN 'linkedin' ELSE 'email' END AS "label",
           ${nowAndBefore(Prisma.sql`u."createdAt"`, p)}
    FROM "User" u WHERE u."role"::text = ${role} AND ${inEither(Prisma.sql`u."createdAt"`, p)}
    GROUP BY 1 ORDER BY 2 DESC`;
  return {
    kind: 'bars',
    key: 'ways',
    title: 'How they signed up',
    valueName: 'Accounts',
    rows: namedRows(rows, (x) => METHODS[x] ?? plain(x)),
    empty: { text: 'Nobody signed up in this period.' },
  };
}

export const CANDIDATES: Array<Part<StaffContext>> = [
  { key: 'people', title: 'Candidates', can, keep: KEEP.events, load: people },
  { key: 'journey', title: 'From signing up to applying', can, keep: KEEP.events, load: journey },
  {
    key: 'back',
    title: 'Do new candidates come back?',
    can,
    keep: KEEP.heavy,
    load: (_c, p) => cameBack('CANDIDATE', p),
  },
  {
    key: 'ways',
    title: 'How they signed up',
    can,
    keep: KEEP.events,
    load: (_c, p) => signUpWays('CANDIDATE', p),
  },
  {
    key: 'resumes',
    title: 'Resume tools',
    can: (c) => c.can('resume_insights.view'),
    keep: KEEP.events,
    load: resumes,
  },
  { key: 'who', title: 'Who they are', can, keep: KEEP.heavy, load: whoTheyAre },
];
