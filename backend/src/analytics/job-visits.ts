/**
 * Every job's visits, kept on `JobPost.views`: the number on My Jobs, the job
 * pages, the dashboards and the reports. It is the Analytics pages' own count
 * (visits.ts) over the job's whole life: a visit counts once however often it
 * opens the job, when someone made it, and not for the company's own people or
 * our staff.
 *
 * It is counted from the visitor records every few minutes, not added up as
 * pages open: only afterwards can it be told that someone made a visit
 * (tracking/real-visits.ts), or that the visitor works for the company. Until
 * 25 Dec 2026 a counter did add up, and it saw signed-in openings alone: the
 * company's own among them, and the public job page never.
 *
 * Raw SQL on purpose: `prisma.jobPost.update` sets `updatedAt`, which the
 * sitemap and the search's catch-up go by, and a visit changes nothing about
 * the job. (The search-sync trigger leaves `views` out too.)
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { indiaDay } from '../community/india-time';
import { idleVisits } from '../tracking/real-visits';
import { readTrackingSettings } from '../tracking/settings';
import { indiaTime } from './measure';
import { MEMBER_PAGE, OPENED, PUBLIC_PAGE } from './visits';

/** The routes of a job's two pages */
const JOB_ROUTES = Prisma.sql`('/jobs/[job]', '/candidate/jobs/[id]')`;

/**
 * Page views `v` of a job `j` that count: not by its company's account, nor by
 * anyone who has or had a seat in it. As NOT EXISTS on purpose: with NOT IN and
 * a subquery, counting every job took 4.4 seconds instead of half of one.
 */
const BY_OTHERS = Prisma.sql`${OPENED}
      AND NOT EXISTS (
        SELECT 1 FROM "CompanyProfile" c WHERE c."id" = j."companyId" AND c."userId" = v."userId"
      )
      AND NOT EXISTS (
        SELECT 1 FROM "EmployerTeamMember" m
        WHERE m."companyId" = j."companyId" AND m."userId" = v."userId"
      )`;

const JOB = Prisma.sql`SELECT j."id", j."slug", j."companyId" FROM "JobPost" j`;

/** The jobs whose page was opened then, over page views `v` */
const jobsOpened = (then: Prisma.Sql): Prisma.Sql => Prisma.sql`
    ${JOB} JOIN (
      SELECT DISTINCT substr(v."path", 7) AS "slug" FROM "PageView" v
      WHERE v."route" = '/jobs/[job]' AND ${then}
    ) o ON o."slug" = j."slug"
    UNION
    ${JOB} JOIN (
      SELECT DISTINCT substr(v."path", 17) AS "id" FROM "PageView" v
      WHERE v."route" = '/candidate/jobs/[id]' AND ${then}
    ) o ON o."id" = j."id"`;

/** `made`: one row for each visit to each of `jobs`, with when it first opened the job */
function visitsMade(jobs: Prisma.Sql): Prisma.Sql {
  const opened = Prisma.sql`SELECT j."id" AS "jobId", v."sessionId", v."createdAt" AS "at"
    FROM jobs j JOIN "PageView" v`;
  return Prisma.sql`jobs AS MATERIALIZED (${jobs}),
  opened AS MATERIALIZED (
    ${opened} ON ${PUBLIC_PAGE} WHERE ${BY_OTHERS}
    UNION ALL
    ${opened} ON ${MEMBER_PAGE} WHERE ${BY_OTHERS}
  ),
  made AS MATERIALIZED (
    SELECT o."jobId", o."sessionId", MIN(o."at") AS "first"
    FROM opened o
    WHERE o."sessionId" NOT IN (
      ${idleVisits(new Date(0), new Date(), Prisma.sql`SELECT x."sessionId" FROM opened x`)}
    )
    GROUP BY 1, 2
  )`;
}

/** Each of the jobs with its visits so far: those on record, and those whose records are gone */
const visitsSoFar = (jobs: Prisma.Sql): Prisma.Sql => Prisma.sql`
  WITH ${visitsMade(jobs)},
  counted AS (SELECT m."jobId", COUNT(*)::int AS "n" FROM made m GROUP BY 1)
  SELECT j."id", COALESCE(counted."n", 0) + COALESCE(past."visits", 0) AS "visits"
  FROM jobs j
  LEFT JOIN counted ON counted."jobId" = j."id"
  LEFT JOIN "JobPastVisits" past ON past."jobId" = j."id"`;

