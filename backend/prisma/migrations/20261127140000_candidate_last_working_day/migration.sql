-- Serving notice, with the last day at the current job (27 Nov 2026;
-- docs/candidate-career-stage/STAGE-FEATURES.md E4). Jobs that accept a
-- notice period count the days left from it. Additive and re-runnable.

ALTER TABLE "CandidateProfile" ADD COLUMN IF NOT EXISTS "lastWorkingDay" TIMESTAMP(3);
