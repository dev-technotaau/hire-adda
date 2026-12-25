-- A longer option of a plan: Candidate Premium for 3 months (23 Dec 2026)
--
-- 1. "PlanTerm": the same plan and benefits for more months, at its own price.
--    Its credits are given "months" times over and its validity is its own
--    (services/plan-terms.ts, entitlement.service). It isn't another plan: a
--    card shows it beside the plan's own price.
-- 2. "Order"."termMonths": the option an order bought; empty for the plan's
--    own length, as every order so far. The order's planSnapshot keeps the
--    price and days it was sold at.
-- 3. Candidate Premium gets its 3 months: ₹499 with GST, 90 days (three of its
--    30 days cost ₹597). Staff change or switch it off in the plan editor. A
--    no-op where the plan doesn't exist, and it never overwrites theirs.
--
-- The code live during the rollout reads and writes neither. Running this
-- again changes nothing.

-- 1.
CREATE TABLE IF NOT EXISTS "PlanTerm" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "months" INTEGER NOT NULL,
    "validityDays" INTEGER NOT NULL,
    "pricePaise" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanTerm_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PlanTerm_planId_months_key" ON "PlanTerm"("planId", "months");
ALTER TABLE "PlanTerm" DROP CONSTRAINT IF EXISTS "PlanTerm_planId_fkey";
ALTER TABLE "PlanTerm" ADD CONSTRAINT "PlanTerm_planId_fkey"
  FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 2.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "termMonths" INTEGER;

-- 3.
INSERT INTO "PlanTerm" ("id", "planId", "months", "validityDays", "pricePaise", "updatedAt")
SELECT gen_random_uuid()::text, p."id", 3, 90, 49900, CURRENT_TIMESTAMP
FROM "Plan" p
WHERE p."code" = 'CAND_PREMIUM'
ON CONFLICT ("planId", "months") DO NOTHING;
