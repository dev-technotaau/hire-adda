-- ─── A job's paid period ───────────────────────────────────────────────────
-- (9 Nov 2026, backend/src/services/job-credit.ts) Only posting a job used to
-- take a job credit. Reopening a closed or expired job, publishing a copy or
-- scheduling one went live for free, so one paid job could be reused forever.
-- A job now keeps when its credit was spent and until when it pays for; going
-- live outside that uses a new credit. It also keeps the application limit it
-- was paid with, so the limit holds after the plan lapses.

-- AlterTable
ALTER TABLE "JobPost" ADD COLUMN     "applicationCap" INTEGER,
ADD COLUMN     "jobCreditAt" TIMESTAMP(3),
ADD COLUMN     "paidUntil" TIMESTAMP(3);

-- Jobs from before this are paid for until their current expiry (null: none):
-- every job that has been live, was charged when posted, or is waiting on a
-- scheduled publish. A copy never put live and never charged stays unpaid, so
-- putting it live uses a credit. External jobs (the jobs engine) use no credits.
UPDATE "JobPost" j
SET "jobCreditAt" = j."createdAt",
    "paidUntil" = j."expiresAt"
WHERE j."origin" = 'NATIVE'
  AND (
    j."publishedAt" IS NOT NULL
    OR j."scheduledPublishAt" IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM "ResourceLedger" l
      WHERE l."refType" = 'JOB_POST' AND l."refId" = j."id"
    )
  );
