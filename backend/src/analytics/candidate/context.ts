/** Whose Analytics page it is: the candidate's account, profile and settings the report reads. */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';

export interface CandidateContext {
  userId: string;
  /** Their profile's id; '' while there is none, so everything counts nothing */
  candidateId: string;
  completeness: number;
  hasResume: boolean;
  resumeAt: Date | null;
  visibility: 'EMPLOYERS' | 'PRIVATE';
  resumeSearchable: boolean;
  anonymous: boolean;
  openToWork: string | null;
  boostUntil: Date | null;
  skills: string[];
  emailVerified: boolean;
  mobileVerified: boolean;
}

export async function candidateContext(userId: string): Promise<CandidateContext> {
  const [row] = await prisma.$queryRaw<
    Array<Omit<CandidateContext, 'userId'> & { candidateId: string | null }>
  >`
    SELECT c."id" AS "candidateId", COALESCE(c."profileCompleteness", 0) AS "completeness",
           (c."resume" IS NOT NULL OR c."generatedResumeUrl" IS NOT NULL) AS "hasResume",
           GREATEST(c."resumeUploadedAt", c."generatedResumeAt") AS "resumeAt",
           COALESCE(c."profileVisibility"::text, 'EMPLOYERS') AS "visibility",
           COALESCE(c."resumeSearchable", TRUE) AS "resumeSearchable",
           COALESCE(c."anonymousToEmployers", FALSE) AS "anonymous",
           c."openToWork"::text AS "openToWork", c."profileBoostActiveUntil" AS "boostUntil",
           COALESCE(c."skills", ARRAY[]::text[]) AS "skills",
           u."isEmailVerified" AS "emailVerified", u."isMobileVerified" AS "mobileVerified"
    FROM "User" u LEFT JOIN "CandidateProfile" c ON c."userId" = u."id"
    WHERE u."id" = ${userId}`;
  return {
    userId,
    completeness: row?.completeness ?? 0,
    hasResume: row?.hasResume ?? false,
    resumeAt: row?.resumeAt ?? null,
    visibility: row?.visibility ?? 'EMPLOYERS',
    resumeSearchable: row?.resumeSearchable ?? true,
    anonymous: row?.anonymous ?? false,
    openToWork: row?.openToWork ?? null,
    boostUntil: row?.boostUntil ?? null,
    skills: row?.skills ?? [],
    emailVerified: row?.emailVerified ?? false,
    mobileVerified: row?.mobileVerified ?? false,
    candidateId: row?.candidateId ?? '',
  };
}

/** Their own applications, as `a` ("JobApplication") */
export const OWN = Prisma.sql`"JobApplication" a`;
export const own = (c: CandidateContext) => Prisma.sql`a."candidateId" = ${c.candidateId}`;

/**
 * Jobs they went to apply for on the employer's own site, once each: `e`
 * ("jobPostId", "at", "answer"). `answer`: what they told us since (APPLIED,
 * NOT_APPLIED), or null.
 */
export const elsewhere = (c: CandidateContext): Prisma.Sql => Prisma.sql`(
  SELECT x."jobPostId", MIN(x."at") AS "at", MAX(x."answer") AS "answer"
  FROM (
    SELECT l."jobPostId", l."firstAt" AS "at", NULL::text AS "answer"
    FROM "ExternalApplyLead" l WHERE l."userId" = ${c.userId}
    UNION ALL
    SELECT m."jobPostId", m."firstClickAt",
           CASE WHEN m."status" = 'CLICKED' THEN NULL ELSE m."status"::text END
    FROM "ExternalApplication" m WHERE m."userId" = ${c.userId}
  ) x
  GROUP BY x."jobPostId"
) e`;

/** Job pages they opened, the public one and the signed-in one: ("at", "id") */
export const jobsOpened = (c: CandidateContext, during: (at: Prisma.Sql) => Prisma.Sql) =>
  Prisma.sql`
  SELECT v."createdAt" AS "at", COALESCE(j."id", v."path") AS "id"
  FROM "PageView" v LEFT JOIN "JobPost" j ON j."slug" = substr(v."path", 7)
  WHERE v."userId" = ${c.userId} AND v."route" = '/jobs/[job]' AND ${during(Prisma.sql`v."createdAt"`)}
  UNION ALL
  SELECT v."createdAt", substr(v."path", 17)
  FROM "PageView" v
  WHERE v."userId" = ${c.userId} AND v."route" = '/candidate/jobs/[id]'
    AND ${during(Prisma.sql`v."createdAt"`)}`;

/**
 * Employers who opened their profile, each with the company they work in:
 * ("at", "viewerId", "companyId", "industry"). Our staff aren't employers.
 */
export const profileOpened = (c: CandidateContext, during: (at: Prisma.Sql) => Prisma.Sql) =>
  Prisma.sql`
  SELECT w."createdAt" AS "at", w."viewerId",
         COALESCE(o."id", t."companyId") AS "companyId",
         COALESCE(o."industry", tc."industry") AS "industry"
  FROM "ProfileView" w
  JOIN "User" vu ON vu."id" = w."viewerId" AND vu."role" = 'EMPLOYER'
  LEFT JOIN "CompanyProfile" o ON o."userId" = w."viewerId"
  LEFT JOIN LATERAL (
    SELECT m."companyId" FROM "EmployerTeamMember" m
    WHERE m."userId" = w."viewerId" AND m."status" IN ('ACTIVE', 'SUSPENDED', 'REVOKED')
    ORDER BY (m."status" = 'ACTIVE') DESC, m."joinedAt" DESC NULLS LAST LIMIT 1
  ) t ON o."id" IS NULL
  LEFT JOIN "CompanyProfile" tc ON tc."id" = t."companyId"
  WHERE w."profileUserId" = ${c.userId} AND ${during(Prisma.sql`w."createdAt"`)}`;
