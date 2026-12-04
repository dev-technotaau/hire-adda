-- Assisted Hiring: candidates by level (30 Nov 2026)
--
-- How many candidates a role gets now depends on its level as well as its
-- vacancies, and both figures are set per level in Settings (Assisted Hiring
-- → Candidates per role). The public plan's card said one rule for every
-- level ("3 per vacancy, at least 5 a role"), which would be wrong for a
-- senior role and for any other Settings. It now says what the number
-- depends on; the quote form shows the number itself.
--
-- Only the wording the last migration wrote is replaced, so a label edited
-- by hand since stays, and running this again changes nothing. Offers
-- already sent have their own plans with their own numbers: left alone.
-- Nothing else changes in the database: the level rules live in the settings
-- JSON, and an offer's link to its quote's roles in "hiringRoles".
UPDATE "PlanFeature"
SET "label" = 'Matched candidates for every role, by its level and vacancies'
WHERE "key" = 'feature.matched_profiles'
  AND "label" = 'Matched candidates for every role: 3 per vacancy, at least 5 a role'
  AND "planId" IN (SELECT "id" FROM "Plan" WHERE "code" = 'ASSIST_HIRING');
