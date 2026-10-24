-- CreateEnum
CREATE TYPE "CompanyClaimRequestStatus" AS ENUM ('SUBMITTED', 'INFO_REQUESTED', 'RESUBMITTED', 'APPROVED', 'COMPLETED', 'REJECTED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CompanyClaimSubject" AS ENUM ('UNCLAIMED_PROFILE', 'REGISTERED_ACCOUNT');

-- CreateEnum
CREATE TYPE "CompanyClaimRelationship" AS ENUM ('FOUNDER_OWNER', 'DIRECTOR_PARTNER', 'AUTHORISED_SIGNATORY', 'HR_TALENT', 'EMPLOYEE');

-- CreateEnum
CREATE TYPE "CompanyClaimDocumentKind" AS ENUM ('GST_CERTIFICATE', 'COMPANY_PAN', 'AUTHORISATION_LETTER', 'ID_PROOF', 'INCORPORATION_CERTIFICATE', 'OTHER');

-- CreateEnum
CREATE TYPE "CompanyClaimEventType" AS ENUM ('SUBMITTED', 'INFO_REQUESTED', 'RESUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'LINK_RESENT', 'ONBOARDING_OTP_SENT', 'COMPLETED', 'NOTE', 'DOCUMENT_VIEWED');

-- CreateTable
CREATE TABLE "CompanyClaim" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "subject" "CompanyClaimSubject" NOT NULL,
    "status" "CompanyClaimRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
    "subjectUserId" TEXT,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "mobileNumber" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "relationship" "CompanyClaimRelationship" NOT NULL,
    "linkedinUrl" TEXT,
    "legalName" TEXT NOT NULL,
    "hasGst" BOOLEAN NOT NULL,
    "gstNumber" TEXT,
    "noGstReason" TEXT,
    "panNumber" TEXT NOT NULL,
    "cinNumber" TEXT,
    "llpinNumber" TEXT,
    "website" TEXT,
    "addressLine1" TEXT NOT NULL,
    "addressLine2" TEXT,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "pincode" TEXT NOT NULL,
    "message" TEXT,
    "emailDomainMatch" BOOLEAN NOT NULL DEFAULT false,
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "decisionMessage" TEXT,
    "requestedItems" JSONB,
    "infoResponses" JSONB,
    "infoRound" INTEGER NOT NULL DEFAULT 0,
    "infoTokenHash" TEXT,
    "infoTokenExpiresAt" TIMESTAMP(3),
    "approvalOptions" JSONB,
    "approvedAt" TIMESTAMP(3),
    "onboardTokenHash" TEXT,
    "onboardTokenExpiresAt" TIMESTAMP(3),
    "pendingEmail" TEXT,
    "pendingFirstName" TEXT,
    "pendingLastName" TEXT,
    "pendingMobile" TEXT,
    "pendingPasswordHash" TEXT,
    "otpHash" TEXT,
    "otpExpiresAt" TIMESTAMP(3),
    "otpSentAt" TIMESTAMP(3),
    "otpResendCount" INTEGER NOT NULL DEFAULT 0,
    "userId" TEXT,
    "completedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "ipHash" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyClaimDocument" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "kind" "CompanyClaimDocumentKind" NOT NULL,
    "requestItemId" TEXT,
    "label" TEXT,
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "round" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyClaimDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyClaimEvent" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "type" "CompanyClaimEventType" NOT NULL,
    "actorId" TEXT,
    "message" TEXT,
    "note" TEXT,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyClaimEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CompanyClaim_reference_key" ON "CompanyClaim"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyClaim_infoTokenHash_key" ON "CompanyClaim"("infoTokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyClaim_onboardTokenHash_key" ON "CompanyClaim"("onboardTokenHash");

-- CreateIndex
CREATE INDEX "CompanyClaim_companyId_status_idx" ON "CompanyClaim"("companyId", "status");

-- CreateIndex
CREATE INDEX "CompanyClaim_status_createdAt_idx" ON "CompanyClaim"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CompanyClaim_email_idx" ON "CompanyClaim"("email");

-- CreateIndex
CREATE INDEX "CompanyClaim_gstNumber_idx" ON "CompanyClaim"("gstNumber");

-- CreateIndex
CREATE INDEX "CompanyClaimDocument_claimId_idx" ON "CompanyClaimDocument"("claimId");

-- CreateIndex
CREATE INDEX "CompanyClaimEvent_claimId_createdAt_idx" ON "CompanyClaimEvent"("claimId", "createdAt");

-- AddForeignKey
ALTER TABLE "CompanyClaim" ADD CONSTRAINT "CompanyClaim_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "CompanyProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyClaimDocument" ADD CONSTRAINT "CompanyClaimDocument_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "CompanyClaim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyClaimEvent" ADD CONSTRAINT "CompanyClaimEvent_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "CompanyClaim"("id") ON DELETE CASCADE ON UPDATE CASCADE;
