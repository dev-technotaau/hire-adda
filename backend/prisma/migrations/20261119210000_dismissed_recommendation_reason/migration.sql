-- Why a candidate turned a recommended job down (19 Nov 2026): ROLE,
-- LOCATION, SALARY, COMPANY, SENIORITY or OTHER (matching/signals.ts). Their
-- later recommendations sink jobs like it. Nullable and additive: code from
-- before ignores it, and a dismissal without a reason stays as it was.
ALTER TABLE "DismissedRecommendation" ADD COLUMN "reason" TEXT;
