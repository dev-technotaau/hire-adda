/**
 * The candidate dashboard's charts (GET /candidates/me/analytics/dashboard):
 * the last 12 weeks, from the same counts as the Analytics page. They used to
 * leave out today, applications on employers' own sites and empty weeks.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import type { JobPayFields } from '../../services/job-pay';
import { companyNameForCandidate } from '../../services/public-sanitiser';
import { inEither, lastWeekOf, measure, sumOf, type LastWeek } from '../measure';
import { rangeOfPay } from '../pay';
import { periodOf, type Period } from '../period';
import { recordsOf } from '../records';
import { MADE_BY_CANDIDATE, reachedOf, timesOf } from '../pipeline';
import { candidateContext, elsewhere, OWN, own, profileOpened } from './context';
import { addDays, indiaDay } from '../../community/india-time';

export const DASHBOARD_WEEKS = 12;
export const dashboardPeriod = (now = new Date()) =>
  periodOf(
    { from: addDays(indiaDay(now), 1 - 7 * DASHBOARD_WEEKS), by: 'week', compare: 'none' },
    now
  );

export interface CandidateDashboardFigures {
  summary: { offerRate: number; avgResponseDays: number | null };
  funnel: Record<string, number>;
  trends: Array<{ period: string; applications: number; profileViews: number }>;
  /** Whole days: this week so far beside a whole week before always looked like a fall */
  lastWeek: { applications: LastWeek; profileViews: LastWeek };
  statusDistribution: Array<{ status: string; count: number }>;
  topSkillsInDemand: Array<{ skill: string; count: number; youHave: boolean }>;
  salaryInsights: {
    yourExpected: { min: number; max: number };
    appliedJobsAvg: { min: number; max: number };
    offeredAvg: number | null;
  };
  recentActivity: Array<{ jobTitle: string; companyName: string; status: string; date: string }>;
}

export async function candidateDashboardFigures(
  userId: string,
  now = new Date()
): Promise<CandidateDashboardFigures> {
  const c = await candidateContext(userId);
  const p = dashboardPeriod(now);
  const mine = Prisma.sql`${own(c)} AND ${MADE_BY_CANDIDATE}`;
  const appliedTo = Prisma.sql`(
    SELECT a."jobId" FROM ${OWN} WHERE ${mine}
    UNION
    SELECT e."jobPostId" FROM ${elsewhere(c)} WHERE e."answer" IS DISTINCT FROM 'NOT_APPLIED'
  )`;
  const counted = async (span: Period) => {
    const during = (at: Prisma.Sql) => inEither(at, span);
    return measure(
      ['here', 'elsewhere', 'views'] as const,
      Prisma.sql`
        SELECT 'here'::text AS "kind", a."appliedAt" AS "at", 1 AS "n" FROM ${OWN}
        WHERE ${mine} AND ${during(Prisma.sql`a."appliedAt"`)}
        UNION ALL
        SELECT 'elsewhere', e."at", 1 FROM ${elsewhere(c)}
        WHERE e."answer" IS DISTINCT FROM 'NOT_APPLIED' AND ${during(Prisma.sql`e."at"`)}
        UNION ALL
        SELECT 'views', w."at", 1 FROM (${profileOpened(c, during)}) w`,
      span,
      { recordsSince: await recordsOf({ elsewhere: 'leads', views: 'profileViews' }) }
    );
  };
  const [s, week, statuses, skills, jobs, [expected], reached, times, recent] = await Promise.all([
    counted(p),
    counted(periodOf({ range: '7d' }, now)),
    prisma.$queryRaw<Array<{ status: string; count: number }>>`
      SELECT a."status"::text AS "status", COUNT(*)::int AS "count" FROM ${OWN} WHERE ${own(c)}
      GROUP BY 1 ORDER BY 2 DESC`,
    prisma.$queryRaw<Array<{ skill: string; count: number }>>`
      SELECT (ARRAY_AGG(TRIM(k."skill")))[1] AS "skill", COUNT(*)::int AS "count"
      FROM "JobPost" j CROSS JOIN LATERAL unnest(j."skillsRequired") AS k("skill")
      WHERE j."id" IN ${appliedTo} AND TRIM(k."skill") <> ''
      GROUP BY LOWER(TRIM(k."skill")) ORDER BY 2 DESC, 1 LIMIT 15`,
    prisma.$queryRaw<JobPayFields[]>`
      SELECT j."salaryMin"::float8 AS "salaryMin", j."salaryMax"::float8 AS "salaryMax",
             j."salaryType"::text AS "salaryType", j."currency", j."salaryDisclosed",
             j."descriptionPayMin", j."descriptionPayMax"
      FROM "JobPost" j WHERE j."id" IN ${appliedTo}`,
    prisma.$queryRaw<Array<{ min: number | null; max: number | null }>>`
      SELECT "expectedSalaryMin"::float8 AS "min", "expectedSalaryMax"::float8 AS "max"
      FROM "CandidateProfile" WHERE "userId" = ${userId}`,
    reachedOf(OWN, mine),
    timesOf(OWN, own(c), new Date(0), now),
    prisma.$queryRaw<
      Array<{
        title: string;
        isConfidential: boolean;
        companyName: string;
        status: string;
        at: Date;
      }>
    >`
      SELECT j."title", j."isConfidential", k."companyName", a."status"::text AS "status", a."updatedAt" AS "at"
      FROM ${OWN} JOIN "JobPost" j ON j."id" = a."jobId" JOIN "CompanyProfile" k ON k."id" = j."companyId"
      WHERE ${own(c)} ORDER BY a."updatedAt" DESC LIMIT 10`,
  ]);
  const have = new Set(c.skills.map((x) => x.trim().toLowerCase()));
  const applications = sumOf(s.here, s.elsewhere);
  const pay = rangeOfPay(jobs);
  return {
    summary: {
      offerRate: reached.sent ? Math.round((reached.offered / reached.sent) * 100) : 0,
      avgResponseDays:
        times.toFirstLook === null ? null : Math.round((times.toFirstLook / 24) * 10) / 10,
    },
    funnel: {
      applied: reached.sent,
      viewed: reached.viewed,
      shortlisted: reached.shortlisted,
      selected: reached.selected,
      offered: reached.offered,
      hired: reached.hired,
      rejected: reached.rejected,
      withdrawn: reached.withdrawn,
    },
    // Nothing in all 12 weeks: no chart of noughts
    trends:
      applications.now + s.views.now > 0
        ? p.buckets.map((b, i) => ({
            period: b.label,
            applications: applications.points[i],
            profileViews: s.views.points[i],
          }))
        : [],
    lastWeek: {
      applications: lastWeekOf(sumOf(week.here, week.elsewhere)),
      profileViews: lastWeekOf(week.views),
    },
    statusDistribution: statuses,
    topSkillsInDemand: skills.map((x) => ({ ...x, youHave: have.has(x.skill.toLowerCase()) })),
    salaryInsights: {
      yourExpected: { min: expected?.min ?? 0, max: expected?.max ?? 0 },
      appliedJobsAvg: { min: pay?.low ?? 0, max: pay?.high ?? 0 },
      offeredAvg: null,
    },
    recentActivity: recent.map((r) => ({
      jobTitle: r.title,
      companyName: companyNameForCandidate({
        isConfidential: r.isConfidential,
        company: { companyName: r.companyName },
      }),
      status: r.status,
      date: r.at.toISOString(),
    })),
  };
}
