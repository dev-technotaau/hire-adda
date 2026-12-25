-- Visits to job pages whose visitor records have been cleared (25 Dec 2026)
--
-- "JobPost"."views" added up signed-in openings of a job's page, the company's
-- own and our staff's among them, and never the public page. It is now counted
-- from the visitor records, by the rule of the Analytics pages
-- (backend/src/analytics/job-visits.ts). Those records are kept 180 days and a
-- job can be live longer, so a visit is counted here as its records go.
--
-- Nothing to fill in: the records begin on 16 Nov 2026 and none has been
-- cleared yet. The first count after the release sets every job's number.
--
-- The code live during the rollout doesn't read it. Running this again changes
-- nothing.

CREATE TABLE IF NOT EXISTS "JobPastVisits" (
    "jobId" TEXT NOT NULL,
    "visits" INTEGER NOT NULL,

    CONSTRAINT "JobPastVisits_pkey" PRIMARY KEY ("jobId")
);
ALTER TABLE "JobPastVisits" DROP CONSTRAINT IF EXISTS "JobPastVisits_jobId_fkey";
ALTER TABLE "JobPastVisits" ADD CONSTRAINT "JobPastVisits_jobId_fkey"
  FOREIGN KEY ("jobId") REFERENCES "JobPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
