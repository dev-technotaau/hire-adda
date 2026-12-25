-- Deleting an account, and downloading its data (23 Dec 2026)
--
-- Settings promised both and neither worked: a deletion request was never
-- carried out, and the data download was never sent.
--
-- 1. Billing records outlive the account. The law has us keep orders,
--    payments, invoices and the ledger, and deleting an account took them with
--    it (and failed on one that had a refund). Their "userId" is now emptied
--    instead; an order and an invoice carry the buyer's details as copies.
-- 2. A candidate who asked for deletion leaves the CV search at once, as a
--    deactivated or suspended one does: the search sync's trigger on "User"
--    also watches "deletionRequestedAt" (the same trigger as
--    20261109200000_search_sync_user_account_state, with one more column).
--    Requests from before this get a fresh start (below): nothing ever
--    carried them out, and their email said that signing in cancels them.
-- 3. "AccountDataExport": each "Download my data" request, and the file made.
-- 4. "DeletedAccountRecord": the sealed copy of an account's registration
--    details that the IT Rules 2021 have us keep for 180 days after it ends.
--
-- The code live during the rollout reads none of the new tables, and no
-- billing row has an empty "userId" until an account is deleted by the new
-- code. Running this again changes nothing.

-- ── 1. Billing records ─────────────────────────────────────────────────────
ALTER TABLE "Order" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "Payment" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "Invoice" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "GstInvoiceRequest" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "BillingLedger" ALTER COLUMN "userId" DROP NOT NULL;

ALTER TABLE "Order" DROP CONSTRAINT IF EXISTS "Order_userId_fkey";
ALTER TABLE "Order" ADD CONSTRAINT "Order_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Payment" DROP CONSTRAINT IF EXISTS "Payment_userId_fkey";
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Invoice" DROP CONSTRAINT IF EXISTS "Invoice_userId_fkey";
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "GstInvoiceRequest" DROP CONSTRAINT IF EXISTS "GstInvoiceRequest_userId_fkey";
ALTER TABLE "GstInvoiceRequest" ADD CONSTRAINT "GstInvoiceRequest_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BillingLedger" DROP CONSTRAINT IF EXISTS "BillingLedger_userId_fkey";
ALTER TABLE "BillingLedger" ADD CONSTRAINT "BillingLedger_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ── 2. Out of the CV search from the request ───────────────────────────────
DROP TRIGGER IF EXISTS "User_search_sync_update" ON "User";

CREATE TRIGGER "User_search_sync_update"
AFTER UPDATE ON "User"
FOR EACH ROW
WHEN ((OLD."firstName", OLD."lastName", OLD."email", OLD."isEmailVerified",
       OLD."isMobileVerified", OLD."isWhatsappVerified", OLD."mobileNumber",
       OLD."whatsappNumber", OLD."isActive", OLD."isSuspended", OLD."deletionRequestedAt")
      IS DISTINCT FROM
      (NEW."firstName", NEW."lastName", NEW."email", NEW."isEmailVerified",
       NEW."isMobileVerified", NEW."isWhatsappVerified", NEW."mobileNumber",
       NEW."whatsappNumber", NEW."isActive", NEW."isSuspended", NEW."deletionRequestedAt"))
EXECUTE FUNCTION search_sync_user();

-- Accounts that asked before this. Signing in was how to cancel, the email
-- said, and it cancelled nothing: whoever has signed in since keeps the
-- account. The others get the full time again from now, or the first purge
-- would delete them the hour this goes live. (Older than this migration only,
-- so running it again leaves new requests alone.)
UPDATE "User" SET "deletionRequestedAt" = NULL
WHERE "deletionRequestedAt" < TIMESTAMP '2026-12-23 00:00:00'
  AND "lastLoginAt" > "deletionRequestedAt";
UPDATE "User" SET "deletionRequestedAt" = (NOW() AT TIME ZONE 'UTC')
WHERE "deletionRequestedAt" < TIMESTAMP '2026-12-23 00:00:00';

-- Their profiles are noted, so the sync takes them out
SELECT search_sync_note('candidate', ARRAY(
  SELECT c."id" FROM "CandidateProfile" c
  JOIN "User" u ON u."id" = c."userId"
  WHERE u."deletionRequestedAt" IS NOT NULL
));

-- The purge finds the accounts whose time is up
CREATE INDEX IF NOT EXISTS "User_deletionRequestedAt_idx" ON "User"("deletionRequestedAt");

-- ── 3. "Download my data" ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "AccountDataExport" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readyAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "fileKey" TEXT,
    "fileSize" INTEGER,
    "downloadedAt" TIMESTAMP(3),

    CONSTRAINT "AccountDataExport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AccountDataExport_userId_requestedAt_idx"
  ON "AccountDataExport"("userId", "requestedAt");
CREATE INDEX IF NOT EXISTS "AccountDataExport_expiresAt_idx" ON "AccountDataExport"("expiresAt");
ALTER TABLE "AccountDataExport" DROP CONSTRAINT IF EXISTS "AccountDataExport_userId_fkey";
ALTER TABLE "AccountDataExport" ADD CONSTRAINT "AccountDataExport_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ── 4. The registration copy kept for the law ──────────────────────────────
CREATE TABLE IF NOT EXISTS "DeletedAccountRecord" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "sealed" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "keepUntil" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeletedAccountRecord_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "DeletedAccountRecord_accountId_key"
  ON "DeletedAccountRecord"("accountId");
CREATE INDEX IF NOT EXISTS "DeletedAccountRecord_keepUntil_idx"
  ON "DeletedAccountRecord"("keepUntil");
