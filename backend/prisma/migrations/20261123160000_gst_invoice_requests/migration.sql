-- GST invoice requests (23 Nov 2026): a customer asks for a past tax invoice to
-- be re-issued with their GSTIN, so they can claim input tax credit. Staff
-- approve it with a credit note and a new invoice. A new table and type that
-- nothing running today reads. Safe to run again.

-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "GstInvoiceRequestStatus" AS ENUM ('PENDING', 'DONE', 'DECLINED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "GstInvoiceRequest" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestedById" TEXT,
    "billingAddressId" TEXT,
    "gstin" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "stateCode" TEXT NOT NULL,
    "note" TEXT,
    "status" "GstInvoiceRequestStatus" NOT NULL DEFAULT 'PENDING',
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "declineReason" TEXT,
    "creditNoteId" TEXT,
    "newInvoiceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GstInvoiceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "GstInvoiceRequest_status_createdAt_idx" ON "GstInvoiceRequest"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "GstInvoiceRequest_invoiceId_idx" ON "GstInvoiceRequest"("invoiceId");
CREATE INDEX IF NOT EXISTS "GstInvoiceRequest_userId_idx" ON "GstInvoiceRequest"("userId");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "GstInvoiceRequest" ADD CONSTRAINT "GstInvoiceRequest_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "GstInvoiceRequest" ADD CONSTRAINT "GstInvoiceRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "GstInvoiceRequest" ADD CONSTRAINT "GstInvoiceRequest_billingAddressId_fkey" FOREIGN KEY ("billingAddressId") REFERENCES "BillingAddress"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
