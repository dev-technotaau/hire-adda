-- The audit trail's database lock (backend/src/audit/db-lock.ts, 6 Nov 2026)
--
-- Entries are written, never changed or deleted. These triggers refuse, from
-- any session, an UPDATE that changes an entry's facts, any DELETE and any
-- TRUNCATE, except:
--   * the upkeep columns: the last check's result ("integrity",
--     "integrityCheckedAt"), "isArchived", and the columns filled once
--     ("actorId", "category", "severity", "retention", "actorType",
--     "chainSeq", "chainHash") from empty;
--   * the seal made once, or once more with the key over one made without it;
--   * "performedBy" cleared: its foreign key does that when an account is deleted;
--   * the archiver (deleting what is archived past its time, pseudonymising a
--     deleted account's data): a session that sets hireadda.audit_archiver = 'on'.
-- It stops mistakes; the app keeps its one database login (the owner), and a
-- deliberate change is caught by the seals and the chain instead.
-- Additive: no column or row changes, and the code live before this deploy
-- never updates or deletes entries except the upkeep columns above.

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN "originalSeal" TEXT;

-- CreateTable
CREATE TABLE "AuditChainTombstone" (
    "seq" BIGINT NOT NULL,
    "entryId" TEXT NOT NULL,
    "chainHash" TEXT NOT NULL,
    "archiveId" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditChainTombstone_pkey" PRIMARY KEY ("seq")
);

-- CreateIndex
CREATE INDEX "AuditChainTombstone_archiveId_idx" ON "AuditChainTombstone"("archiveId");

CREATE OR REPLACE FUNCTION audit_log_is_archiver() RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  -- A session that says it is the archiver (backend/src/audit/db-lock.ts asArchiver)
  RETURN coalesce(current_setting('hireadda.audit_archiver', true), '') = 'on';
END
$$;

CREATE OR REPLACE FUNCTION audit_log_guard_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF audit_log_is_archiver() THEN
    RETURN NEW;
  END IF;

  -- The facts never change
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."action" IS DISTINCT FROM OLD."action"
     OR NEW."entity" IS DISTINCT FROM OLD."entity"
     OR NEW."entityId" IS DISTINCT FROM OLD."entityId"
     OR NEW."details" IS DISTINCT FROM OLD."details"
     OR NEW."ipAddress" IS DISTINCT FROM OLD."ipAddress"
     OR NEW."userAgent" IS DISTINCT FROM OLD."userAgent"
     OR NEW."checksum" IS DISTINCT FROM OLD."checksum"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
     OR NEW."outcome" IS DISTINCT FROM OLD."outcome"
     OR NEW."actorRole" IS DISTINCT FROM OLD."actorRole"
     OR NEW."reason" IS DISTINCT FROM OLD."reason"
     OR NEW."changes" IS DISTINCT FROM OLD."changes"
     OR NEW."requestId" IS DISTINCT FROM OLD."requestId"
     OR NEW."sessionId" IS DISTINCT FROM OLD."sessionId"
     OR NEW."source" IS DISTINCT FROM OLD."source"
     OR NEW."country" IS DISTINCT FROM OLD."country"
     OR NEW."city" IS DISTINCT FROM OLD."city"
     OR NEW."pseudonymisedAt" IS DISTINCT FROM OLD."pseudonymisedAt"
     OR NEW."originalSeal" IS DISTINCT FROM OLD."originalSeal"
     OR NEW."restoredFrom" IS DISTINCT FROM OLD."restoredFrom"
     OR NEW."subjectId" IS DISTINCT FROM OLD."subjectId"
  THEN
    RAISE EXCEPTION 'Audit entries cannot be changed (entry %)', OLD."id"
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Only cleared, as the account's deletion does
  IF NEW."performedBy" IS DISTINCT FROM OLD."performedBy" AND NEW."performedBy" IS NOT NULL THEN
    RAISE EXCEPTION 'An audit entry''s person cannot be changed (entry %)', OLD."id"
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Filled once, from empty
  IF (OLD."actorId" IS NOT NULL AND NEW."actorId" IS DISTINCT FROM OLD."actorId")
     OR (OLD."category" IS NOT NULL AND NEW."category" IS DISTINCT FROM OLD."category")
     OR (OLD."severity" IS NOT NULL AND NEW."severity" IS DISTINCT FROM OLD."severity")
     OR (OLD."retention" IS NOT NULL AND NEW."retention" IS DISTINCT FROM OLD."retention")
     OR (OLD."actorType" IS NOT NULL AND NEW."actorType" IS DISTINCT FROM OLD."actorType")
     OR (OLD."chainSeq" IS NOT NULL AND NEW."chainSeq" IS DISTINCT FROM OLD."chainSeq")
     OR (OLD."chainHash" IS NOT NULL AND NEW."chainHash" IS DISTINCT FROM OLD."chainHash")
  THEN
    RAISE EXCEPTION 'An audit entry''s recorded facts cannot be changed (entry %)', OLD."id"
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- The seal: made once, or again with the key over one made without it
  IF NEW."seal" IS DISTINCT FROM OLD."seal" THEN
    IF NEW."seal" IS NULL OR (OLD."seal" IS NOT NULL AND OLD."seal" NOT LIKE 's1:%') THEN
      RAISE EXCEPTION 'An audit entry''s seal cannot be changed (entry %)', OLD."id"
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  ELSIF NEW."sealedAt" IS DISTINCT FROM OLD."sealedAt" THEN
    RAISE EXCEPTION 'An audit entry''s seal time cannot be changed (entry %)', OLD."id"
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION audit_log_guard_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF audit_log_is_archiver() THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Audit entries cannot be deleted (entry %)', OLD."id"
    USING ERRCODE = 'insufficient_privilege';
END
$$;

CREATE OR REPLACE FUNCTION audit_log_guard_truncate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF audit_log_is_archiver() THEN
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'The audit trail cannot be truncated'
    USING ERRCODE = 'insufficient_privilege';
END
$$;

DROP TRIGGER IF EXISTS audit_log_guard_update ON "AuditLog";
CREATE TRIGGER audit_log_guard_update
  BEFORE UPDATE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_guard_update();

DROP TRIGGER IF EXISTS audit_log_guard_delete ON "AuditLog";
CREATE TRIGGER audit_log_guard_delete
  BEFORE DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_guard_delete();

DROP TRIGGER IF EXISTS audit_log_guard_truncate ON "AuditLog";
CREATE TRIGGER audit_log_guard_truncate
  BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_guard_truncate();

-- CreateIndex: the alerts and streaming walk entries in the order they were written
CREATE INDEX "AuditLog_sealedAt_idx" ON "AuditLog"("sealedAt");
