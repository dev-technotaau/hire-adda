/**
 * The employer dashboard's charts (GET /employers/analytics/dashboard) and its
 * hiring metrics: the last 12 weeks, from the same counts as the Analytics
 * page. Company page views used to be 0 for everyone, drafts counted as posted
 * jobs, and pay by the month was averaged with pay by the year.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { JobPayFields } from '../../services/job-pay';
import { inEither, lastWeekOf, measure, type LastWeek } from '../measure';
import { rangeOfPay } from '../pay';
import { periodOf, type Period } from '../period';
import { recordsBegan } from '../records';
import { MADE_BY_CANDIDATE, reachedOf, timesOf } from '../pipeline';
import { companyViewsCte } from '../visits';
import { dashboardPeriod } from '../candidate/dashboard';
import { COMPANYS, ofCompany, type EmployerReportContext } from './context';

type C = EmployerReportContext;

export interface EmployerDashboardFigures {
  summary: { totalJobsPosted: number };
  trends: Array<{ period: string; applications: number; profileViews: number }>;
  /** Whole days: this week so far beside a whole week before always looked like a fall */
  lastWeek: { applications: LastWeek; profileViews: LastWeek };
  statusDistribution: Array<{ status: string; count: number }>;
  sourceDistribution: Array<{ source: string; count: number }>;
  topSkillsInDemand: Array<{ skill: string; count: number }>;
  salaryCompetitiveness: {
    yourAvg: { min: number; max: number };
    platformAvg: { min: number; max: number };
  } | null;
  jobPerformance: Array<{
    jobId: string;
    title: string;
    /** Visits to its page over its whole life, as the shares and applications are */
    views: number;
    shares: number;
    applications: number;
    hiredCount: number;
    conversionRate: number;
  }>;
  recentActivity: Array<{ candidateName: string; jobTitle: string; status: string; date: string }>;
}

/** Visits to the company page, by people outside the company */
export async function companyPageVisits(c: C, p: Period) {
  if (!c.slug) return null;
  const s = await measure(
    ['page'] as const,
    Prisma.sql`WITH ${companyViewsCte(c.slug, c.ownPeople, p)}
      SELECT 'page'::text AS "kind", v."at", v."sessionId" AS "id" FROM cv v`,
    p,
    { distinct: true, recordsSince: await recordsBegan('visits') }
  );
  return s.page;
}

const PAY = Prisma.sql`j."salaryMin"::float8 AS "salaryMin", j."salaryMax"::float8 AS "salaryMax",
  j."salaryType"::text AS "salaryType", j."currency", j."salaryDisclosed", j."descriptionPayMin", j."descriptionPayMax"`;

async function payAgainstOthers(c: C): Promise<EmployerDashboardFigures['salaryCompetitiveness']> {
  const [own, others] = await Promise.all([
    prisma.$queryRaw<JobPayFields[]>`
      SELECT ${PAY} FROM "JobPost" j WHERE ${ofCompany(c)} AND j."publishedAt" IS NOT NULL
      ORDER BY j."publishedAt" DESC LIMIT 200`,
    // Open jobs in the same kind of work: against every job, a warehouse looks badly paid beside software
    prisma.$queryRaw<JobPayFields[]>`
      SELECT ${PAY} FROM "JobPost" j
      WHERE j."status" = 'OPEN' AND NOT ${ofCompany(c)} AND j."type"::text <> 'INTERNSHIP'
        AND (GREATEST(j."salaryMin", j."salaryMax") > 0 OR GREATEST(j."descriptionPayMin", j."descriptionPayMax") > 0)
        AND j."functionalArea" IN (SELECT DISTINCT o."functionalArea" FROM "JobPost" o
                                   WHERE o."companyId" = ${c.companyId} AND o."functionalArea" IS NOT NULL)
      ORDER BY j."publishedAt" DESC NULLS LAST LIMIT 2000`,
  ]);
  const mine = rangeOfPay(own);
  const theirs = rangeOfPay(others, 20);
  if (!mine || !theirs) return null;
  return {
    yourAvg: { min: mine.low, max: mine.high },
    platformAvg: { min: theirs.low, max: theirs.high },
  };
}

