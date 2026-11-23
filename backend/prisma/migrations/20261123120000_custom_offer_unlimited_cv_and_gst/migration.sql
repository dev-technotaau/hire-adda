-- CV Enterprise custom offers (23 Nov 2026): unlimited CV unlocks, and a price
-- that includes GST (as before) or has GST added on top. Additive with
-- defaults that keep every existing offer as it was; re-runnable.

ALTER TABLE "CustomPlanOffer" ADD COLUMN IF NOT EXISTS "cvUnlocksUnlimited" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CustomPlanOffer" ADD COLUMN IF NOT EXISTS "gstInclusive" BOOLEAN NOT NULL DEFAULT true;
