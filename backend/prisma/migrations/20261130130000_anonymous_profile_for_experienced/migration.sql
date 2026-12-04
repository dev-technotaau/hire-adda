-- Candidate Premium: the anonymous profile is for experienced candidates
-- (30 Nov 2026; docs/candidate-career-stage/STAGE-FEATURES.md EP4)
--
-- A fresher can't turn it on, so Premium's feature list says who it's for.
-- Only the wording changes: the feature's key, who holds it and the price
-- stay the same. Whoever has it on keeps it.
--
-- Only the wording migration 20261127160000 wrote is replaced, and the label
-- and the description separately, so either one edited by hand since stays
-- as it is. Running this again changes nothing.
UPDATE "PlanFeature"
SET "label" = 'Anonymous profile for experienced candidates'
WHERE "key" = 'feature.candidate_anonymous_profile'
  AND "label" = 'Anonymous profile'
  AND "planId" IN (SELECT "id" FROM "Plan" WHERE "code" = 'CAND_PREMIUM');

UPDATE "PlanFeature"
SET "description" = 'For experienced candidates: employers see your experience and skills but not your name, photo, current company or contact details until you accept their request to connect. Employers you applied to see you as before.'
WHERE "key" = 'feature.candidate_anonymous_profile'
  AND "description" = 'Employers see your experience and skills but not your name, photo, current company or contact details until you accept their request to connect. Employers you applied to see you as before.'
  AND "planId" IN (SELECT "id" FROM "Plan" WHERE "code" = 'CAND_PREMIUM');
