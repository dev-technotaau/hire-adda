-- What imported jobs' descriptions say about who may apply (27 Nov 2026;
-- docs/candidate-career-stage/STAGE-FEATURES.md §5). Degrees, branches and
-- notice periods go into the columns jobs already have; this adds the years
-- of passing a job is open to and the pay read from a description (rupees a
-- year, never shown as the job's salary). Additive: every statement can run
-- again, and the new columns are empty until the engine reads its jobs.

ALTER TABLE "JobPost" ADD COLUMN IF NOT EXISTS "eligibleBatches" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE "JobPost" ADD COLUMN IF NOT EXISTS "descriptionPayMin" INTEGER;
ALTER TABLE "JobPost" ADD COLUMN IF NOT EXISTS "descriptionPayMax" INTEGER;
