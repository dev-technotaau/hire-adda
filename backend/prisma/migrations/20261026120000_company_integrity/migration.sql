-- Company integrity: duplicate and impersonation checks, identity holds,
-- review cases, identifier blocks, join requests and registry lookups
-- (services/company-integrity.service.ts). Additive: new enums, tables and
-- nullable or defaulted columns only.

-- CreateEnum
CREATE TYPE "CompanyIntegrityStatus" AS ENUM ('CLEAR', 'UNDER_REVIEW', 'RESTRICTED');

-- CreateEnum
CREATE TYPE "CompanyIdentityCaseKind" AS ENUM ('DUPLICATE', 'IMPERSONATION', 'SHARED_IDENTIFIER', 'REPORT');

-- CreateEnum
CREATE TYPE "CompanyIdentityCaseStatus" AS ENUM ('OPEN', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "CompanyIdentityCaseSource" AS ENUM ('REGISTRATION', 'PROFILE_UPDATE', 'VERIFICATION', 'CLAIM', 'SWEEP', 'REPORT', 'ADMIN');

-- CreateEnum
CREATE TYPE "IntegritySeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "CompanyIdentityBlockType" AS ENUM ('GSTIN', 'PAN', 'CIN', 'LLPIN', 'DOMAIN', 'EMAIL', 'NAME');

-- CreateEnum
CREATE TYPE "CompanyIdentityBlockAction" AS ENUM ('BLOCK', 'REVIEW');

-- CreateEnum
CREATE TYPE "CompanyJoinRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED', 'CANCELLED', 'EXPIRED');

-- AlterTable
ALTER TABLE "CompanyProfile" ADD COLUMN     "integrityPrevPublic" BOOLEAN,
ADD COLUMN     "integrityReason" TEXT,
ADD COLUMN     "integrityStatus" "CompanyIntegrityStatus" NOT NULL DEFAULT 'CLEAR',
ADD COLUMN     "integrityUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "integrityUpdatedBy" TEXT;

-- AlterTable
ALTER TABLE "VerificationRequest" ADD COLUMN     "documentForensics" JSONB;

-- AlterTable
ALTER TABLE "CompanyRegistrationMatch" ADD COLUMN     "employerConfirmedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "CompanyClaimDocument" ADD COLUMN     "forensics" JSONB;

-- CreateTable
CREATE TABLE "CompanyIdentityCase" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "kind" "CompanyIdentityCaseKind" NOT NULL,
    "status" "CompanyIdentityCaseStatus" NOT NULL DEFAULT 'OPEN',
    "severity" "IntegritySeverity" NOT NULL,
    "source" "CompanyIdentityCaseSource" NOT NULL,
    "subjectCompanyId" TEXT NOT NULL,
    "matchedCompanyId" TEXT,
    "pairKey" TEXT NOT NULL,
    "signals" JSONB NOT NULL,
    "reasonCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reporterUserId" TEXT,
    "reporterEmail" TEXT,
    "reportReason" TEXT,
    "reportMessage" TEXT,
    "ownerAlertedAt" TIMESTAMP(3),
    "ownerResponse" TEXT,
    "ownerRespondedAt" TIMESTAMP(3),
    "resolution" TEXT,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "pausedJobIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyIdentityCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyIdentityCaseEvent" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actorId" TEXT,
    "message" TEXT,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyIdentityCaseEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyIdentityBlock" (
    "id" TEXT NOT NULL,
    "type" "CompanyIdentityBlockType" NOT NULL,
    "value" TEXT NOT NULL,
    "action" "CompanyIdentityBlockAction" NOT NULL DEFAULT 'BLOCK',
    "reason" TEXT NOT NULL,
    "caseId" TEXT,
    "createdBy" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyIdentityBlock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyJoinRequest" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "requesterUserId" TEXT NOT NULL,
    "message" TEXT,
    "status" "CompanyJoinRequestStatus" NOT NULL DEFAULT 'PENDING',
    "role" "TeamRole",
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "notifiedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyJoinRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LegalRegistryLookup" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "status" TEXT,
    "legalName" TEXT,
    "tradeName" TEXT,
    "payload" JSONB,
    "error" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalRegistryLookup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CompanyIdentityCase_reference_key" ON "CompanyIdentityCase"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyIdentityCase_pairKey_key" ON "CompanyIdentityCase"("pairKey");

-- CreateIndex
CREATE INDEX "CompanyIdentityCase_status_severity_createdAt_idx" ON "CompanyIdentityCase"("status", "severity", "createdAt");

-- CreateIndex
CREATE INDEX "CompanyIdentityCase_subjectCompanyId_status_idx" ON "CompanyIdentityCase"("subjectCompanyId", "status");

-- CreateIndex
CREATE INDEX "CompanyIdentityCase_matchedCompanyId_status_idx" ON "CompanyIdentityCase"("matchedCompanyId", "status");

-- CreateIndex
CREATE INDEX "CompanyIdentityCaseEvent_caseId_createdAt_idx" ON "CompanyIdentityCaseEvent"("caseId", "createdAt");

-- CreateIndex
CREATE INDEX "CompanyIdentityBlock_type_idx" ON "CompanyIdentityBlock"("type");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyIdentityBlock_type_value_key" ON "CompanyIdentityBlock"("type", "value");

-- CreateIndex
CREATE INDEX "CompanyJoinRequest_companyId_status_idx" ON "CompanyJoinRequest"("companyId", "status");

-- CreateIndex
CREATE INDEX "CompanyJoinRequest_requesterUserId_status_idx" ON "CompanyJoinRequest"("requesterUserId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LegalRegistryLookup_kind_value_provider_key" ON "LegalRegistryLookup"("kind", "value", "provider");

-- CreateIndex
CREATE INDEX "CompanyProfile_integrityStatus_idx" ON "CompanyProfile"("integrityStatus");

-- AddForeignKey
ALTER TABLE "CompanyIdentityCase" ADD CONSTRAINT "CompanyIdentityCase_subjectCompanyId_fkey" FOREIGN KEY ("subjectCompanyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyIdentityCase" ADD CONSTRAINT "CompanyIdentityCase_matchedCompanyId_fkey" FOREIGN KEY ("matchedCompanyId") REFERENCES "CompanyProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyIdentityCaseEvent" ADD CONSTRAINT "CompanyIdentityCaseEvent_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "CompanyIdentityCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyJoinRequest" ADD CONSTRAINT "CompanyJoinRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyJoinRequest" ADD CONSTRAINT "CompanyJoinRequest_requesterUserId_fkey" FOREIGN KEY ("requesterUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Data hygiene for the identity checks. A blank GSTIN, CIN, PAN or LLPIN is
-- "none": as '' the unique indexes on GSTIN and CIN let only one company
-- hold it, so a second company saving a blank number failed.
UPDATE "CompanyProfile" SET "gstNumber" = NULL WHERE "gstNumber" IS NOT NULL AND btrim("gstNumber") = '';
UPDATE "CompanyProfile" SET "cinNumber" = NULL WHERE "cinNumber" IS NOT NULL AND btrim("cinNumber") = '';
UPDATE "CompanyProfile" SET "panNumber" = NULL WHERE "panNumber" IS NOT NULL AND btrim("panNumber") = '';
UPDATE "CompanyProfile" SET "llpinNumber" = NULL WHERE "llpinNumber" IS NOT NULL AND btrim("llpinNumber") = '';

-- GSTINs typed by hand in lower case or with spaces get their canonical
-- form, so the unique index compares like with like. A row whose canonical
-- form another row already has is left for the integrity sweep to report.
UPDATE "CompanyProfile" c
SET "gstNumber" = upper(regexp_replace(c."gstNumber", '[\s-]', '', 'g'))
WHERE c."gstNumber" IS NOT NULL
  AND c."gstNumber" <> upper(regexp_replace(c."gstNumber", '[\s-]', '', 'g'))
  AND NOT EXISTS (
    SELECT 1 FROM "CompanyProfile" o
    WHERE o.id <> c.id
      AND o."gstNumber" IS NOT NULL
      AND upper(regexp_replace(o."gstNumber", '[\s-]', '', 'g')) = upper(regexp_replace(c."gstNumber", '[\s-]', '', 'g'))
  );
