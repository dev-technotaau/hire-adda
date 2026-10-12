-- JobPost.publishedAt: when the job first went live (its first move to OPEN).
-- Job alerts and search freshness use it instead of createdAt, so a job that
-- was scheduled or saved as a draft counts as new when it's published, not
-- when it was written.
--
-- Added without a default first so existing rows aren't stamped with the
-- migration time: live (or once-live) jobs take their creation time, the best
-- record of when they went live, and drafts stay NULL until published. The
-- default is set afterwards, for new rows; draft and scheduled inserts pass
-- NULL explicitly.

-- AlterTable
ALTER TABLE "JobPost" ADD COLUMN     "publishedAt" TIMESTAMP(3);

-- Backfill
UPDATE "JobPost" SET "publishedAt" = "createdAt" WHERE "status" <> 'DRAFT';

-- AlterTable
ALTER TABLE "JobPost" ALTER COLUMN "publishedAt" SET DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "JobPost_status_publishedAt_idx" ON "JobPost"("status", "publishedAt");
