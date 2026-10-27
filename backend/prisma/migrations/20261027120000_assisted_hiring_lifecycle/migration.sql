-- Assisted hiring, end to end: the company a request serves (kept through a
-- handover), a reference number, every step's time, the call's details, the
-- employer's feedback and rating, per-profile delivery, and a history of
-- status changes, internal notes and messages. Additive: old pods ignore the
-- new columns and table.
-- CreateEnum
CREATE TYPE "AssistedHiringSource" AS ENUM ('ORDER', 'MANUAL');

-- CreateEnum
CREATE TYPE "AssistedHiringActor" AS ENUM ('EMPLOYER', 'STAFF', 'SYSTEM');

-- CreateEnum
CREATE TYPE "AssistedHiringProfileFeedback" AS ENUM ('INTERESTED', 'NOT_A_FIT', 'HIRED');

-- CreateEnum
CREATE TYPE "AssistedHiringCallOutcome" AS ENUM ('HELD', 'NO_SHOW');

-- AlterTable
ALTER TABLE "AssistedHiringRequest" ADD COLUMN     "briefNudgeSentAt" TIMESTAMP(3),
ADD COLUMN     "callDueAlertAt" TIMESTAMP(3),
ADD COLUMN     "callDurationMinutes" INTEGER,
ADD COLUMN     "callHeldAt" TIMESTAMP(3),
ADD COLUMN     "callMeetingLink" TEXT,
ADD COLUMN     "callOutcome" "AssistedHiringCallOutcome",
ADD COLUMN     "callPreferenceNote" TEXT,
ADD COLUMN     "callReminderSentAt" TIMESTAMP(3),
ADD COLUMN     "callSummary" TEXT,
ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" TEXT,
ADD COLUMN     "claimedAt" TIMESTAMP(3),
ADD COLUMN     "companyId" TEXT,
ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "completedById" TEXT,
ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "deliveryCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "dueSoonAlertAt" TIMESTAMP(3),
ADD COLUMN     "employerFeedback" TEXT,
ADD COLUMN     "employerRating" INTEGER,
ADD COLUMN     "hireConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "moreRequestNote" TEXT,
ADD COLUMN     "moreRequestedAt" TIMESTAMP(3),
ADD COLUMN     "overdueAlertAt" TIMESTAMP(3),
ADD COLUMN     "preferredCallTimes" TIMESTAMP(3)[] DEFAULT ARRAY[]::TIMESTAMP(3)[],
ADD COLUMN     "ratedAt" TIMESTAMP(3),
ADD COLUMN     "reference" TEXT,
ADD COLUMN     "requirementSubmittedAt" TIMESTAMP(3),
ADD COLUMN     "source" "AssistedHiringSource" NOT NULL DEFAULT 'ORDER',
ADD COLUMN     "sourceNote" TEXT,
ADD COLUMN     "sourcingStartedAt" TIMESTAMP(3),
ADD COLUMN     "unclaimedAlertAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "AssistedHiringMatchedProfile" ADD COLUMN     "addedById" TEXT,
ADD COLUMN     "candidateEmail" TEXT,
ADD COLUMN     "candidatePhone" TEXT,
ADD COLUMN     "candidateSkills" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "currentCompany" TEXT,
ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "deliveryBatch" INTEGER,
ADD COLUMN     "employerNote" TEXT,
ADD COLUMN     "employerStatus" "AssistedHiringProfileFeedback",
ADD COLUMN     "employerStatusAt" TIMESTAMP(3),
ADD COLUMN     "employerStatusById" TEXT,
ADD COLUMN     "expectedCtc" TEXT,
ADD COLUMN     "noticePeriod" TEXT,
ADD COLUMN     "offPlatformCandidateId" TEXT,
ADD COLUMN     "offPlatformResumeId" TEXT,
ADD COLUMN     "position" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "resumeFileName" TEXT,
ADD COLUMN     "resumeKey" TEXT,
ADD COLUMN     "resumeMimeType" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "AssistedHiringEvent" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actor" "AssistedHiringActor" NOT NULL,
    "actorUserId" TEXT,
    "visibleToEmployer" BOOLEAN NOT NULL DEFAULT false,
    "body" TEXT,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistedHiringEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssistedHiringEvent_requestId_createdAt_idx" ON "AssistedHiringEvent"("requestId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AssistedHiringRequest_reference_key" ON "AssistedHiringRequest"("reference");

-- CreateIndex
CREATE INDEX "AssistedHiringRequest_companyId_createdAt_idx" ON "AssistedHiringRequest"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "AssistedHiringRequest_status_expiresAt_idx" ON "AssistedHiringRequest"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "AssistedHiringMatchedProfile_requestId_deliveredAt_idx" ON "AssistedHiringMatchedProfile"("requestId", "deliveredAt");

-- CreateIndex
CREATE INDEX "AssistedHiringMatchedProfile_candidateUserId_idx" ON "AssistedHiringMatchedProfile"("candidateUserId");

-- AddForeignKey
ALTER TABLE "AssistedHiringRequest" ADD CONSTRAINT "AssistedHiringRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistedHiringMatchedProfile" ADD CONSTRAINT "AssistedHiringMatchedProfile_offPlatformCandidateId_fkey" FOREIGN KEY ("offPlatformCandidateId") REFERENCES "OffPlatformCandidate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistedHiringEvent" ADD CONSTRAINT "AssistedHiringEvent_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "AssistedHiringRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistedHiringEvent" ADD CONSTRAINT "AssistedHiringEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ── Backfill ──────────────────────────────────────────────────────────

-- The company each request serves: its buyer's company
UPDATE "AssistedHiringRequest" r
SET "companyId" = c."id"
FROM "CompanyProfile" c
WHERE c."userId" = r."employerId" AND r."companyId" IS NULL;

-- References in the order the requests came in
WITH numbered AS (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "createdAt", "id") AS n
  FROM "AssistedHiringRequest"
  WHERE "reference" IS NULL
)
UPDATE "AssistedHiringRequest" r
SET "reference" = 'AH-' || LPAD(numbered.n::text, 6, '0')
FROM numbered
WHERE numbered."id" = r."id";

-- A delivered request's profiles went out in its one delivery
UPDATE "AssistedHiringRequest" SET "deliveryCount" = 1 WHERE "deliveredAt" IS NOT NULL;
UPDATE "AssistedHiringMatchedProfile" p
SET "deliveredAt" = r."deliveredAt", "deliveryBatch" = 1
FROM "AssistedHiringRequest" r
WHERE r."id" = p."requestId" AND r."deliveredAt" IS NOT NULL AND p."createdAt" <= r."deliveredAt";

-- Shortlist order as the profiles were added
WITH ordered AS (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "requestId" ORDER BY "createdAt", "id") - 1 AS n
  FROM "AssistedHiringMatchedProfile"
)
UPDATE "AssistedHiringMatchedProfile" p SET "position" = ordered.n FROM ordered WHERE ordered."id" = p."id";

-- A brief that is no longer the placeholder was filled in
UPDATE "AssistedHiringRequest"
SET "requirementSubmittedAt" = "updatedAt"
WHERE "requirementSubmittedAt" IS NULL AND "roleTitle" <> 'To be discussed on call';

-- Closed requests: their last change is when they closed
UPDATE "AssistedHiringRequest" SET "completedAt" = "updatedAt" WHERE "status" = 'COMPLETED' AND "completedAt" IS NULL;
UPDATE "AssistedHiringRequest" SET "cancelledAt" = "updatedAt" WHERE "status" = 'CANCELLED' AND "cancelledAt" IS NULL;
