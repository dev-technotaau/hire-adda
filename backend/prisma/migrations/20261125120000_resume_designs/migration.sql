-- The resume builder's saved designs, and Candidate Premium's resume feature
-- named for what it is now (25 Nov 2026).
--
-- 1. ResumeDesign: a template and the builder's choices for it (colour,
--    fonts, spacing, the photo, contact details, sections and entries shown,
--    their order and headings), saved per candidate. The profile stays the
--    content. Created on first use, so no rows are needed here. Re-runnable:
--    IF NOT EXISTS throughout, and the foreign key only when missing.
--
-- 2. Candidate Premium's feature.candidate_ai_resume_premium: the resume
--    builder went from 5 templates to 15 (2 free, 13 premium) with a design
--    panel, and it isn't AI (resume parsing is the AI feature, listed
--    separately), so its label and description say what it gives. Only the
--    seeded wording is replaced: a super-admin's own is kept. Entitlements
--    read the key, which doesn't change.
--
-- 3. The plan's one-line summary names it the same way, again only while it
--    is the seeded text.

-- 1. Saved designs
CREATE TABLE IF NOT EXISTS "ResumeDesign" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "templateId" VARCHAR(40) NOT NULL,
    "settings" JSONB NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "lastGeneratedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResumeDesign_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ResumeDesign_userId_updatedAt_idx" ON "ResumeDesign"("userId", "updatedAt");

DO $$
BEGIN
    ALTER TABLE "ResumeDesign" ADD CONSTRAINT "ResumeDesign_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- 2. The feature's label and description (seeded wording only)
UPDATE "PlanFeature" f
SET "label" = 'Premium Resume Builder'
FROM "Plan" p
WHERE f."planId" = p."id"
  AND p."code" = 'CAND_PREMIUM'
  AND f."key" = 'feature.candidate_ai_resume_premium'
  AND f."label" = 'AI Resume Premium';

UPDATE "PlanFeature" f
SET "description" = 'All 15 resume templates (13 premium designs beyond the 2 free ones) and full control in the resume builder: any colour, every font pairing, fine-tuned spacing, sidebar layouts, skill bars, hiding single entries, a title and summary for each resume, and up to 5 saved resume versions.'
FROM "Plan" p
WHERE f."planId" = p."id"
  AND p."code" = 'CAND_PREMIUM'
  AND f."key" = 'feature.candidate_ai_resume_premium'
  AND (
    f."description" IS NULL
    OR f."description" = '4 premium resume templates (Modern, Executive, Minimal and Tech) beyond the free Classic one, each laid out from your profile.'
  );

-- 3. The plan's summary (seeded text only). "updatedAt" has no DB default
-- (Prisma sets it), and the super-admin plan editor's stale-save check reads it.
UPDATE "Plan"
SET "shortDescription" = 'Match Coach, Instant Strong-Match Alerts, Premium Resume Builder, Verified Badge, Profile Boost, Priority Support, Recruiter Contact & Call/WhatsApp HR',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'CAND_PREMIUM'
  AND "shortDescription" = 'Match Coach, Instant Strong-Match Alerts, AI Resume Premium, Verified Badge, Profile Boost, Priority Support, Recruiter Contact & Call/WhatsApp HR';
