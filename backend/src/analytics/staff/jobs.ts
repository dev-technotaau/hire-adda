/** Staff analytics, Jobs: what is open, what arrives and closes, what it pays, and what people open. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { isAmbiguousSkill } from '../../services/stage-job-filters';
import { lineOf, many, percentOf, plain, tileOf, type Block, type PayRow } from '../blocks';
import { inEither, measure, nowAndBefore, type Counted } from '../measure';
import { areaName, placeOf } from '../names';
import type { Period } from '../period';
import { onRecord } from '../records';
import type { Part } from '../run';
import { realViews } from '../visits';
import { KEEP, namedRows, type StaffContext } from './context';

const can = (c: StaffContext) => c.can('analytics.jobs');
const OPEN = Prisma.sql`j."status" = 'OPEN'`;

/** Rupees a year, the middle of what the job states (services/job-pay.ts, in SQL) */
const YEARLY = Prisma.sql`(CASE
  WHEN j."salaryDisclosed" IS NOT FALSE AND UPPER(COALESCE(j."currency", 'INR')) = 'INR'
       AND COALESCE(j."salaryType"::text, 'ANNUAL') <> 'HOURLY' AND GREATEST(j."salaryMin", j."salaryMax") > 0
  THEN (COALESCE(NULLIF(j."salaryMin", 0), j."salaryMax") + COALESCE(NULLIF(j."salaryMax", 0), j."salaryMin")) / 2
       * (CASE WHEN j."salaryType"::text = 'MONTHLY' THEN 12 ELSE 1 END)
  WHEN GREATEST(j."descriptionPayMin", j."descriptionPayMax") > 0
  THEN (COALESCE(NULLIF(j."descriptionPayMin", 0), j."descriptionPayMax")
        + COALESCE(NULLIF(j."descriptionPayMax", 0), j."descriptionPayMin")) / 2.0
  END)::float8`;

async function supply(_c: StaffContext, p: Period): Promise<Block[]> {
  const during = (at: Prisma.Sql) => inEither(at, p);
  const [s, [now]] = await Promise.all([
    measure(
      ['employers', 'collected', 'closed'] as const,
      Prisma.sql`
        SELECT 'employers'::text AS "kind", j."publishedAt" AS "at", 1 AS "n" FROM "JobPost" j
        WHERE j."origin" = 'NATIVE' AND ${during(Prisma.sql`j."publishedAt"`)}
        UNION ALL
        SELECT 'collected', l."publishedAt", 1 FROM "ExternalJobLink" l WHERE ${during(Prisma.sql`l."publishedAt"`)}
        UNION ALL
        SELECT 'closed', j."closedAt", 1 FROM "JobPost" j
        WHERE j."origin" = 'NATIVE' AND ${during(Prisma.sql`j."closedAt"`)}
        UNION ALL
        -- As the Collected jobs tab counts them: one opened again has no closing left on the job itself
        SELECT 'closed', l."closedAt", 1 FROM "ExternalJobLink" l WHERE ${during(Prisma.sql`l."closedAt"`)}`,
      p
    ),
    prisma.$queryRaw<
      Array<{
        employers: number;
        collected: number;
        paid: number;
        remote: number;
        companies: number;
        fresher: number;
        confidential: number;
      }>
    >`
      SELECT (COUNT(*) FILTER (WHERE j."origin" = 'NATIVE'))::int AS "employers",
             (COUNT(*) FILTER (WHERE j."origin" = 'EXTERNAL'))::int AS "collected",
             (COUNT(*) FILTER (WHERE ${YEARLY} IS NOT NULL))::int AS "paid",
             (COUNT(*) FILTER (WHERE j."isRemote" OR j."workMode" = 'REMOTE'))::int AS "remote",
             COUNT(DISTINCT j."companyId")::int AS "companies",
             (COUNT(*) FILTER (WHERE j."experienceKnown" AND j."experienceMin" = 0))::int AS "fresher",
             (COUNT(*) FILTER (WHERE j."isConfidential"))::int AS "confidential"
      FROM "JobPost" j WHERE ${OPEN}`,
  ]);
  const open = now.employers + now.collected;
  return [
    {
      kind: 'tiles',
      key: 'supply',
      title: 'Jobs',
      wide: true,
      link: { label: 'All jobs', href: '/super-admin/jobs' },
      tiles: [
        {
          key: 'open',
          label: 'Open now',
          value: open,
          note: `${now.employers.toLocaleString('en-IN')} by employers here, ${now.collected.toLocaleString('en-IN')} collected`,
        },
        tileOf('employers', 'New from employers here', s.employers),
        tileOf('collected', 'New collected jobs', s.collected),
        tileOf('closed', 'Closed', s.closed, { good: undefined }),
        { key: 'companies', label: 'Companies with an open job', value: now.companies },
        {
          key: 'paid',
          label: 'Open jobs that state pay',
          value: percentOf(now.paid, open),
          unit: 'percent',
          note: many(now.paid, 'job'),
        },
        {
          key: 'fresher',
          label: 'Open to freshers',
          value: percentOf(now.fresher, open),
          unit: 'percent',
          note: many(now.fresher, 'job'),
        },
        {
          key: 'remote',
          label: 'Remote',
          value: percentOf(now.remote, open),
          unit: 'percent',
          note: many(now.remote, 'job'),
        },
      ],
    },
    {
      kind: 'trend',
      key: 'flow',
      title: 'Jobs arriving and closing',
      wide: true,
      series: [
        lineOf('collected', 'New, collected', s.collected),
        lineOf('employers', 'New, from employers', s.employers),
        lineOf('closed', 'Closed', s.closed),
      ],
      empty: { text: 'No job arrived or closed in this period.' },
    },
  ];
}

