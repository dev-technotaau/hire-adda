-- Assisted Hiring by quote (27 Nov 2026; docs/assisted-hiring-quotes/PLAN.md).
-- The quote system gets a kind (CV Enterprise or Assisted Hiring), an
-- Assisted Hiring quote its roles, an offer the roles it sells, and a request
-- a row per role. Every statement can run again: types, columns, indexes and
-- keys are created only when missing, and the backfills touch only rows they
-- haven't filled yet.

-- ── Types ────────────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "QuoteKind" AS ENUM ('CV_ENTERPRISE', 'ASSISTED_HIRING');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "AssistedHiringLevel" AS ENUM ('ENTRY', 'MID', 'SENIOR', 'EXECUTIVE', 'SPECIALIZED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Quotes and offers ────────────────────────────────────────────────────
ALTER TABLE "QuoteRequest" ADD COLUMN IF NOT EXISTS "kind" "QuoteKind" NOT NULL DEFAULT 'CV_ENTERPRISE';
ALTER TABLE "QuoteRequest" ADD COLUMN IF NOT EXISTS "requirements" JSONB;
ALTER TABLE "QuoteRequest" ADD COLUMN IF NOT EXISTS "rolesCount" INTEGER;
ALTER TABLE "QuoteRequest" ADD COLUMN IF NOT EXISTS "totalVacancies" INTEGER;
CREATE INDEX IF NOT EXISTS "QuoteRequest_kind_status_idx" ON "QuoteRequest"("kind", "status");

ALTER TABLE "CustomPlanOffer" ADD COLUMN IF NOT EXISTS "hiringRoles" JSONB;

-- ── Requests: the quote and offer they came from ─────────────────────────
ALTER TABLE "AssistedHiringRequest" ADD COLUMN IF NOT EXISTS "quoteRequestId" TEXT;
ALTER TABLE "AssistedHiringRequest" ADD COLUMN IF NOT EXISTS "offerId" TEXT;
CREATE INDEX IF NOT EXISTS "AssistedHiringRequest_quoteRequestId_idx" ON "AssistedHiringRequest"("quoteRequestId");

DO $$ BEGIN
  ALTER TABLE "AssistedHiringRequest" ADD CONSTRAINT "AssistedHiringRequest_quoteRequestId_fkey"
    FOREIGN KEY ("quoteRequestId") REFERENCES "QuoteRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "AssistedHiringRequest" ADD CONSTRAINT "AssistedHiringRequest_offerId_fkey"
    FOREIGN KEY ("offerId") REFERENCES "CustomPlanOffer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Roles ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "AssistedHiringRole" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "title" VARCHAR(160) NOT NULL,
  "vacancies" INTEGER NOT NULL DEFAULT 1,
  "level" "AssistedHiringLevel",
  "ctcBand" VARCHAR(16),
  "profilesCommitted" INTEGER NOT NULL DEFAULT 5,
  "requirementText" TEXT,
  "mustHaveSkills" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "niceToHaveSkills" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "education" VARCHAR(300),
  "experienceMin" INTEGER,
  "experienceMax" INTEGER,
  "locations" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "workMode" VARCHAR(16),
  "employmentType" VARCHAR(16),
  "noticePeriod" VARCHAR(60),
  "ctcMin" DECIMAL(6,2),
  "ctcMax" DECIMAL(6,2),
  "joinBy" TIMESTAMP(3),
  "notes" TEXT,
  "briefSubmittedAt" TIMESTAMP(3),
  "moreRequestedAt" TIMESTAMP(3),
  "moreRequestNote" TEXT,
  "moreFulfilledAt" TIMESTAMP(3),
  "jobPostId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssistedHiringRole_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AssistedHiringRole_requestId_position_idx" ON "AssistedHiringRole"("requestId", "position");

DO $$ BEGIN
  ALTER TABLE "AssistedHiringRole" ADD CONSTRAINT "AssistedHiringRole_requestId_fkey"
    FOREIGN KEY ("requestId") REFERENCES "AssistedHiringRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "AssistedHiringRole" ADD CONSTRAINT "AssistedHiringRole_jobPostId_fkey"
    FOREIGN KEY ("jobPostId") REFERENCES "JobPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Profiles: their role, qualification, current CTC and the screening done ─
ALTER TABLE "AssistedHiringMatchedProfile" ADD COLUMN IF NOT EXISTS "roleId" TEXT;
ALTER TABLE "AssistedHiringMatchedProfile" ADD COLUMN IF NOT EXISTS "currentCtc" TEXT;
ALTER TABLE "AssistedHiringMatchedProfile" ADD COLUMN IF NOT EXISTS "qualification" TEXT;
ALTER TABLE "AssistedHiringMatchedProfile" ADD COLUMN IF NOT EXISTS "screeningSteps" TEXT[] DEFAULT ARRAY[]::TEXT[];
CREATE INDEX IF NOT EXISTS "AssistedHiringMatchedProfile_roleId_idx" ON "AssistedHiringMatchedProfile"("roleId");

DO $$ BEGIN
  ALTER TABLE "AssistedHiringMatchedProfile" ADD CONSTRAINT "AssistedHiringMatchedProfile_roleId_fkey"
    FOREIGN KEY ("roleId") REFERENCES "AssistedHiringRole"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Backfill: every request from before gets one role, made from its brief
-- (5 profiles promised, as the fixed plan did: "4 to 5"), and its profiles
-- join it. One already delivered promised what it got (1 to 5), so it reads
-- as fulfilled, not as owing a profile it was never short of.
-- The app makes the same role for any request still without one
-- (assisted-hiring-roles.ts ensureRoles): one opened by an older pod while
-- this release rolls out.
INSERT INTO "AssistedHiringRole" (
  "id", "requestId", "position", "title", "vacancies", "profilesCommitted",
  "requirementText", "mustHaveSkills", "locations", "noticePeriod", "notes",
  "briefSubmittedAt", "moreRequestedAt", "moreRequestNote", "moreFulfilledAt",
  "jobPostId", "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid()::TEXT,
  r."id",
  0,
  LEFT(r."roleTitle", 160),
  1,
  CASE WHEN r."deliveredAt" IS NULL THEN 5 ELSE LEAST(5, GREATEST(1, (
    SELECT COUNT(*)::INT FROM "AssistedHiringMatchedProfile" m
    WHERE m."requestId" = r."id" AND m."deliveredAt" IS NOT NULL
  ))) END,
  CASE WHEN r."requirementText" = 'Awaiting requirement-discussion call.' THEN NULL ELSE r."requirementText" END,
  COALESCE(r."preferredSkills", ARRAY[]::TEXT[]),
  CASE WHEN r."preferredLocation" IS NULL OR r."preferredLocation" = '' THEN ARRAY[]::TEXT[] ELSE ARRAY[r."preferredLocation"] END,
  LEFT(r."noticePeriod", 60),
  CASE WHEN r."budgetRange" IS NULL OR r."budgetRange" = '' THEN NULL ELSE 'Budget: ' || r."budgetRange" END,
  r."requirementSubmittedAt",
  r."moreRequestedAt",
  r."moreRequestNote",
  CASE WHEN r."moreRequestedAt" IS NOT NULL AND r."deliveredAt" > r."moreRequestedAt" THEN r."deliveredAt" END,
  r."jobPostId",
  r."createdAt",
  CURRENT_TIMESTAMP
FROM "AssistedHiringRequest" r
WHERE NOT EXISTS (SELECT 1 FROM "AssistedHiringRole" x WHERE x."requestId" = r."id");

UPDATE "AssistedHiringMatchedProfile" p
SET "roleId" = (
  SELECT x."id" FROM "AssistedHiringRole" x
  WHERE x."requestId" = p."requestId"
  ORDER BY x."position", x."createdAt"
  LIMIT 1
)
WHERE p."roleId" IS NULL;

-- ── The fixed plan becomes a quote plan ──────────────────────────────────
-- Its card asks for a quote, checkout refuses it, and it reads as the
-- service now runs. Requests bought on it carry on as one-role requests.
UPDATE "Plan"
SET "requiresQuote" = true,
    "validityDays" = 5,
    "shortDescription" = 'Tell us the roles you are hiring for: we price it to your need and deliver matched candidates on Hire Adda',
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "code" = 'ASSIST_HIRING' AND "requiresQuote" = false;

-- These two become plain ticks: a count beside them ("1", "5") would
-- contradict the words. Each offer's own plan lists its real numbers.
UPDATE "PlanFeature" SET "label" = 'Any number of roles, each with its vacancies',
                         "kind" = 'BOOLEAN', "countableLimit" = NULL
WHERE "key" = 'feature.role_support' AND "label" = '1 Job Role Hiring Support'
  AND "planId" IN (SELECT "id" FROM "Plan" WHERE "code" = 'ASSIST_HIRING');

UPDATE "PlanFeature" SET "label" = 'Matched candidates for every role: 3 per vacancy, at least 5 a role',
                         "kind" = 'BOOLEAN', "countableLimit" = NULL
WHERE "key" = 'feature.matched_profiles' AND "label" = '4 to 5 Matching Profile CVs on Email'
  AND "planId" IN (SELECT "id" FROM "Plan" WHERE "code" = 'ASSIST_HIRING');

UPDATE "PlanFeature" SET "label" = '5 Days Assistance', "countableLimit" = 5
WHERE "key" = 'feature.assistance_validity' AND "label" = '7 Days Assistance'
  AND "planId" IN (SELECT "id" FROM "Plan" WHERE "code" = 'ASSIST_HIRING');

UPDATE "PlanFeature" SET "label" = 'Optional job post on Hire Adda (never required)'
WHERE "key" = 'feature.post_setup_assist' AND "label" = 'Job Post Setup Assistance'
  AND "planId" IN (SELECT "id" FROM "Plan" WHERE "code" = 'ASSIST_HIRING');