/**
 * Brings the numbers up to date: every job's, or (`since`) those of the jobs
 * opened from then on. Answers how many changed.
 */
export async function countJobVisits(since?: Date): Promise<number> {
  const jobs = since ? jobsOpened(Prisma.sql`v."createdAt" >= ${since}`) : JOB;
  return prisma.$executeRaw`
    UPDATE "JobPost" AS k SET "views" = t."visits"
    FROM (${visitsSoFar(jobs)}) t
    WHERE k."id" = t."id" AND k."views" <> t."visits"`;
}

/**
 * Up to when job pages' records are cleared: a day before the others. Whether
 * someone made a visit is told from the whole of it, so it is counted while
 * its other pages and events are still there.
 */
const clearedUpTo = (retentionDays: number, now: Date): Date =>
  new Date(now.getTime() - (retentionDays - 1) * 86_400_000);

/**
 * Clears the job pages of old visits, counting each visit into `JobPastVisits`
 * as it goes, so a job's number never falls. In one statement: a visit is on
 * record or counted there, never both or neither.
 */
export async function clearOldJobPageViews(retentionDays: number, now: Date): Promise<number> {
  const before = clearedUpTo(retentionDays, now);
  return prisma.$executeRaw`
    WITH ended AS MATERIALIZED (
      SELECT p."sessionId" FROM "PageView" p
      WHERE p."sessionId" IN (
        SELECT v."sessionId" FROM "PageView" v
        WHERE v."route" IN ${JOB_ROUTES} AND v."createdAt" < ${before}
      )
      GROUP BY 1 HAVING MAX(p."createdAt") < ${before}
    ),
    ${visitsMade(jobsOpened(Prisma.sql`v."createdAt" < ${before}`))},
    gone AS (
      INSERT INTO "JobPastVisits" AS past ("jobId", "visits")
      SELECT m."jobId", COUNT(*)::int FROM made m
      WHERE m."sessionId" IN (SELECT e."sessionId" FROM ended e)
      GROUP BY 1
      ON CONFLICT ("jobId") DO UPDATE SET "visits" = past."visits" + EXCLUDED."visits"
    )
    DELETE FROM "PageView" v
    WHERE v."route" IN ${JOB_ROUTES} AND v."createdAt" < ${before}
      AND v."sessionId" IN (SELECT e."sessionId" FROM ended e)`;
}

/** Visits to each source's external jobs, each on the day (India) it first opened the job */
const visitsBySourceAndDay = (): Prisma.Sql => Prisma.sql`
  WITH ${visitsMade(Prisma.sql`${JOB} WHERE j."sourceId" IS NOT NULL`)}
  SELECT j."sourceId", (${indiaTime(Prisma.sql`m."first"`)})::date AS "day", COUNT(*)::int AS "n"
  FROM made m JOIN "JobPost" j ON j."id" = m."jobId"
  GROUP BY 1, 2`;

/**
 * `JobSourceDailyStat.detailViews` of every day wholly on record: not the one
 * the records begin on, nor the one being cleared. The earlier days are counted
 * again with the newest, as a visit can prove someone's after its day is over.
 */
export async function countSourceVisits(now = new Date()): Promise<number> {
  const { retentionDays } = await readTrackingSettings();
  const cleared = indiaDay(clearedUpTo(retentionDays, now));
  return prisma.$executeRaw`
    UPDATE "JobSourceDailyStat" AS k SET "detailViews" = t."n"
    FROM (
      SELECT s."id", COALESCE(d."n", 0) AS "n"
      FROM "JobSourceDailyStat" s
      LEFT JOIN (${visitsBySourceAndDay()}) d ON d."sourceId" = s."sourceId" AND d."day" = s."day"
      WHERE s."day" > ${cleared}::date
        AND s."day" > (SELECT (${indiaTime(Prisma.sql`MIN(v."createdAt")`)})::date FROM "PageView" v)
    ) t
    WHERE k."id" = t."id" AND k."detailViews" <> t."n"`;
}

/** A job got a new address: the visits to its old one stay with it */
export async function moveJobVisits(from: string, to: string): Promise<void> {
  await prisma.pageView.updateMany({
    where: { path: `/jobs/${from}` },
    data: { path: `/jobs/${to}` },
  });
}
