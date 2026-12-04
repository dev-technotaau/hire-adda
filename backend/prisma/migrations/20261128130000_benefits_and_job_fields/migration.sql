-- Benefits, amenities and the missing job fields (28 Nov 2026;
-- docs/benefits-and-job-fields/PLAN.md): what a company and a job offer, from
-- the benefits catalogue (backend/src/services/benefits-catalog.ts); the job's
-- Role, Job Summary, Key Technical Skills and Preferred Skills in words; and
-- the benefits that matter to a candidate. Additive and re-runnable: every
-- column is new and optional, nothing existing changes.

ALTER TABLE "JobPost" ADD COLUMN IF NOT EXISTS "role" TEXT;
ALTER TABLE "JobPost" ADD COLUMN IF NOT EXISTS "summary" TEXT;
ALTER TABLE "JobPost" ADD COLUMN IF NOT EXISTS "keyTechnicalSkills" TEXT;
ALTER TABLE "JobPost" ADD COLUMN IF NOT EXISTS "preferredSkillsText" TEXT;
ALTER TABLE "JobPost" ADD COLUMN IF NOT EXISTS "benefitItems" JSONB;

ALTER TABLE "CompanyProfile" ADD COLUMN IF NOT EXISTS "benefitItems" JSONB;

ALTER TABLE "CandidateProfile" ADD COLUMN IF NOT EXISTS "preferredBenefits" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- ─── Search sync: a company's offer is on its jobs' documents ─────────────
-- Same function as 20261022120000_external_jobs, with "benefitItems",
-- "benefits" and "structuredPerks" added to the columns whose change re-notes
-- the company's open jobs: a job's document carries the company's benefit
-- keys where the job shows them (JOB_COMPANY_SELECT in
-- backend/src/services/search.service.ts). CREATE OR REPLACE: re-runnable.
CREATE OR REPLACE FUNCTION search_sync_company() RETURNS trigger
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
      OLD."isVerified", OLD."claimStatus", OLD."benefitItems", OLD."benefits",
      OLD."structuredPerks")
     IS DISTINCT FROM
     (NEW."companyName", NEW."logo", NEW."industry", NEW."companyType", NEW."companySize",
      NEW."isVerified", NEW."claimStatus", NEW."benefitItems", NEW."benefits",
      NEW."structuredPerks")
  THEN
    PERFORM search_sync_note('job', ARRAY(
      SELECT j."id" FROM "JobPost" j WHERE j."companyId" = NEW."id" AND j."status" = 'OPEN'
    ));
  END IF;
  RETURN NULL;
END
$$;
