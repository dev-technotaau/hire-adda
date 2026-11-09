-- ─── Jobs from unverified companies are reviewed before going live ─────────
-- (10 Nov 2026, backend/src/services/job-review.service.ts) A company without
-- the Verified badge (GST, or identity for an individual / proprietor) sends
-- its jobs to staff instead of putting them live: the job waits as
-- PENDING_REVIEW and each time it is sent is a JobReview row with the decision.
-- Additive: a new enum value, a new enum and a new table. Jobs already live
-- stay live.

-- CreateEnum
CREATE TYPE "JobReviewDecision" AS ENUM ('APPROVED', 'REJECTED', 'WITHDRAWN');

-- AlterEnum
ALTER TYPE "JobStatus" ADD VALUE 'PENDING_REVIEW';

-- CreateTable
CREATE TABLE "JobReview" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "submittedById" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "liveDays" INTEGER,
    "deadlineDays" INTEGER,
    "creditLedgerId" TEXT,
    "paidDays" INTEGER,
    "decision" "JobReviewDecision",
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "note" TEXT,
    "autoApproved" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "JobReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JobReview_jobId_submittedAt_idx" ON "JobReview"("jobId", "submittedAt");

-- CreateIndex
CREATE INDEX "JobReview_decision_submittedAt_idx" ON "JobReview"("decision", "submittedAt");

-- CreateIndex
CREATE INDEX "JobReview_submittedById_idx" ON "JobReview"("submittedById");

-- CreateIndex
CREATE INDEX "JobReview_decidedById_idx" ON "JobReview"("decidedById");

-- AddForeignKey
ALTER TABLE "JobReview" ADD CONSTRAINT "JobReview_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "JobPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobReview" ADD CONSTRAINT "JobReview_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobReview" ADD CONSTRAINT "JobReview_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

