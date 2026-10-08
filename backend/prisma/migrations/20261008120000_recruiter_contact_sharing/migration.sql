-- Recruiter contact for candidates.
--
-- 1. CompanyProfile gets two switches for where candidates may see the company
--    contact: `showHiringTeam` (name + designation as "Hiring team" on job
--    pages) and `shareContactWithShortlisted` (name, designation, email and
--    phone inside a candidate's own application once they are shortlisted or
--    further). Both default to true. Confidential postings never show either,
--    and no notification ever carries the contact.
--
-- 2. JobPost gets the recruiter's designation (pairs with contactPerson) and
--    the per-job "Call HR / WhatsApp HR" switch, off by default.
--
-- 3. Candidate Premium gains the two paid features: `feature.recruiter_contact`
--    (the recruiter's contact in a shortlisted candidate's application) and
--    `feature.direct_hr_contact` (the Call HR / WhatsApp HR number reveal).
--    Entitlements resolve features live from PlanFeature, so these rows give
--    every current Candidate Premium holder both at once; seed-plans.ts carries
--    the same rows for fresh databases. A no-op where the plan does not exist,
--    and idempotent on (planId, key). The plan's one-line summary (shown on its
--    cards, checkout and pricing page) gains both too, but only while it is
--    still the seeded text, so a super-admin's own wording is kept.

-- AlterTable
ALTER TABLE "CompanyProfile" ADD COLUMN     "shareContactWithShortlisted" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "showHiringTeam" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "JobPost" ADD COLUMN     "allowDirectHrContact" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "contactPersonDesignation" TEXT;

-- Plan features
INSERT INTO "PlanFeature" ("id", "planId", "key", "label", "kind", "included", "displayOrder")
SELECT gen_random_uuid()::text, p."id", f."key", f."label", 'BOOLEAN'::"PlanFeatureKind", true, f."displayOrder"
FROM "Plan" p
CROSS JOIN (
  VALUES
    ('feature.recruiter_contact', 'Recruiter contact when shortlisted', 60),
    ('feature.direct_hr_contact', 'Call or WhatsApp HR directly', 70)
) AS f ("key", "label", "displayOrder")
WHERE p."code" = 'CAND_PREMIUM'
ON CONFLICT ("planId", "key") DO NOTHING;

-- Plan summary. "updatedAt" has no DB default (Prisma sets it), and the
-- super-admin plan editor's stale-save check reads it.
UPDATE "Plan"
SET "shortDescription" = 'AI Resume Premium, Verified Badge, Profile Boost, Priority Support, Recruiter Contact & Call/WhatsApp HR',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'CAND_PREMIUM'
  AND "shortDescription" = 'AI Resume Premium, Verified Badge, Profile Boost & Priority Support';
