/**
 * Which candidates and employers were here on a day (24 Dec 2026).
 *
 * This used to be read from `User.lastActiveAt`, which keeps only each
 * person's latest visit: someone who came on Monday and again on Friday was
 * never here on Monday, so every past day was too low, the "growth" beside it
 * was always wrong, and yesterday's number fell as people came back today.
 *
 * Now it's anyone signed in who opened a page (the visitor records) or did
 * something the audit log keeps, plus that latest visit, which has today's
 * people whose browser sends no page views. Staff aren't counted.
 */
import { Prisma } from '@prisma/client';

/** Rows of ("at", "id", "role"): signs of a candidate or an employer since then */
export const peopleSeen = (since: Date): Prisma.Sql => Prisma.sql`
  SELECT s."at", u."id", u."role"
  FROM (
    SELECT v."createdAt" AS "at", v."userId" AS "id"
    FROM "PageView" v WHERE v."createdAt" >= ${since} AND v."userId" IS NOT NULL
    UNION ALL
    SELECT a."createdAt", a."performedBy"
    FROM "AuditLog" a
    WHERE a."createdAt" >= ${since} AND a."performedBy" IS NOT NULL
      AND COALESCE(a."actorType", 'USER') = 'USER'
    UNION ALL
    SELECT l."lastActiveAt", l."id" FROM "User" l WHERE l."lastActiveAt" >= ${since}
  ) s
  JOIN "User" u ON u."id" = s."id"
  WHERE u."role" IN ('CANDIDATE', 'EMPLOYER')`;
