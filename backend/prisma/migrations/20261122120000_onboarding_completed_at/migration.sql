-- Onboarding done, kept on the profile (22 Nov 2026).
--
-- The dashboards decided "onboarded?" from a field the wizards stopped asking
-- for: the company description (the employer "Company Identity" step left the
-- wizard on 12 Apr 2026) and the candidate headline ("Profile Basics" left on
-- 25 Mar 2026). Only a flag in the browser that ran the wizard hid it, so any
-- other browser, device or private window sent the person back into it (all
-- 12 employers and 4 of 7 candidates had the field empty on 22 Nov).
--
-- 1. Each profile keeps when its wizard was finished (Finish) or skipped
--    ("Skip for now": never forced again, may be resumed). Nullable and
--    unread by the live code, so the deploy is safe in either order.
-- 2. Existing profiles that were clearly set up count as finished, so nobody
--    is sent back after this ships:
--      employers (a company with an EMPLOYER owner): a PAN (the wizard's
--        required Legal step), a description (the old wizard's), or a job;
--      candidates: a headline, a summary (bio: the wizard's required
--        Professional Summary) or an application.
--    The rest never finished the wizard and still see it.
--
-- Safe to run again: the columns are added only when missing, and only
-- profiles without a timestamp are filled.

ALTER TABLE "CompanyProfile" ADD COLUMN IF NOT EXISTS "onboardingCompletedAt" TIMESTAMP(3);
ALTER TABLE "CompanyProfile" ADD COLUMN IF NOT EXISTS "onboardingSkippedAt" TIMESTAMP(3);
ALTER TABLE "CandidateProfile" ADD COLUMN IF NOT EXISTS "onboardingCompletedAt" TIMESTAMP(3);
ALTER TABLE "CandidateProfile" ADD COLUMN IF NOT EXISTS "onboardingSkippedAt" TIMESTAMP(3);

UPDATE "CompanyProfile" AS c
SET "onboardingCompletedAt" = c."updatedAt"
WHERE c."onboardingCompletedAt" IS NULL
  AND c."onboardingSkippedAt" IS NULL
  AND EXISTS (SELECT 1 FROM "User" AS u WHERE u."id" = c."userId" AND u."role" = 'EMPLOYER')
  AND (
    coalesce(trim(c."panNumber"), '') <> ''
    OR coalesce(trim(c."description"), '') <> ''
    OR EXISTS (SELECT 1 FROM "JobPost" AS j WHERE j."companyId" = c."id")
  );

UPDATE "CandidateProfile" AS cp
SET "onboardingCompletedAt" = cp."updatedAt"
WHERE cp."onboardingCompletedAt" IS NULL
  AND cp."onboardingSkippedAt" IS NULL
  AND (
    coalesce(trim(cp."headline"), '') <> ''
    OR coalesce(trim(cp."bio"), '') <> ''
    OR EXISTS (SELECT 1 FROM "JobApplication" AS a WHERE a."candidateId" = cp."id")
  );
