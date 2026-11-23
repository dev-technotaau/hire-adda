-- Standard's and Premium's CV unlocks name Find Candidates too (22 Nov 2026).
--
-- Find Candidates now lists the candidates who match each live job for a
-- job-posting plan without the CV database (frontend JobMatchesFinder), so the
-- unlocks are spent there as well as on each job's page. seed-plans.ts says
-- the same for fresh databases.
--
-- Only the seeded description is replaced; one staff wrote is kept. Data
-- only, so live code is unaffected, and safe to run again (a second run finds
-- no seeded text left). Plan cards read PlanFeature (catalogue cached 5 min).

UPDATE "PlanFeature" AS f
SET "description" = 'Unlock the contact details of candidates who match your live jobs, on each job''s page or in Find Candidates: 1 CV unlock each. Searching the whole CV database is part of the CV Database plans.'
FROM "Plan" AS p
WHERE p."id" = f."planId"
  AND p."code" IN ('EMP_STANDARD', 'EMP_PREMIUM')
  AND f."key" = 'feature.cv_unlock'
  AND f."description" = 'Unlock the contact details of candidates who match your live jobs, on each job''s page: 1 CV unlock each. Searching the whole CV database is part of the CV Database plans.';
