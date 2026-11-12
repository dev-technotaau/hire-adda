-- Company verification: proving the company, and keeping the badge honest.
--  * A company account's identity verification carries the company's own
--    papers ("VerificationDocument"): its PAN card, its registration
--    certificate and, unless the requester owns or directs it, a letter
--    authorising them. The request's own document stays on the request.
--  * Verification files are deleted under a retention rule; the request keeps
--    a note of when ("documentsPurgedAt"), and a company paper its row
--    ("storageKey" null).
--  * A Verified badge lasts two years ("verifiedAt", "reverifyRemindedAt").
--  * Verified GSTINs are re-checked when a super admin decides ("GstRecheck").
-- Additive only: new enums, tables and nullable columns, and a backfill of the
-- new "verifiedAt" for the badges that already exist.

-- CreateEnum
CREATE TYPE "VerificationDocumentKind" AS ENUM ('COMPANY_PAN', 'REGISTRATION_CERTIFICATE', 'AUTHORISATION_LETTER');

-- CreateEnum
CREATE TYPE "GstRecheckMethod" AS ENUM ('REGISTRY', 'MANUAL');

-- AlterTable
ALTER TABLE "CompanyProfile" ADD COLUMN     "reverifyRemindedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "VerificationRequest" ADD COLUMN     "documentsPurgedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "VerificationDocument" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "kind" "VerificationDocumentKind" NOT NULL,
    "storageKey" TEXT,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "forensics" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GstRecheck" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "gstin" TEXT NOT NULL,
    "method" "GstRecheckMethod" NOT NULL,
    "status" TEXT,
    "active" BOOLEAN,
    "note" TEXT,
    "checkedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GstRecheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VerificationDocument_sha256_idx" ON "VerificationDocument"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "VerificationDocument_requestId_kind_key" ON "VerificationDocument"("requestId", "kind");

-- CreateIndex
CREATE INDEX "GstRecheck_companyId_createdAt_idx" ON "GstRecheck"("companyId", "createdAt");

-- AddForeignKey
ALTER TABLE "VerificationDocument" ADD CONSTRAINT "VerificationDocument_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "VerificationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GstRecheck" ADD CONSTRAINT "GstRecheck_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GstRecheck" ADD CONSTRAINT "GstRecheck_checkedById_fkey" FOREIGN KEY ("checkedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: when each existing badge was granted. Its latest company approval,
-- else the company claim that completed, else now (a badge from before this
-- column then lasts two years from today).
UPDATE "CompanyProfile" AS cp
SET "verifiedAt" = COALESCE(
  (SELECT MAX(vr."reviewedAt") FROM "VerificationRequest" vr
    WHERE vr."userId" = cp."userId"
      AND vr."type" IN ('GST', 'IDENTITY')
      AND vr."status" = 'APPROVED'
      AND vr."revokedAt" IS NULL),
  (SELECT MAX(cc."completedAt") FROM "CompanyClaim" cc
    WHERE cc."companyId" = cp."id"
      AND cc."status" = 'COMPLETED'),
  CURRENT_TIMESTAMP
)
WHERE cp."isVerified" = true
  AND cp."verifiedAt" IS NULL;
