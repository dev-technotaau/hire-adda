-- Each resume version keeps its own PDF (26 Nov 2026). Before, every PDF
-- replaced the candidate's one generated resume, so making a PDF of any
-- version changed what employers got when the profile resume was the
-- generated one. "generatedHash" is what that PDF printed
-- (resume-builder.service resumeFingerprint): a different one now means the
-- PDF is out of date.
--
-- Backward compatible (two nullable columns) and re-runnable.
ALTER TABLE "ResumeDesign" ADD COLUMN IF NOT EXISTS "generatedUrl" TEXT;
ALTER TABLE "ResumeDesign" ADD COLUMN IF NOT EXISTS "generatedHash" VARCHAR(64);

-- The generated resume a candidate has now belongs to the version that made
-- it last (the latest "lastGeneratedAt"). Its fingerprint is unknown (null):
-- it shows no "out of date" until it is made again. A version that already
-- has a PDF, or a link another version already holds, is left alone, so a
-- second run changes nothing.
UPDATE "ResumeDesign" AS d
SET "generatedUrl" = pick."url"
FROM (
  SELECT DISTINCT ON (rd."userId") rd."id", cp."generatedResumeUrl" AS "url"
  FROM "ResumeDesign" rd
  JOIN "CandidateProfile" cp ON cp."userId" = rd."userId"
  WHERE cp."generatedResumeUrl" IS NOT NULL
    AND rd."lastGeneratedAt" IS NOT NULL
  ORDER BY rd."userId", rd."lastGeneratedAt" DESC, rd."id"
) AS pick
WHERE d."id" = pick."id"
  AND d."generatedUrl" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "ResumeDesign" x
    WHERE x."userId" = d."userId" AND x."generatedUrl" = pick."url"
  );
