-- CV Enterprise offers: the plan an offer makes gets CV Enterprise's features.
--
-- An Enterprise offer (quote.service createCustomPlanOffer) makes a hidden
-- plan per company with its CV unlocks and seats as resources. Until
-- 11 Nov 2026 that plan had no features, and entitlements read a plan's
-- features (planGate, the team seat rule), so a company that paid an offer
-- couldn't search the CV database, unlock contacts, add its team or download
-- in bulk. New offers now carry them (enterpriseOfferFeatures); this gives
-- the ones made before the same:
--
--   1. CV Enterprise's features as that plan stands, except unlimited
--      unlocks: an offer sells a number of them (its CV_UNLOCK resource);
--   2. that number as the countable `feature.cv_unlock`, for the plan card.
--
-- Only offer plans with no features at all are touched (one that staff gave
-- features by hand is left alone). Entitlements resolve features live from
-- PlanFeature, so companies holding these plans get them at once. Data only,
-- idempotent on (planId, key); a no-op where there are no such plans or no
-- CV Enterprise plan.

WITH targets AS (
  SELECT p."id"
  FROM "Plan" p
  WHERE p."category" = 'EMPLOYER_CV_ENTERPRISE_CUSTOM'
    AND p."isCustom" = true
    AND p."code" <> 'CVDB_ENTERPRISE'
    AND NOT EXISTS (SELECT 1 FROM "PlanFeature" x WHERE x."planId" = p."id")
),
template AS (
  SELECT f.*
  FROM "PlanFeature" f
  JOIN "Plan" t ON t."id" = f."planId"
  WHERE t."code" = 'CVDB_ENTERPRISE'
    AND f."key" NOT IN ('feature.cv_unlock_unlimited', 'feature.cv_unlock')
)
INSERT INTO "PlanFeature" ("id", "planId", "key", "label", "kind", "countableLimit", "enumValue", "textValue", "included", "displayOrder", "description")
SELECT gen_random_uuid()::text, tg."id", tm."key", tm."label", tm."kind", tm."countableLimit",
       tm."enumValue", tm."textValue", tm."included", tm."displayOrder", tm."description"
FROM targets tg
CROSS JOIN template tm
UNION ALL
SELECT gen_random_uuid()::text, tg."id", 'feature.cv_unlock', 'Access to ' || r."quantity" || ' Database CVs',
       'COUNTABLE'::"PlanFeatureKind", r."quantity", NULL, NULL, true, 10, NULL
FROM targets tg
JOIN "PlanResource" r ON r."planId" = tg."id" AND r."unit" = 'CV_UNLOCK'
ON CONFLICT ("planId", "key") DO NOTHING;
