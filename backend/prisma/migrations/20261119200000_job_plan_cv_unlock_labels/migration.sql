-- Standard and Premium say what their CV unlocks are for (19 Nov 2026).
--
-- The two job-posting plans give CV unlocks (10 and 20) but not the CV
-- database search: the unlocks open the contacts of the candidates who match
-- the company's live jobs, on each job's page. Their plan cards called them
-- "10 Database CV Access" and "Access to 20 Database CVs", which reads as CV
-- database access. This names them as seed-plans.ts now does and adds the
-- line a plan's page shows under the feature.
--
-- Only a label still as seeded is renamed (one staff changed by hand is left
-- alone), and a description staff wrote is kept. Data only, so live code is
-- unaffected; plan cards read PlanFeature (the catalogue is cached 5 minutes).

UPDATE "PlanFeature" AS f
SET "label" = '10 CV Unlocks for Candidates Matching Your Jobs',
    "description" = COALESCE(f."description", 'Unlock the contact details of candidates who match your live jobs, on each job''s page: 1 CV unlock each. Searching the whole CV database is part of the CV Database plans.')
FROM "Plan" AS p
WHERE p."id" = f."planId"
  AND p."code" = 'EMP_STANDARD'
  AND f."key" = 'feature.cv_unlock'
  AND f."label" = '10 Database CV Access';

UPDATE "PlanFeature" AS f
SET "label" = '20 CV Unlocks for Candidates Matching Your Jobs',
    "description" = COALESCE(f."description", 'Unlock the contact details of candidates who match your live jobs, on each job''s page: 1 CV unlock each. Searching the whole CV database is part of the CV Database plans.')
FROM "Plan" AS p
WHERE p."id" = f."planId"
  AND p."code" = 'EMP_PREMIUM'
  AND f."key" = 'feature.cv_unlock'
  AND f."label" = 'Access to 20 Database CVs';
