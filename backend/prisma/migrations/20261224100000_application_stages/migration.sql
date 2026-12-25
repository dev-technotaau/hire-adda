-- Every stage an application has been at, and when (24 Dec 2026)
--
-- An application kept only its stage of the moment and four dates. Someone
-- shortlisted and then turned down looked as if they had been turned down
-- unseen, and how long each stage took couldn't be told: the analytics of
-- candidates, employers and staff were wrong or empty because of it.
--
-- "ApplicationStage" gets a row whenever an application is made or its stage
-- changes, from a trigger: seven places in the code change the stage, and none
-- can forget it. Rows go with their application.
--
-- Older applications get what is known of them: when they were made, the dates
-- they carry, and their stage of today at their last change.
--
-- The code live during the rollout doesn't read it. Running this again changes
-- nothing.

CREATE TABLE IF NOT EXISTS "ApplicationStage" (
    "id" BIGSERIAL NOT NULL,
    "applicationId" TEXT NOT NULL,
    "status" "ApplicationStatus" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApplicationStage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ApplicationStage_applicationId_at_idx"
  ON "ApplicationStage"("applicationId", "at");
CREATE INDEX IF NOT EXISTS "ApplicationStage_at_idx" ON "ApplicationStage"("at");
ALTER TABLE "ApplicationStage" DROP CONSTRAINT IF EXISTS "ApplicationStage_applicationId_fkey";
ALTER TABLE "ApplicationStage" ADD CONSTRAINT "ApplicationStage_applicationId_fkey"
  FOREIGN KEY ("applicationId") REFERENCES "JobApplication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- What is known of the applications made before this
INSERT INTO "ApplicationStage" ("applicationId", "status", "at")
SELECT k."id", k."status", k."at"
FROM (
  -- Made by the candidate, or by the employer from the CV database
  SELECT a."id",
         (CASE a."source"
            WHEN 'EMPLOYER_SHORTLISTED' THEN 'SHORTLISTED'
            WHEN 'EMPLOYER_SELECTED' THEN 'SELECTED'
            ELSE 'APPLIED'
          END)::"ApplicationStatus" AS "status",
         a."appliedAt" AS "at"
  FROM "JobApplication" a
  UNION ALL
  SELECT a."id", 'VIEWED'::"ApplicationStatus", a."viewedAt"
  FROM "JobApplication" a WHERE a."viewedAt" IS NOT NULL
  UNION ALL
  SELECT a."id", 'SELECTED'::"ApplicationStatus", a."selectedAt"
  FROM "JobApplication" a
  WHERE a."selectedAt" IS NOT NULL AND a."source" IS DISTINCT FROM 'EMPLOYER_SELECTED'
  UNION ALL
  SELECT a."id", 'OFFERED'::"ApplicationStatus", a."offeredAt"
  FROM "JobApplication" a WHERE a."offeredAt" IS NOT NULL
  UNION ALL
  SELECT a."id", 'HIRED'::"ApplicationStatus", a."hiredAt"
  FROM "JobApplication" a WHERE a."hiredAt" IS NOT NULL
  UNION ALL
  -- Where it stands today, when none of the dates above says so
  SELECT a."id", a."status", a."updatedAt"
  FROM "JobApplication" a
  WHERE a."status" <> 'APPLIED'
    AND NOT (a."status" = 'VIEWED' AND a."viewedAt" IS NOT NULL)
    AND NOT (a."status" = 'SHORTLISTED' AND a."source" IS NOT DISTINCT FROM 'EMPLOYER_SHORTLISTED')
    AND NOT (a."status" = 'SELECTED' AND a."selectedAt" IS NOT NULL)
    AND NOT (a."status" = 'OFFERED' AND a."offeredAt" IS NOT NULL)
    AND NOT (a."status" = 'HIRED' AND a."hiredAt" IS NOT NULL)
) k
WHERE NOT EXISTS (SELECT 1 FROM "ApplicationStage" s WHERE s."applicationId" = k."id");

-- From now on
CREATE OR REPLACE FUNCTION application_stage_note() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "ApplicationStage" ("applicationId", "status", "at")
  VALUES (NEW."id", NEW."status", (NOW() AT TIME ZONE 'UTC'));
  RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS "JobApplication_stage" ON "JobApplication";
CREATE TRIGGER "JobApplication_stage"
AFTER INSERT ON "JobApplication"
FOR EACH ROW EXECUTE FUNCTION application_stage_note();

DROP TRIGGER IF EXISTS "JobApplication_stage_update" ON "JobApplication";
CREATE TRIGGER "JobApplication_stage_update"
AFTER UPDATE ON "JobApplication"
FOR EACH ROW
WHEN (OLD."status" IS DISTINCT FROM NEW."status")
EXECUTE FUNCTION application_stage_note();
