/**
 * Visits to a company's jobs and pages, as the Analytics pages count them:
 * made by someone (tracking/real-visits.ts), and not by the company's own
 * people or our staff. A job's visits over its whole life, by the same rule,
 * are kept on `JobPost.views` (job-visits.ts).
 */
import { Prisma } from '@prisma/client';
import { idleVisits } from '../tracking/real-visits';
import { viewFilters } from '../tracking/visits/sql';
import { inEither } from './measure';
import type { Period } from './period';

/** The visits someone made between two moments, over page views aliased `v`, as Conversions counts them */
export const realViews = (from: Date, to: Date): Prisma.Sql =>
  viewFilters({
    from,
    to,
    prevFrom: from,
    prevTo: from,
    device: null,
    source: null,
    visits: 'real',
    name: null,
  });

const COLUMNS = Prisma.sql`v."createdAt" AS "at", v."sessionId", v."path", v."userId", v."device",
  v."city", v."region", v."country", v."referrer", v."utmSource", v."utmMedium", v."clickIdType",
  v."channel", v."activeMs"`;

/** The page opened, and not for our staff */
export const OPENED = Prisma.sql`v."status" = 200 AND COALESCE(v."role", '') NOT IN ('ADMIN', 'SUPER_ADMIN')`;

/** Page views `v` of a job `j`: its public page, and the one candidates open signed in */
export const PUBLIC_PAGE = Prisma.sql`v."path" = '/jobs/' || j."slug"`;
export const MEMBER_PAGE = Prisma.sql`v."path" = '/candidate/jobs/' || j."id"`;

/** Both periods, and nobody from the company or our staff */
const seenByOthers = (p: Period, ownPeople: string[]) => Prisma.sql`
  ${inEither(Prisma.sql`v."createdAt"`, p)} AND ${OPENED}
  AND (v."userId" IS NULL OR v."userId" NOT IN (${Prisma.join(ownPeople.length ? ownPeople : [''])}))`;

/**
 * Page views of a company's jobs, public page and signed-in page alike, each
 * with its job: `jv` ("at", "sessionId", "jobId", …).
 */
export const jobViewsCte = (companyId: string, ownPeople: string[], p: Period): Prisma.Sql => {
  const [from, to] = [p.before?.from ?? p.from, p.to];
  return Prisma.sql`all_views AS MATERIALIZED (
    SELECT j."id" AS "jobId", ${COLUMNS}
    FROM "JobPost" j JOIN "PageView" v ON ${PUBLIC_PAGE}
    WHERE j."companyId" = ${companyId} AND j."slug" IS NOT NULL AND ${seenByOthers(p, ownPeople)}
    UNION ALL
    SELECT j."id", ${COLUMNS}
    FROM "JobPost" j JOIN "PageView" v ON ${MEMBER_PAGE}
    WHERE j."companyId" = ${companyId} AND ${seenByOthers(p, ownPeople)}
  ),
  jv AS MATERIALIZED (
    SELECT * FROM all_views a WHERE a."sessionId" NOT IN (
      ${idleVisits(from, to, Prisma.sql`SELECT x."sessionId" FROM all_views x`)}
    )
  )`;
};

/** The company page and everything under it (its jobs list, its reviews): `cv` */
export const companyViewsCte = (slug: string, ownPeople: string[], p: Period): Prisma.Sql => {
  const [from, to] = [p.before?.from ?? p.from, p.to];
  const page = `/companies/${slug}`;
  return Prisma.sql`all_views AS MATERIALIZED (
    SELECT ${COLUMNS} FROM "PageView" v
    WHERE (v."path" = ${page} OR v."path" LIKE ${`${page.replace(/[\\%_]/g, (c) => `\\${c}`)}/%`})
      AND ${seenByOthers(p, ownPeople)}
  ),
  cv AS MATERIALIZED (
    SELECT * FROM all_views a WHERE a."sessionId" NOT IN (
      ${idleVisits(from, to, Prisma.sql`SELECT x."sessionId" FROM all_views x`)}
    )
  )`;
};
