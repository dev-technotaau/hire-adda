-- ============================================================================
-- Splitting "AuditLog" into monthly partitions (when it grows; not before)
-- ============================================================================
--
-- When: the nightly audit job alerts once the table passes about 5 million
-- entries or 5 GB ("Audit table ready to be split by month"). On 6 Nov 2026 it
-- held under 1,000 (about 10 a day), so this is years away; until then one
-- table with its indexes is faster than partitions.
--
-- Why monthly: retention deletes whole months (audit/archive.ts), which on a
-- partition is a DETACH and DROP instead of millions of row deletes, and the
-- history pages read one record's or one person's entries through indexes
-- that partitions keep small.
--
-- What changes for the app: a partitioned table's primary key and unique
-- indexes must include the partition key ("createdAt"). Ship this schema
-- change in the same release, before running the script:
--     model AuditLog {
--       id        String  @default(uuid())
--       ...
--       chainSeq  BigInt?            // no @unique: kept unique by the chain job
--       @@id([id, createdAt])
--       @@index([chainSeq])
--     }
-- (findUnique by id becomes findFirst by id in services/audit.service.ts and
-- audit/query.ts; nothing else reads AuditLog by its key.)
--
-- How: in a maintenance window, as postgres, with the backend scaled to the
-- API replica only (writes keep coming: the copy below catches up, then the
-- swap is one transaction). Take a database backup first (the backup job, or
-- pg_dump of "AuditLog").
-- ============================================================================

\set ON_ERROR_STOP on

-- 1. The partitioned table, the same columns as "AuditLog"
CREATE TABLE "AuditLog_p" (LIKE "AuditLog" INCLUDING DEFAULTS INCLUDING GENERATED)
  PARTITION BY RANGE ("createdAt");
ALTER TABLE "AuditLog_p" ADD PRIMARY KEY (id, "createdAt");

-- 2. One partition per month, from the oldest entry to a year ahead
DO $$
DECLARE
  m date := date_trunc('month', (SELECT min("createdAt") FROM "AuditLog"))::date;
  last date := (date_trunc('month', now()) + interval '13 months')::date;
BEGIN
  WHILE m < last LOOP
    EXECUTE format(
      'CREATE TABLE IF NOT EXISTS %I PARTITION OF "AuditLog_p" FOR VALUES FROM (%L) TO (%L)',
      'AuditLog_' || to_char(m, 'YYYY_MM'), m, (m + interval '1 month')::date
    );
    m := (m + interval '1 month')::date;
  END LOOP;
END
$$;
CREATE TABLE IF NOT EXISTS "AuditLog_default" PARTITION OF "AuditLog_p" DEFAULT;

-- 3. The indexes the app uses (as in prisma/schema.prisma)
CREATE INDEX ON "AuditLog_p" ("performedBy");
CREATE INDEX ON "AuditLog_p" (action);
CREATE INDEX ON "AuditLog_p" (entity);
CREATE INDEX ON "AuditLog_p" ("createdAt");
CREATE INDEX ON "AuditLog_p" (entity, "entityId", "createdAt");
CREATE INDEX ON "AuditLog_p" ("actorId", "createdAt");
CREATE INDEX ON "AuditLog_p" (outcome, "createdAt");
CREATE INDEX ON "AuditLog_p" (category, "createdAt");
CREATE INDEX ON "AuditLog_p" ("actorType", "createdAt");
CREATE INDEX ON "AuditLog_p" ("requestId");
CREATE INDEX ON "AuditLog_p" (integrity);
CREATE INDEX ON "AuditLog_p" ("sealedAt");
CREATE INDEX ON "AuditLog_p" ("chainSeq");
CREATE INDEX ON "AuditLog_p" ("ipAddress", "createdAt");
CREATE INDEX ON "AuditLog_p" ("sessionId");
CREATE INDEX ON "AuditLog_p" ("actorRole", "createdAt");
CREATE INDEX ON "AuditLog_p" (severity, "createdAt");
CREATE INDEX ON "AuditLog_p" (source, "createdAt");
CREATE INDEX ON "AuditLog_p" ("subjectId");

-- 4. Copy, then catch up and swap in one transaction. The archiver flag lets
--    the copy through the lock's triggers (only the triggers on the old table
--    are involved: inserts are never refused).
INSERT INTO "AuditLog_p" SELECT * FROM "AuditLog";

BEGIN;
LOCK TABLE "AuditLog" IN EXCLUSIVE MODE;
INSERT INTO "AuditLog_p"
  SELECT * FROM "AuditLog" a
  WHERE NOT EXISTS (SELECT 1 FROM "AuditLog_p" p WHERE p.id = a.id AND p."createdAt" = a."createdAt");
ALTER TABLE "AuditLog" RENAME TO "AuditLog_unpartitioned";
ALTER TABLE "AuditLog_p" RENAME TO "AuditLog";
-- The person link, as before: cleared when the account is deleted
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_performedBy_fkey"
  FOREIGN KEY ("performedBy") REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE CASCADE;
-- The lock's triggers, on the new table
CREATE TRIGGER audit_log_guard_update BEFORE UPDATE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_guard_update();
CREATE TRIGGER audit_log_guard_delete BEFORE DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_guard_delete();
CREATE TRIGGER audit_log_guard_truncate BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_guard_truncate();
COMMIT;

-- 5. Check the counts match, run the audit page's "Check now" (seals and the
--    chain), then, a week later, drop the old table:
--      SELECT (SELECT count(*) FROM "AuditLog") AS now, (SELECT count(*) FROM "AuditLog_unpartitioned") AS before;
--      DROP TABLE "AuditLog_unpartitioned";
-- 6. Each month's partition for a year ahead: the retention job can create
--    them, or run step 2 again every few months.
