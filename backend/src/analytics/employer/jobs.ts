/** Employer analytics, Jobs: each job against the others, and where its visitors come from. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { yearlyPay, payMidpoint, type JobPayFields } from '../../services/job-pay';
import { sourceSql } from '../../tracking/click-ids';
import { many, percentOf, plain, type Block } from '../blocks';
import { inEither, indiaTime, within } from '../measure';
import { addedUp, DEVICES, placeOf, shortPay, sourceName } from '../names';
import type { Period } from '../period';
import { onRecord } from '../records';
import { MADE_BY_CANDIDATE, stageRank } from '../pipeline';
import type { Part } from '../run';
import { jobViewsCte } from '../visits';
import { ofCompany, type EmployerReportContext } from './context';

type C = EmployerReportContext;

const STATUS: Record<string, { label: string; tone: string }> = {
  OPEN: { label: 'Open', tone: 'good' },
  PAUSED: { label: 'Paused', tone: 'warning' },
  PENDING_REVIEW: { label: 'Being checked', tone: 'warning' },
  CLOSED: { label: 'Closed', tone: 'neutral' },
  EXPIRED: { label: 'Ended', tone: 'neutral' },
  DRAFT: { label: 'Draft', tone: 'neutral' },
};

interface JobRow extends JobPayFields {
  id: string;
  title: string;
  status: string;
  liveDays: number | null;
  visits: number;
  applications: number;
  went: number;
  saves: number;
  shares: number;
  unseen: number;
  shortlisted: number;
  hired: number;
}

async function table(c: C, p: Period): Promise<Block> {
  const rows = await prisma.$queryRaw<JobRow[]>`
    WITH ${jobViewsCte(c.companyId, c.ownPeople, { ...p, before: null })},
    visited AS (SELECT v."jobId", COUNT(DISTINCT v."sessionId")::int AS "n" FROM jv v GROUP BY 1),
    applied AS (
      SELECT a."jobId", COUNT(*)::int AS "n",
             (COUNT(*) FILTER (WHERE a."status" = 'APPLIED'))::int AS "unseen"
      FROM "JobApplication" a JOIN "JobPost" j ON j."id" = a."jobId"
      WHERE ${ofCompany(c)} AND ${MADE_BY_CANDIDATE} AND ${within(Prisma.sql`a."appliedAt"`, p)}
      GROUP BY 1
    ),
    moved AS (
      SELECT a."jobId", (COUNT(DISTINCT a."id") FILTER (WHERE ${stageRank(Prisma.sql`s."status"`)} >= 2))::int AS "shortlisted",
             (COUNT(DISTINCT a."id") FILTER (WHERE s."status" = 'HIRED'))::int AS "hired"
      FROM "ApplicationStage" s JOIN "JobApplication" a ON a."id" = s."applicationId"
      JOIN "JobPost" j ON j."id" = a."jobId"
      WHERE ${ofCompany(c)} AND ${within(Prisma.sql`s."at"`, p)}
      GROUP BY 1
    )
    SELECT j."id", j."title", j."status"::text AS "status",
           (EXTRACT(EPOCH FROM LEAST(COALESCE(j."closedAt", ${p.now}::timestamp), ${p.now}::timestamp) - j."publishedAt") / 86400)::float8 AS "liveDays",
           COALESCE(visited."n", 0) AS "visits", COALESCE(applied."n", 0) AS "applications",
           COALESCE(applied."unseen", 0) AS "unseen",
           COALESCE(moved."shortlisted", 0) AS "shortlisted", COALESCE(moved."hired", 0) AS "hired",
           (SELECT COUNT(*)::int FROM "ExternalApplyLead" l WHERE l."jobPostId" = j."id" AND ${within(Prisma.sql`l."firstAt"`, p)}) AS "went",
           (SELECT COUNT(*)::int FROM "SavedJob" b WHERE b."jobId" = j."id" AND ${within(Prisma.sql`b."createdAt"`, p)}) AS "saves",
           (SELECT COUNT(*)::int FROM "JobShare" h WHERE h."jobId" = j."id" AND h."status" = 'SHARED' AND ${within(Prisma.sql`h."createdAt"`, p)}) AS "shares",
           j."salaryMin"::float8 AS "salaryMin", j."salaryMax"::float8 AS "salaryMax", j."salaryType"::text AS "salaryType",
           j."currency", j."salaryDisclosed", j."descriptionPayMin", j."descriptionPayMax"
    FROM "JobPost" j
    LEFT JOIN visited ON visited."jobId" = j."id" LEFT JOIN applied ON applied."jobId" = j."id"
    LEFT JOIN moved ON moved."jobId" = j."id"
    WHERE ${ofCompany(c)} AND j."publishedAt" IS NOT NULL
      AND (j."status" = 'OPEN' OR visited."n" > 0 OR applied."n" > 0 OR moved."shortlisted" > 0)
    ORDER BY (j."status" = 'OPEN') DESC, COALESCE(applied."n", 0) DESC, COALESCE(visited."n", 0) DESC, j."publishedAt" DESC
    LIMIT 100`;
  const outside = rows.some((r) => r.went > 0);
  return {
    kind: 'table',
    key: 'jobs',
    title: 'Your jobs side by side',
    text: 'Open jobs, and others that were visited or applied to in this period.',
    wide: true,
    link: { label: 'My Jobs', href: '/employer/jobs' },
    columns: [
      { key: 'job', label: 'Job' },
      { key: 'status', label: 'Status', pill: true },
      { key: 'liveDays', label: 'Live', unit: 'days' },
      { key: 'visits', label: 'Visits', unit: 'count' },
      { key: 'applications', label: 'Applications', unit: 'count' },
      { key: 'rate', label: 'Visits that applied', unit: 'percent' },
      ...(outside ? [{ key: 'went', label: 'Went to your site', unit: 'count' as const }] : []),
      { key: 'unseen', label: 'Not looked at', unit: 'count' },
      { key: 'shortlisted', label: 'Shortlisted', unit: 'count' },
      { key: 'hired', label: 'Hired', unit: 'count' },
      { key: 'saves', label: 'Saved', unit: 'count' },
      { key: 'shares', label: 'Shared', unit: 'count' },
      { key: 'pay', label: 'Pay a year' },
    ],
    rows: rows.map((r) => {
      const yearly = yearlyPay(r);
      const middle = yearly && payMidpoint(yearly);
      return {
        job: r.title,
        href: `/employer/jobs/${r.id}`,
        status: STATUS[r.status]?.label ?? plain(r.status),
        statusTone: STATUS[r.status]?.tone ?? 'neutral',
        liveDays: r.liveDays === null ? null : Math.max(0, Math.floor(r.liveDays)),
        visits: r.visits,
        applications: r.applications,
        // More can apply than visit: from an alert, or without cookies
        rate: r.visits > 0 ? Math.min(100, percentOf(r.applications, r.visits) ?? 0) : null,
        went: r.went,
        unseen: r.unseen,
        shortlisted: r.shortlisted,
        hired: r.hired,
        saves: r.saves,
        shares: r.shares,
        pay: middle ? shortPay(middle) : 'Not shown',
      };
    }),
    empty: {
      text: 'No job of yours is open, and none was visited in this period.',
      action: { label: 'Post a job', href: '/employer/jobs/new' },
    },
  };
}

interface Visit {
  sessionId: string;
  before: boolean;
  source: string;
  device: string | null;
  city: string | null;
  region: string | null;
}

async function visitors(c: C, asked: Period): Promise<Block[]> {
  const p = await onRecord(asked, 'visits');
  const rows = await prisma.$queryRaw<Visit[]>`
    WITH ${jobViewsCte(c.companyId, c.ownPeople, p)}
    SELECT DISTINCT ON (v."sessionId") v."sessionId", v."at" < ${p.from} AS "before",
           ${sourceSql('v')} AS "source", v."device",
           CASE WHEN v."country" = 'IN' OR v."country" IS NULL THEN v."city" END AS "city", v."region"
    FROM jv v WHERE ${inEither(Prisma.sql`v."at"`, p)}
    ORDER BY v."sessionId", v."at"`;
  const compared = p.before !== null;
  const tally = (of: (v: Visit) => string | null) => {
    const by = new Map<string, { label: string; value: number; before: number | null }>();
    for (const v of rows) {
      const label = of(v);
      if (!label) continue;
      const row = by.get(label) ?? { label, value: 0, before: compared ? 0 : null };
      if (v.before) row.before = (row.before ?? 0) + 1;
      else row.value += 1;
      by.set(label, row);
    }
    return addedUp([...by.values()]).filter((r) => r.value > 0);
  };
  const total = rows.filter((v) => !v.before).length;
  const empty = { text: 'Nobody opened your job pages in this period.' };
  return [
    {
      kind: 'bars',
      key: 'sources',
      title: 'Where visitors come from',
      text: 'The site or app each visit to your jobs came from.',
      valueName: 'Visits',
      rows: tally((v) => sourceName(v.source)).slice(0, 10),
      total,
      empty,
    },
    {
      kind: 'bars',
      key: 'places',
      title: 'Where they are',
      text: 'Cities in India, as far as the connection tells.',
      valueName: 'Visits',
      rows: tally((v) => v.city && placeOf(v.city)).slice(0, 10),
      total,
      empty,
    },
    {
      kind: 'split',
      key: 'devices',
      title: 'On what they read',
      valueName: 'Visits',
      parts: tally((v) => (v.device ? (DEVICES[v.device] ?? plain(v.device)) : null)).map((r) => ({
        key: r.label,
        label: r.label,
        value: r.value,
      })),
      empty,
    },
  ];
}

async function hours(c: C, p: Period): Promise<Block> {
  const cells = await prisma.$queryRaw<Array<{ dow: number; hour: number; value: number }>>`
    WITH ${jobViewsCte(c.companyId, c.ownPeople, { ...p, before: null })}
    SELECT EXTRACT(ISODOW FROM ${indiaTime(Prisma.sql`v."at"`)})::int AS "dow",
           EXTRACT(HOUR FROM ${indiaTime(Prisma.sql`v."at"`)})::int AS "hour",
           COUNT(DISTINCT v."sessionId")::int AS "value"
    FROM jv v GROUP BY 1, 2`;
  return {
    kind: 'hours',
    key: 'hours',
    title: 'When people read your jobs',
    text: 'Visits by day and hour, India time.',
    valueName: 'Visits',
    wide: true,
    cells,
    empty: { text: 'Shows once your jobs have been visited in this period.' },
  };
}

async function mix(c: C): Promise<Block> {
  const rows = await prisma.$queryRaw<Array<{ status: string; n: number }>>`
    SELECT j."status"::text AS "status", COUNT(*)::int AS "n"
    FROM "JobPost" j WHERE ${ofCompany(c)} GROUP BY 1 ORDER BY 2 DESC`;
  return {
    kind: 'split',
    key: 'mix',
    title: 'All your jobs by status',
    text: `${many(
      rows.reduce((s, r) => s + r.n, 0),
      'job'
    )} so far, drafts included.`,
    valueName: 'Jobs',
    parts: rows.map((r) => ({
      key: r.status,
      label: STATUS[r.status]?.label ?? plain(r.status),
      value: r.n,
    })),
    empty: {
      text: 'You haven’t made a job yet.',
      action: { label: 'Post a job', href: '/employer/jobs/new' },
    },
  };
}

export const JOBS: Array<Part<C>> = [
  { key: 'jobs', title: 'Your jobs side by side', load: table },
  { key: 'visitors', title: 'Where visitors come from', load: visitors },
  { key: 'mix', title: 'All your jobs by status', load: mix },
  { key: 'hours', title: 'When people read your jobs', load: hours },
];
