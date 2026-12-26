-- Every website the crawler has contacted (26 Dec 2026)
--
-- A website never contacted before counts toward the day's limit on new ones
-- (backend/src/ingest/limits.ts; docs/external-jobs-porting/PLAN.md section 6):
-- on 19 Nov 2026 the engine contacted about 10,000 in a day, and the server was
-- suspended for it. One row a website, for good.
--
-- The ingest worker fills in the websites contacted before now, once, when it
-- starts (backend/src/ingest/known-websites.ts).
--
-- The code live during the rollout doesn't read it. Running this again changes
-- nothing.

CREATE TABLE IF NOT EXISTS "IngestWebsite" (
    "site" TEXT NOT NULL,
    "firstAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "day" TEXT,
    "purpose" TEXT,

    CONSTRAINT "IngestWebsite_pkey" PRIMARY KEY ("site")
);
CREATE INDEX IF NOT EXISTS "IngestWebsite_day_idx" ON "IngestWebsite"("day");
