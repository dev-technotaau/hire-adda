-- AI resume parsing quota.
--
-- Resume parsing (Document AI + Gemini) was unlimited for every candidate.
-- It is now a monthly allowance: 1 parse a calendar month on the free plan,
-- 5 on Candidate Premium.
--
-- 1. ResumeParseUsage logs each parse a candidate starts. The quota counts
--    this month's rows that did not FAIL, so a parse that never produced data
--    doesn't use up the allowance (see resume-parse-quota.service).
--
-- 2. Candidate Premium gains the countable feature `feature.resume_parse`
--    (limit 5). Entitlements resolve features live from PlanFeature, so current
--    holders get it at once; seed-plans.ts carries the same row for fresh
--    databases. A no-op where the plan does not exist, idempotent on
--    (planId, key).

-- CreateEnum
CREATE TYPE "ResumeParseStatus" AS ENUM ('QUEUED', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "ResumeParseUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "ResumeParseStatus" NOT NULL DEFAULT 'QUEUED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ResumeParseUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ResumeParseUsage_userId_createdAt_idx" ON "ResumeParseUsage"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "ResumeParseUsage" ADD CONSTRAINT "ResumeParseUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Plan feature
INSERT INTO "PlanFeature" ("id", "planId", "key", "label", "kind", "countableLimit", "included", "displayOrder")
SELECT gen_random_uuid()::text, p."id", 'feature.resume_parse', '5 AI Resume Parses a Month',
       'COUNTABLE'::"PlanFeatureKind", 5, true, 15
FROM "Plan" p
WHERE p."code" = 'CAND_PREMIUM'
ON CONFLICT ("planId", "key") DO NOTHING;