export async function employerDashboardFigures(
  c: C,
  now = new Date()
): Promise<EmployerDashboardFigures> {
  const p = dashboardPeriod(now);
  const week = periodOf({ range: '7d' }, now);
  const applied = (span: Period) =>
    measure(
      ['applications'] as const,
      Prisma.sql`SELECT 'applications'::text AS "kind", a."appliedAt" AS "at", 1 AS "n" FROM ${COMPANYS}
        WHERE ${ofCompany(c)} AND ${MADE_BY_CANDIDATE} AND ${inEither(Prisma.sql`a."appliedAt"`, span)}`,
      span
    );
  const [
    s,
    appliedLately,
    page,
    pageLately,
    [jobs],
    statuses,
    [sources],
    skills,
    pay,
    performance,
    recent,
  ] = await Promise.all([
    applied(p),
    applied(week),
    companyPageVisits(c, p),
    companyPageVisits(c, week),
    prisma.$queryRaw<Array<{ posted: number }>>`
      SELECT COUNT(*)::int AS "posted" FROM "JobPost" j WHERE ${ofCompany(c)} AND j."publishedAt" IS NOT NULL`,
    prisma.$queryRaw<Array<{ status: string; count: number }>>`
      SELECT a."status"::text AS "status", COUNT(*)::int AS "count" FROM ${COMPANYS} WHERE ${ofCompany(c)}
      GROUP BY 1 ORDER BY 2 DESC`,
    prisma.$queryRaw<Array<{ applied: number; added: number }>>`
      SELECT (COUNT(*) FILTER (WHERE ${MADE_BY_CANDIDATE}))::int AS "applied",
             (COUNT(*) FILTER (WHERE NOT ${MADE_BY_CANDIDATE}))::int AS "added"
      FROM ${COMPANYS} WHERE ${ofCompany(c)}`,
    prisma.$queryRaw<Array<{ skill: string; count: number }>>`
      SELECT (ARRAY_AGG(TRIM(k."skill")))[1] AS "skill", COUNT(*)::int AS "count"
      FROM "JobPost" j CROSS JOIN LATERAL unnest(j."skillsRequired") AS k("skill")
      WHERE ${ofCompany(c)} AND j."publishedAt" IS NOT NULL AND TRIM(k."skill") <> ''
      GROUP BY LOWER(TRIM(k."skill")) ORDER BY 2 DESC, 1 LIMIT 15`,
    payAgainstOthers(c),
    prisma.$queryRaw<
      Array<{
        id: string;
        title: string;
        views: number;
        shares: number;
        applications: number;
        hired: number;
      }>
    >`
      SELECT j."id", j."title", j."views",
             (SELECT COUNT(*)::int FROM "JobShare" h WHERE h."jobId" = j."id" AND h."status" = 'SHARED') AS "shares",
             (SELECT COUNT(*)::int FROM "JobApplication" a WHERE a."jobId" = j."id" AND ${MADE_BY_CANDIDATE}) AS "applications",
             (SELECT COUNT(DISTINCT a."id")::int FROM "JobApplication" a JOIN "ApplicationStage" s ON s."applicationId" = a."id"
               WHERE a."jobId" = j."id" AND s."status" = 'HIRED') AS "hired"
      FROM "JobPost" j
      WHERE ${ofCompany(c)} AND j."publishedAt" IS NOT NULL
      ORDER BY (j."status" = 'OPEN') DESC, 5 DESC, 3 DESC, j."publishedAt" DESC LIMIT 10`,
    prisma.$queryRaw<Array<{ name: string | null; title: string; status: string; at: Date }>>`
      SELECT NULLIF(CONCAT_WS(' ', NULLIF(TRIM(u."firstName"), ''), NULLIF(TRIM(u."lastName"), '')), '') AS "name", j."title",
             a."status"::text AS "status", a."updatedAt" AS "at"
      FROM ${COMPANYS} JOIN "CandidateProfile" q ON q."id" = a."candidateId" JOIN "User" u ON u."id" = q."userId"
      WHERE ${ofCompany(c)} ORDER BY a."updatedAt" DESC LIMIT 10`,
  ]);
  return {
    summary: { totalJobsPosted: jobs?.posted ?? 0 },
    trends:
      s.applications.now + (page?.now ?? 0) > 0
        ? p.buckets.map((b, i) => ({
            period: b.label,
            applications: s.applications.points[i],
            profileViews: page?.points[i] ?? 0,
          }))
        : [],
    lastWeek: {
      applications: lastWeekOf(appliedLately.applications),
      profileViews: pageLately ? lastWeekOf(pageLately) : { now: 0, before: null },
    },
    statusDistribution: statuses,
    sourceDistribution: [
      { source: 'They applied', count: sources?.applied ?? 0 },
      { source: 'Added by you', count: sources?.added ?? 0 },
    ].filter((r) => r.count > 0),
    topSkillsInDemand: skills,
    salaryCompetitiveness: pay,
    jobPerformance: performance.map((r) => ({
      jobId: r.id,
      title: r.title,
      views: r.views,
      shares: r.shares,
      applications: r.applications,
      hiredCount: r.hired,
      conversionRate: r.views
        ? Math.min(100, Math.round((r.applications / r.views) * 1000) / 10)
        : 0,
    })),
    recentActivity: recent.map((r) => ({
      candidateName: r.name ?? 'A candidate',
      jobTitle: r.title,
      status: r.status,
      date: r.at.toISOString(),
    })),
  };
}

/**
 * The dashboard's Hiring Metrics (GET /employers/engagement-metrics), over all
 * applications: how far each got, not only where it stands today.
 */
export async function hiringMetrics(c: C, now = new Date()) {
  const [r, t, [hires]] = await Promise.all([
    reachedOf(COMPANYS, ofCompany(c)),
    timesOf(COMPANYS, ofCompany(c), new Date(0), now),
    prisma.$queryRaw<Array<{ recent: number }>>`
      SELECT COUNT(*)::int AS "recent" FROM ${COMPANYS}
      WHERE ${ofCompany(c)} AND a."hiredAt" >= ${new Date(now.getTime() - 180 * 86_400_000)}`,
  ]);
  const share = (part: number, whole: number) =>
    whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;
  return {
    avgTimeToHireDays: t.toHire === null ? null : Math.round(t.toHire),
    funnel: {
      applied: r.sent,
      viewed: r.viewed,
      shortlisted: r.shortlisted,
      selected: r.selected,
      offered: r.offered,
      hired: r.hired,
      rejected: r.rejected,
      withdrawn: r.withdrawn,
    },
    conversions: {
      appliedToViewed: share(r.viewed, r.sent),
      viewedToShortlisted: share(r.shortlisted, r.viewed),
      shortlistedToOffered: share(r.offered, r.shortlisted),
      offeredToHired: share(r.hired, r.offered),
      overallHireRate: share(r.hired, r.sent),
    },
    hiringVelocity: Math.round(((hires?.recent ?? 0) / 6) * 10) / 10,
    totalHires: r.hired,
  };
}
