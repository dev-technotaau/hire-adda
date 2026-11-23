-- CV Enterprise search results, set per offer (22 Nov 2026).
--
-- The super-admin now sets each offer's search results when making it: a
-- number (a SEARCH_RESULT pool, spent per new candidate seen, as on CV Lite
-- and Pro) or unlimited (quote.service enterpriseOfferFeatures).
--
-- 1. CustomPlanOffer keeps the number; null is unlimited, which every offer
--    before this sold, so existing rows need nothing. Nullable and unread by
--    the live code, so the deploy is safe in either order.
-- 2. The public CV Enterprise card stops promising unlimited search: its line
--    reads "Custom Search Quota". The key stays feature.search_unlimited, so
--    the plan granted as it is (super-admin "Grant plan") still searches
--    unmetered; seed-plans.ts says the same for fresh databases. Only the
--    seeded label is replaced.
--
-- Safe to run again: the column is added only when missing, and a second run
-- finds no seeded label left. Plan cards read PlanFeature (catalogue cached
-- 5 min).

ALTER TABLE "CustomPlanOffer" ADD COLUMN IF NOT EXISTS "searchResults" INTEGER;

UPDATE "PlanFeature" AS f
SET "label" = 'Custom Search Quota'
FROM "Plan" AS p
WHERE p."id" = f."planId"
  AND p."code" = 'CVDB_ENTERPRISE'
  AND f."key" = 'feature.search_unlimited'
  AND f."label" = 'Unlimited Search Results';
