-- Vendor Connect: a staff hide the vendor's own switch can't undo; the "did you
-- hire through them?" follow-up 30 days after a vendor accepts (a HIRED answer
-- is a placement for the vendor), and staff removing a fake or mistaken hire.
-- Connect your ATS: requests that wait for a reviewer, because the board isn't
-- shown to be on the company's verified domain or is listed under another
-- company. Additive only.

-- CreateEnum
CREATE TYPE "VendorHireOutcome" AS ENUM ('HIRED', 'NOT_HIRED');

-- CreateEnum
CREATE TYPE "AtsConnectRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED', 'WITHDRAWN', 'REVOKED');

-- AlterTable
ALTER TABLE "VendorProfile" ADD COLUMN     "hiddenByAdminAt" TIMESTAMP(3),
ADD COLUMN     "hiddenByAdminBy" TEXT,
ADD COLUMN     "hiddenByAdminReason" TEXT;

-- AlterTable
ALTER TABLE "VendorLead" ADD COLUMN     "followUpAt" TIMESTAMP(3),
ADD COLUMN     "followUpCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "followUpSentAt" TIMESTAMP(3),
ADD COLUMN     "hireOutcome" "VendorHireOutcome",
ADD COLUMN     "hireOutcomeAt" TIMESTAMP(3),
ADD COLUMN     "hireVoidReason" TEXT,
ADD COLUMN     "hireVoidedAt" TIMESTAMP(3),
ADD COLUMN     "hireVoidedBy" TEXT;

-- CreateTable
CREATE TABLE "AtsConnectRequest" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "boardKey" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "requestedBy" TEXT NOT NULL,
    "ats" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "status" "AtsConnectRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL,
    "proof" TEXT,
    "checks" JSONB,
    "checkedAt" TIMESTAMP(3),
    "credentialsEnc" TEXT,
    "config" JSONB,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AtsConnectRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AtsConnectRequest_status_createdAt_idx" ON "AtsConnectRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AtsConnectRequest_companyId_status_idx" ON "AtsConnectRequest"("companyId", "status");

-- CreateIndex
CREATE INDEX "AtsConnectRequest_sourceId_boardKey_idx" ON "AtsConnectRequest"("sourceId", "boardKey");

-- CreateIndex
CREATE INDEX "VendorLead_followUpAt_idx" ON "VendorLead"("followUpAt");

-- CreateIndex
CREATE INDEX "VendorLead_vendorProfileId_hireOutcome_idx" ON "VendorLead"("vendorProfileId", "hireOutcome");

-- AddForeignKey
ALTER TABLE "AtsConnectRequest" ADD CONSTRAINT "AtsConnectRequest_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "JobSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtsConnectRequest" ADD CONSTRAINT "AtsConnectRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

