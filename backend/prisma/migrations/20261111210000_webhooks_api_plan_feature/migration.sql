-- Webhooks & API as a plan feature, and CV Enterprise's seats named as teams.
--
-- Webhooks and API keys were open to any paid employer plan, and no plan card
-- or order page said so. Since 11 Nov 2026 they come with the plans that
-- include `feature.webhooks_api` (services/webhooks/plan.ts): the paid job
-- posting and CV database plans. Assisted Hiring, Vendor Connect, the free
-- job post and Candidate Premium don't include it.
--
--   1. `feature.webhooks_api` ("Webhooks & API") on Standard, Premium,
--      CV Lite, CV Pro and CV Enterprise, and on every Enterprise offer's plan
--      (new offers copy CV Enterprise's features: quote.service
--      enterpriseOfferFeatures).
--   2. CV Enterprise's `feature.multi_seat` reads "Team accounts with roles &
--      permissions" instead of "Multiple User Access", where it still carries
--      the seeded label (one staff changed is left alone). An offer's says how
--      many people its seats are for; an offer of one seat is a single-user
--      plan, as new offers are.
--
-- seed-plans.ts carries the same rows for fresh databases. Entitlements read
-- features live from PlanFeature, so plans already held change at once. Data
-- only; idempotent.

-- 1. Webhooks & API
INSERT INTO "PlanFeature" ("id", "planId", "key", "label", "description", "kind", "included", "displayOrder")
SELECT gen_random_uuid()::text, p."id", 'feature.webhooks_api', 'Webhooks & API',
       'Send hiring events to your own systems and read your jobs and applications through the API.',
       'BOOLEAN'::"PlanFeatureKind", true,
       CASE p."code"
         WHEN 'EMP_STANDARD' THEN 80
         WHEN 'EMP_PREMIUM' THEN 90
         WHEN 'CVDB_LITE' THEN 45
         WHEN 'CVDB_PRO' THEN 55
         ELSE 45
       END
FROM "Plan" p
WHERE p."code" IN ('EMP_STANDARD', 'EMP_PREMIUM', 'CVDB_LITE', 'CVDB_PRO', 'CVDB_ENTERPRISE')
   OR (p."category" = 'EMPLOYER_CV_ENTERPRISE_CUSTOM' AND p."isCustom" = true)
ON CONFLICT ("planId", "key") DO NOTHING;

-- 2a. CV Enterprise: its seats are team accounts
UPDATE "PlanFeature" f
SET "label" = 'Team accounts with roles & permissions'
FROM "Plan" p
WHERE f."planId" = p."id"
  AND p."code" = 'CVDB_ENTERPRISE'
  AND f."key" = 'feature.multi_seat'
  AND f."label" = 'Multiple User Access';

-- 2b. An offer of more than one seat: how many people
UPDATE "PlanFeature" f
SET "label" = 'Team accounts for ' || r."quantity" || ' people, with roles & permissions'
FROM "Plan" p
JOIN "PlanResource" r ON r."planId" = p."id" AND r."unit" = 'SEAT'
WHERE f."planId" = p."id"
  AND p."category" = 'EMPLOYER_CV_ENTERPRISE_CUSTOM'
  AND p."code" <> 'CVDB_ENTERPRISE'
  AND r."quantity" > 1
  AND f."key" = 'feature.multi_seat'
  AND f."label" = 'Multiple User Access';

-- 2c. An offer of one seat: the owner alone
UPDATE "PlanFeature" f
SET "key" = 'feature.single_seat', "label" = 'Single User Access'
FROM "Plan" p
JOIN "PlanResource" r ON r."planId" = p."id" AND r."unit" = 'SEAT'
WHERE f."planId" = p."id"
  AND p."category" = 'EMPLOYER_CV_ENTERPRISE_CUSTOM'
  AND p."code" <> 'CVDB_ENTERPRISE'
  AND r."quantity" <= 1
  AND f."key" = 'feature.multi_seat'
  AND f."label" = 'Multiple User Access'
  AND NOT EXISTS (
    SELECT 1 FROM "PlanFeature" x WHERE x."planId" = p."id" AND x."key" = 'feature.single_seat'
  );
