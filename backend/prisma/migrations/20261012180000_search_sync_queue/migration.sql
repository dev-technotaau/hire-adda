-- CreateTable
CREATE TABLE "SearchSyncQueue" (
    "kind" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "seq" BIGSERIAL NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchSyncQueue_pkey" PRIMARY KEY ("kind","entityId")
);

-- CreateIndex
CREATE INDEX "SearchSyncQueue_seq_idx" ON "SearchSyncQueue"("seq");

-- ─── Search sync triggers ─────────────────────────────────────────────────
-- Every insert, update and delete of a row that feeds a search document leaves
-- a note in "SearchSyncQueue", in the same transaction, whoever makes the
-- change: the app, a cascade, a bulk update, a script or a manual SQL session.
-- The backend's worker leader re-reads each noted row and writes or removes
-- its document (backend/src/services/search-sync.ts).
--
-- The column lists below mirror what the documents read from other tables
-- (JOB_COMPANY_SELECT and CANDIDATE_USER_SELECT in
-- backend/src/services/search.service.ts). Keep them in step.

-- Note rows of one kind. A row noted again keeps one note, with a new "seq".
CREATE FUNCTION search_sync_note(p_kind TEXT, p_ids TEXT[]) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO "SearchSyncQueue" ("kind", "entityId")
  SELECT DISTINCT p_kind, id FROM unnest(p_ids) AS id
  ON CONFLICT ("kind", "entityId") DO UPDATE
    SET "seq" = nextval('"SearchSyncQueue_seq_seq"'), "changedAt" = CURRENT_TIMESTAMP;
$$;

-- A row that is its own document (a job, a candidate profile); the kind is the
-- trigger's argument.
CREATE FUNCTION search_sync_row() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM search_sync_note(TG_ARGV[0], ARRAY[OLD."id"]);
  ELSE
    PERFORM search_sync_note(TG_ARGV[0], ARRAY[NEW."id"]);
  END IF;
  RETURN NULL;
END
$$;

-- A company: its own document, plus the open jobs whose documents show its
-- name, logo, industry, type, size and verified badge.
CREATE FUNCTION search_sync_company() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Its jobs are deleted with it (cascade) and note themselves.
    PERFORM search_sync_note('employer', ARRAY[OLD."id"]);
    RETURN NULL;
  END IF;
  PERFORM search_sync_note('employer', ARRAY[NEW."id"]);
  IF TG_OP = 'UPDATE' AND
     (OLD."companyName", OLD."logo", OLD."industry", OLD."companyType", OLD."companySize",
      OLD."isVerified")
     IS DISTINCT FROM
     (NEW."companyName", NEW."logo", NEW."industry", NEW."companyType", NEW."companySize",
      NEW."isVerified")
  THEN
    PERFORM search_sync_note('job', ARRAY(
      SELECT j."id" FROM "JobPost" j WHERE j."companyId" = NEW."id" AND j."status" = 'OPEN'
    ));
  END IF;
  RETURN NULL;
END
$$;

-- A user: the candidate profile whose document shows their name, contact
-- details and verification. Not lastActiveAt, which changes every few minutes
-- while someone is online.
CREATE FUNCTION search_sync_user() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM search_sync_note('candidate', ARRAY(
    SELECT c."id" FROM "CandidateProfile" c WHERE c."userId" = NEW."id"
  ));
  RETURN NULL;
END
$$;

CREATE TRIGGER "JobPost_search_sync"
AFTER INSERT OR DELETE ON "JobPost"
FOR EACH ROW EXECUTE FUNCTION search_sync_row('job');

-- The view counter and the update stamp alone don't change the document.
CREATE TRIGGER "JobPost_search_sync_update"
AFTER UPDATE ON "JobPost"
FOR EACH ROW
WHEN ((to_jsonb(OLD) - ARRAY['views', 'updatedAt']) IS DISTINCT FROM
      (to_jsonb(NEW) - ARRAY['views', 'updatedAt']))
EXECUTE FUNCTION search_sync_row('job');

CREATE TRIGGER "CandidateProfile_search_sync"
AFTER INSERT OR DELETE ON "CandidateProfile"
FOR EACH ROW EXECUTE FUNCTION search_sync_row('candidate');

CREATE TRIGGER "CandidateProfile_search_sync_update"
AFTER UPDATE ON "CandidateProfile"
FOR EACH ROW
WHEN ((to_jsonb(OLD) - 'updatedAt') IS DISTINCT FROM (to_jsonb(NEW) - 'updatedAt'))
EXECUTE FUNCTION search_sync_row('candidate');

CREATE TRIGGER "CompanyProfile_search_sync"
AFTER INSERT OR DELETE ON "CompanyProfile"
FOR EACH ROW EXECUTE FUNCTION search_sync_company();

CREATE TRIGGER "CompanyProfile_search_sync_update"
AFTER UPDATE ON "CompanyProfile"
FOR EACH ROW
WHEN ((to_jsonb(OLD) - 'updatedAt') IS DISTINCT FROM (to_jsonb(NEW) - 'updatedAt'))
EXECUTE FUNCTION search_sync_company();

CREATE TRIGGER "User_search_sync_update"
AFTER UPDATE ON "User"
FOR EACH ROW
WHEN ((OLD."firstName", OLD."lastName", OLD."email", OLD."isEmailVerified",
       OLD."isMobileVerified", OLD."isWhatsappVerified", OLD."mobileNumber",
       OLD."whatsappNumber")
      IS DISTINCT FROM
      (NEW."firstName", NEW."lastName", NEW."email", NEW."isEmailVerified",
       NEW."isMobileVerified", NEW."isWhatsappVerified", NEW."mobileNumber",
       NEW."whatsappNumber"))
EXECUTE FUNCTION search_sync_user();
