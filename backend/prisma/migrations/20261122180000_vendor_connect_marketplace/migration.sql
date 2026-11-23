-- Vendor Connect: ₹499 every 15 days with 30 employer connects, and the
-- employer marketplace (22 Nov 2026).
--
-- 1. CompanyProfile.openToVendors (default on): recruitment vendors see the
--    company in their employer marketplace and can unlock its contact with a
--    connect credit; the employer can switch it off in its profile.
-- 2. VendorEmployerConnect: one row per vendor company and employer it has
--    unlocked, written in the same transaction as the credit it costs, so an
--    unlock is paid once and kept for good.
-- 3. The job board's per-job contact reveals so far become employer
--    connections (none in production on 22 Nov; for other databases).
-- 4. The plan: ₹499, renewing every 15 days (billingCycle CUSTOM: the cycle is
--    validityDays long, subscription.service), 30 employer connects a cycle
--    (ResourceUnit VENDOR_LEAD, no carry-over; it was a 1,000,000 stand-in for
--    unlimited), its card lines, and a PlanVersion recording the change. The
--    stored Razorpay plan (₹199 monthly) is cleared, so a ₹499 / 15-day one is
--    created on the next subscription. Production had no subscribers.
--
-- Additive and backward compatible: live code ignores the new column and
-- table, and CUSTOM is an existing billing cycle. Safe to run again: the
-- column, table, indexes and keys are made only when missing, the backfill
-- skips what exists, and each plan change applies only while the plan still
-- has its old value.

ALTER TABLE "CompanyProfile" ADD COLUMN IF NOT EXISTS "openToVendors" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS "VendorEmployerConnect" (
    "id" TEXT NOT NULL,
    "vendorUserId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "actorId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'MARKETPLACE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorEmployerConnect_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "VendorEmployerConnect_vendorUserId_companyId_key" ON "VendorEmployerConnect"("vendorUserId", "companyId");
CREATE INDEX IF NOT EXISTS "VendorEmployerConnect_companyId_idx" ON "VendorEmployerConnect"("companyId");

DO $$ BEGIN
  ALTER TABLE "VendorEmployerConnect" ADD CONSTRAINT "VendorEmployerConnect_vendorUserId_fkey" FOREIGN KEY ("vendorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "VendorEmployerConnect" ADD CONSTRAINT "VendorEmployerConnect_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 3. Per-job reveals (ledger refType VENDOR_LEAD, refId the job) → connections
INSERT INTO "VendorEmployerConnect" ("id", "vendorUserId", "companyId", "actorId", "source", "createdAt")
SELECT gen_random_uuid()::text, l."userId", j."companyId", NULL, 'BACKFILL', min(l."createdAt")
FROM "ResourceLedger" l
JOIN "JobPost" j ON j."id" = l."refId"
JOIN "User" u ON u."id" = l."userId"
WHERE l."refType" = 'VENDOR_LEAD'
  AND l."reason" = 'CONSUME'
GROUP BY l."userId", j."companyId"
ON CONFLICT ("vendorUserId", "companyId") DO NOTHING;

-- 4. The plan, with a version recording the change
WITH changed AS (
  UPDATE "Plan"
  SET "basePricePaise" = 49900,
      "billingCycle" = 'CUSTOM',
      "validityDays" = 15,
      "razorpayPlanId" = NULL,
      "shortDescription" = '30 employer connects, hiring requirements and a vendor listing — auto-renews every 15 days',
      "updatedAt" = CURRENT_TIMESTAMP
  WHERE "code" = 'VENDOR_CONNECT'
    AND "billingCycle" = 'MONTHLY'
    AND "basePricePaise" = 19900
  RETURNING "id"
)
INSERT INTO "PlanVersion" ("id", "planId", "version", "diff", "publishedAt", "publishedById")
SELECT gen_random_uuid()::text,
       c."id",
       coalesce((SELECT max(v."version") FROM "PlanVersion" v WHERE v."planId" = c."id"), 0) + 1,
       jsonb_build_object(
         'from', jsonb_build_object('basePricePaise', 19900, 'billingCycle', 'MONTHLY', 'validityDays', 30, 'employerConnects', 1000000),
         'to', jsonb_build_object('basePricePaise', 49900, 'billingCycle', 'CUSTOM', 'validityDays', 15, 'employerConnects', 30),
         'note', 'Vendor Connect: ₹499 every 15 days with 30 employer connects (migration 20261122180000)'
       ),
       CURRENT_TIMESTAMP,
       NULL
FROM changed c;

-- 30 employer connects a cycle, none carried over (the credit expires with the cycle)
UPDATE "PlanResource" AS r
SET "quantity" = 30, "carryForwardCap" = 0
FROM "Plan" AS p
WHERE p."id" = r."planId"
  AND p."code" = 'VENDOR_CONNECT'
  AND r."unit" = 'VENDOR_LEAD'
  AND r."quantity" = 1000000;

-- The card's lines
UPDATE "PlanFeature" AS f
SET "label" = '15 Days Validity (auto-renew)', "countableLimit" = 15
FROM "Plan" AS p
WHERE p."id" = f."planId"
  AND p."code" = 'VENDOR_CONNECT'
  AND f."key" = 'feature.vendor_validity'
  AND f."countableLimit" = 30;

UPDATE "PlanFeature" AS f
SET "label" = 'Browse Every Employer on Hire Adda'
FROM "Plan" AS p
WHERE p."id" = f."planId"
  AND p."code" = 'VENDOR_CONNECT'
  AND f."key" = 'feature.vendor_client_match'
  AND f."label" = 'Get Connected with Potential Clients';

INSERT INTO "PlanFeature" ("id", "planId", "key", "label", "kind", "countableLimit", "included", "displayOrder", "description")
SELECT gen_random_uuid()::text,
       p."id",
       'feature.vendor_connects',
       '30 Employer Connects',
       'COUNTABLE'::"PlanFeatureKind",
       30,
       true,
       15,
       'Unlock an employer''s contact person, email and phone: 1 connect each, and it stays unlocked. Connects renew every 15 days and don''t carry over.'
FROM "Plan" AS p
WHERE p."code" = 'VENDOR_CONNECT'
  AND NOT EXISTS (
    SELECT 1 FROM "PlanFeature" f WHERE f."planId" = p."id" AND f."key" = 'feature.vendor_connects'
  );
