-- When a job's employer was told a candidate fits it (20 Nov 2026,
-- jobs/employer-match-alerts.ts): a new or updated profile that fits one of
-- an employer's live jobs is told to the employer once, in a daily digest.
-- Nullable and additive: code from before ignores it, and rows from before
-- (null) were never told to an employer that way.
ALTER TABLE "JobCandidateMatch" ADD COLUMN "employerNotifiedAt" TIMESTAMP(3);

CREATE INDEX "JobCandidateMatch_employerNotifiedAt_idx" ON "JobCandidateMatch"("employerNotifiedAt");