async function mix(_c: StaffContext): Promise<Block[]> {
  const group = (label: Prisma.Sql, top = 30) => prisma.$queryRaw<Counted[]>`
    SELECT ${label} AS "label", COUNT(*)::int AS "value", NULL::int AS "before"
    FROM "JobPost" j WHERE ${OPEN} GROUP BY 1 ORDER BY 2 DESC LIMIT ${top}::int`;
  const [areas, places, modes, types, levels, skills] = await Promise.all([
    group(Prisma.sql`j."functionalArea"::text`),
    group(Prisma.sql`NULLIF(TRIM(split_part(j."location", ',', 1)), '')`, 80),
    group(Prisma.sql`j."workMode"::text`),
    group(Prisma.sql`CASE WHEN j."jobTypeKnown" THEN j."type"::text END`),
    group(Prisma.sql`CASE WHEN NOT j."experienceKnown" THEN NULL WHEN j."experienceMin" = 0 THEN 'Freshers'
      WHEN j."experienceMin" < 3 THEN '1 to 2 years' WHEN j."experienceMin" < 6 THEN '3 to 5 years'
      WHEN j."experienceMin" < 10 THEN '6 to 9 years' ELSE '10 years and over' END`),
    prisma.$queryRaw<Array<{ skill: string; n: number }>>`
      SELECT LOWER(TRIM(k."skill")) AS "skill", COUNT(*)::int AS "n"
      FROM "JobPost" j CROSS JOIN LATERAL unnest(j."skillsRequired") AS k("skill")
      WHERE ${OPEN} AND LENGTH(TRIM(k."skill")) > 1 GROUP BY 1 ORDER BY 2 DESC LIMIT 40`,
  ]);
  const empty = { text: 'No job is open.' };
  const asBars = (
    key: string,
    title: string,
    rows: Counted[],
    name?: (x: string) => string
  ): Block => ({
    kind: 'bars',
    key,
    title,
    valueName: 'Open jobs',
    rows: namedRows(rows, name ?? plain, 10, 'Not stated'),
    empty,
  });
  return [
    {
      ...asBars('areas', 'Kind of work', areas, areaName),
      text: 'Every open job, whatever the period.',
    },
    asBars('places', 'Where', places, (x) => (x === 'India' ? 'Anywhere in India' : placeOf(x))),
    asBars('levels', 'Experience asked for', levels, (x) => x),
    {
      kind: 'bars',
      key: 'skills',
      title: 'Skills most asked for',
      valueName: 'Open jobs',
      // Without names that are ordinary words too ("Move", "Branch")
      rows: skills
        .filter((s) => !isAmbiguousSkill(s.skill))
        .slice(0, 10)
        .map((s) => ({ label: capital(s.skill), value: s.n })),
      empty,
    },
    {
      kind: 'split',
      key: 'modes',
      title: 'Work mode',
      valueName: 'Open jobs',
      parts: namedRows(modes, plain, 5, 'Not stated').map(asPart),
      empty,
    },
    {
      kind: 'split',
      key: 'types',
      title: 'Job type',
      valueName: 'Open jobs',
      parts: namedRows(types, plain, 6, 'Not stated').map(asPart),
      empty,
    },
  ];
}
const asPart = (r: { label: string; value: number }) => ({
  key: r.label,
  label: r.label,
  value: r.value,
});
const capital = (s: string) =>
  s.length <= 3 ? s.toUpperCase() : s.charAt(0).toUpperCase() + s.slice(1);

