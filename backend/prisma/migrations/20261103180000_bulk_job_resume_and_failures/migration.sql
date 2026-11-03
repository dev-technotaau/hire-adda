-- A warehouse bulk job's progress (ingest/warehouse/bulk.ts): the last record done, so a job
-- whose worker stopped part way carries on after it, and the records it couldn't apply to, with
-- the reason. Nullable: nothing to backfill, and the code live during the rollout doesn't read them.
ALTER TABLE "IngestBulkJob" ADD COLUMN     "cursor" TEXT,
ADD COLUMN     "failures" JSONB;
