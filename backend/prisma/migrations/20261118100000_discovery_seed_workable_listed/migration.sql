-- Employers Workable's own India job search listed (connectors/workable.ts):
-- Workable name probes try only these, a guess every 30 seconds.
-- AlterTable
ALTER TABLE "IngestDiscoverySeed" ADD COLUMN     "workableListedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "IngestDiscoverySeed_workableListedAt_idx" ON "IngestDiscoverySeed"("workableListedAt");

-- The first Workable name probes (17 Nov 2026, from 19:35 UTC) marked about
-- 1,250 employers as probed while Workable refused them (HTTP 429, then an open
-- circuit): only about 25 were asked. None of the marks is an answer, so all go.
UPDATE "IngestDiscoverySeed"
SET "probedKinds" = array_remove("probedKinds", 'WORKABLE_FEED')
WHERE 'WORKABLE_FEED' = ANY("probedKinds");