async function pay(_c: StaffContext): Promise<Block> {
  const rows = await prisma.$queryRaw<
    Array<{ area: string; jobs: number; low: number; median: number; high: number }>
  >`
    SELECT x."area", COUNT(*)::int AS "jobs",
           (PERCENTILE_CONT(0.25) WITHIN GROUP (ORDER BY x."pay"))::float8 AS "low",
           (PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY x."pay"))::float8 AS "median",
           (PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY x."pay"))::float8 AS "high"
    FROM (
      SELECT j."functionalArea"::text AS "area", ${YEARLY} AS "pay" FROM "JobPost" j
      WHERE ${OPEN} AND j."functionalArea" IS NOT NULL AND j."type"::text <> 'INTERNSHIP'
    ) x WHERE x."pay" BETWEEN 30000 AND 100000000
    GROUP BY 1 HAVING COUNT(*) >= 20 ORDER BY 4 DESC LIMIT 12`;
  return {
    kind: 'pay',
    key: 'pay',
    title: 'What open jobs pay',
    text: 'Rupees a year, by kind of work: the middle half of the jobs that state it (20 or more).',
    wide: true,
    rows: rows.map(
      (r): PayRow => ({
        key: r.area,
        label: areaName(r.area),
        low: r.low,
        median: r.median,
        high: r.high,
        note: many(r.jobs, 'job'),
      })
    ),
    empty: { text: 'Too few open jobs state their pay.' },
  };
}

async function opened(_c: StaffContext, asked: Period): Promise<Block> {
  const p = await onRecord(asked, 'visits');
  const views = Prisma.sql`${realViews(p.before?.from ?? p.from, p.to)} AND ${inEither(Prisma.sql`v."createdAt"`, p)}`;
  const rows = await prisma.$queryRaw<
    Array<{
      path: string;
      title: string | null;
      company: string | null;
      status: string | null;
      value: number;
      before: number | null;
    }>
  >`
    WITH v AS (
      SELECT v."path", ${nowAndBefore(Prisma.sql`v."createdAt"`, p, Prisma.sql`DISTINCT v."sessionId"`)}
      FROM "PageView" v WHERE ${views} AND v."pageType" = 'job' AND v."status" = 200
      GROUP BY 1 ORDER BY 2 DESC LIMIT 15
    )
    SELECT v.*, j."title", k."companyName" AS "company", j."status"::text AS "status"
    FROM v LEFT JOIN "JobPost" j ON j."slug" = substr(v."path", 7)
    LEFT JOIN "CompanyProfile" k ON k."id" = j."companyId"
    ORDER BY v."value" DESC, v."path"`;
  return {
    kind: 'table',
    key: 'opened',
    title: 'Jobs opened most',
    text: 'Visits someone made to a job’s public page.',
    wide: true,
    columns: [
      { key: 'job', label: 'Job' },
      { key: 'company', label: 'Company' },
      { key: 'state', label: 'Now', pill: true },
      { key: 'value', label: 'Visits', unit: 'count' },
      ...(p.before ? [{ key: 'before', label: 'Before', unit: 'count' as const }] : []),
    ],
    rows: rows
      .filter((r) => r.value > 0)
      .map((r) => ({
        job: r.title ?? r.path.replace('/jobs/', ''),
        href: r.path,
        company: r.company,
        state: r.status === 'OPEN' ? 'Open' : r.status ? 'Closed' : 'Gone',
        stateTone: r.status === 'OPEN' ? 'good' : 'neutral',
        value: r.value,
        before: r.before,
      })),
    empty: { text: 'Nobody opened a job page in this period.' },
  };
}

export const JOBS: Array<Part<StaffContext>> = [
  { key: 'supply', title: 'Jobs', can, keep: KEEP.heavy, load: supply },
  // Which jobs people open is the visitor records' to tell
  {
    key: 'opened',
    title: 'Jobs opened most',
    can: (c) => c.can('analytics.conversions'),
    keep: KEEP.heavy,
    load: opened,
  },
  { key: 'mix', title: 'What is open', can, keep: KEEP.heavy, load: mix },
  { key: 'pay', title: 'What open jobs pay', can, keep: KEEP.heavy, load: pay },
];
