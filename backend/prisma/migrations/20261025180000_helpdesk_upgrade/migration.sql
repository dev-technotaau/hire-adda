-- Help desk upgrade (helpdesk-implementation-plan.md). Additive only: new
-- ticket categories, where-it-came-from / SLA / survey / triage columns on
-- SupportTicket, channel columns on TicketMessage, and the new attachment,
-- canned reply, auto-reply rule and hiring enquiry tables. The new enum
-- values are not used in this migration, so ADD VALUE is safe in its
-- transaction (PostgreSQL 12+).

-- CreateEnum
CREATE TYPE "HiringEnquiryStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL_SENT', 'WON', 'LOST', 'SPAM');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TicketCategory" ADD VALUE 'LOGIN_ACCESS';
ALTER TYPE "TicketCategory" ADD VALUE 'PROFILE_RESUME';
ALTER TYPE "TicketCategory" ADD VALUE 'JOB_SEARCH';
ALTER TYPE "TicketCategory" ADD VALUE 'CANDIDATE_SEARCH';
ALTER TYPE "TicketCategory" ADD VALUE 'COMPANY_PROFILE';
ALTER TYPE "TicketCategory" ADD VALUE 'TEAM_ACCESS';
ALTER TYPE "TicketCategory" ADD VALUE 'PAYMENT_ISSUE';
ALTER TYPE "TicketCategory" ADD VALUE 'REFUND';
ALTER TYPE "TicketCategory" ADD VALUE 'SUBSCRIPTION';
ALTER TYPE "TicketCategory" ADD VALUE 'NOTIFICATIONS';
ALTER TYPE "TicketCategory" ADD VALUE 'PRIVACY_DATA';
ALTER TYPE "TicketCategory" ADD VALUE 'SAFETY_FRAUD';
ALTER TYPE "TicketCategory" ADD VALUE 'FEEDBACK';
ALTER TYPE "TicketCategory" ADD VALUE 'PARTNERSHIP';

-- AlterTable
ALTER TABLE "ContactMessage" ADD COLUMN     "ticketId" TEXT;

-- AlterTable
ALTER TABLE "SupportTicket" ADD COLUMN     "accessTokenVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "audience" TEXT,
ADD COLUMN     "autoReplyCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "awaitingReminderSentAt" TIMESTAMP(3),
ADD COLUMN     "awaitingSince" TIMESTAMP(3),
ADD COLUMN     "callbackWindow" TEXT,
ADD COLUMN     "clientMeta" JSONB,
ADD COLUMN     "convertedEnquiryId" TEXT,
ADD COLUMN     "emailDomain" TEXT,
ADD COLUMN     "firstResponseBreachedAt" TIMESTAMP(3),
ADD COLUMN     "firstResponseDueAt" TIMESTAMP(3),
ADD COLUMN     "isSpam" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastAgentReplyAt" TIMESTAMP(3),
ADD COLUMN     "lastRequesterReplyAt" TIMESTAMP(3),
ADD COLUMN     "mergedIntoId" TEXT,
ADD COLUMN     "preferredContact" TEXT,
ADD COLUMN     "previousUrl" TEXT,
ADD COLUMN     "referrer" TEXT,
ADD COLUMN     "reopenCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reopenedAt" TIMESTAMP(3),
ADD COLUMN     "requesterPhone" TEXT,
ADD COLUMN     "resolutionBreachedAt" TIMESTAMP(3),
ADD COLUMN     "resolutionDueAt" TIMESTAMP(3),
ADD COLUMN     "satisfactionAt" TIMESTAMP(3),
ADD COLUMN     "satisfactionSource" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'WEB',
ADD COLUMN     "sourceContext" TEXT,
ADD COLUMN     "sourceForm" TEXT,
ADD COLUMN     "sourcePageTitle" TEXT,
ADD COLUMN     "sourceSurface" TEXT,
ADD COLUMN     "sourceUrl" TEXT,
ADD COLUMN     "spamMarkedAt" TIMESTAMP(3),
ADD COLUMN     "spamMarkedById" TEXT,
ADD COLUMN     "surveyDueAt" TIMESTAMP(3),
ADD COLUMN     "surveySentAt" TIMESTAMP(3),
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "TicketMessage" ADD COLUMN     "automationRuleId" TEXT,
ADD COLUMN     "channel" TEXT NOT NULL DEFAULT 'WEB',
ADD COLUMN     "emailMessageId" TEXT,
ADD COLUMN     "isAutoReply" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "macroId" TEXT;

-- CreateTable
CREATE TABLE "TicketAttachment" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "messageId" TEXT,
    "uploaderType" TEXT NOT NULL,
    "uploadedById" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'FILE',
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "isInternal" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketMacro" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "shortcut" TEXT,
    "categories" "TicketCategory"[] DEFAULT ARRAY[]::"TicketCategory"[],
    "audiences" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "setStatus" "TicketStatus",
    "setPriority" "TicketPriority",
    "addTags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "usageCount" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TicketMacro_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketAutomationRule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "trigger" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 100,
    "categories" "TicketCategory"[] DEFAULT ARRAY[]::"TicketCategory"[],
    "audiences" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "surfaces" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "priorities" "TicketPriority"[] DEFAULT ARRAY[]::"TicketPriority"[],
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "keywordScope" TEXT NOT NULL DEFAULT 'BOTH',
    "businessHours" TEXT NOT NULL DEFAULT 'ANY',
    "replyBody" TEXT,
    "setPriority" "TicketPriority",
    "assignToId" TEXT,
    "addTags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "timesFired" INTEGER NOT NULL DEFAULT 0,
    "lastFiredAt" TIMESTAMP(3),
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TicketAutomationRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HiringEnquiry" (
    "id" TEXT NOT NULL,
    "enquiryNumber" TEXT NOT NULL,
    "status" "HiringEnquiryStatus" NOT NULL DEFAULT 'NEW',
    "userId" TEXT,
    "companyProfileId" TEXT,
    "contactName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "designation" TEXT,
    "companyName" TEXT NOT NULL,
    "companyWebsite" TEXT,
    "companySize" TEXT,
    "industry" TEXT,
    "hiringFor" TEXT NOT NULL,
    "positions" INTEGER,
    "locations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "timeline" TEXT,
    "workMode" TEXT,
    "experienceLevel" TEXT,
    "budgetRange" TEXT,
    "services" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "message" TEXT,
    "preferredContact" TEXT,
    "callbackWindow" TEXT,
    "emailDomain" TEXT,
    "leadScore" INTEGER NOT NULL DEFAULT 0,
    "estimatedValue" INTEGER,
    "assignedToId" TEXT,
    "followUpAt" TIMESTAMP(3),
    "followUpNotifiedAt" TIMESTAMP(3),
    "firstContactDueAt" TIMESTAMP(3),
    "firstContactAlertedAt" TIMESTAMP(3),
    "firstContactedAt" TIMESTAMP(3),
    "lastContactedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "lostReason" TEXT,
    "convertedFromTicketId" TEXT,
    "sourceSurface" TEXT,
    "sourceContext" TEXT,
    "sourceUrl" TEXT,
    "sourcePageTitle" TEXT,
    "previousUrl" TEXT,
    "referrer" TEXT,
    "clientMeta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HiringEnquiry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HiringEnquiryActivity" (
    "id" TEXT NOT NULL,
    "enquiryId" TEXT NOT NULL,
    "actorId" TEXT,
    "type" TEXT NOT NULL,
    "body" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HiringEnquiryActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TicketAttachment_ticketId_createdAt_idx" ON "TicketAttachment"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "TicketAttachment_messageId_idx" ON "TicketAttachment"("messageId");

-- CreateIndex
CREATE UNIQUE INDEX "TicketMacro_shortcut_key" ON "TicketMacro"("shortcut");

-- CreateIndex
CREATE INDEX "TicketMacro_isActive_idx" ON "TicketMacro"("isActive");

-- CreateIndex
CREATE INDEX "TicketAutomationRule_isActive_trigger_sortOrder_idx" ON "TicketAutomationRule"("isActive", "trigger", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "HiringEnquiry_enquiryNumber_key" ON "HiringEnquiry"("enquiryNumber");

-- CreateIndex
CREATE INDEX "HiringEnquiry_status_createdAt_idx" ON "HiringEnquiry"("status", "createdAt");

-- CreateIndex
CREATE INDEX "HiringEnquiry_assignedToId_status_idx" ON "HiringEnquiry"("assignedToId", "status");

-- CreateIndex
CREATE INDEX "HiringEnquiry_userId_idx" ON "HiringEnquiry"("userId");

-- CreateIndex
CREATE INDEX "HiringEnquiry_email_idx" ON "HiringEnquiry"("email");

-- CreateIndex
CREATE INDEX "HiringEnquiry_emailDomain_idx" ON "HiringEnquiry"("emailDomain");

-- CreateIndex
CREATE INDEX "HiringEnquiry_followUpAt_idx" ON "HiringEnquiry"("followUpAt");

-- CreateIndex
CREATE INDEX "HiringEnquiry_status_firstContactDueAt_idx" ON "HiringEnquiry"("status", "firstContactDueAt");

-- CreateIndex
CREATE INDEX "HiringEnquiryActivity_enquiryId_createdAt_idx" ON "HiringEnquiryActivity"("enquiryId", "createdAt");

-- CreateIndex
CREATE INDEX "ContactMessage_ticketId_idx" ON "ContactMessage"("ticketId");

-- CreateIndex
CREATE INDEX "SupportTicket_isSpam_status_updatedAt_idx" ON "SupportTicket"("isSpam", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "SupportTicket_guestEmail_idx" ON "SupportTicket"("guestEmail");

-- CreateIndex
CREATE INDEX "SupportTicket_emailDomain_idx" ON "SupportTicket"("emailDomain");

-- CreateIndex
CREATE INDEX "SupportTicket_status_firstResponseDueAt_idx" ON "SupportTicket"("status", "firstResponseDueAt");

-- CreateIndex
CREATE INDEX "SupportTicket_status_resolutionDueAt_idx" ON "SupportTicket"("status", "resolutionDueAt");

-- CreateIndex
CREATE INDEX "SupportTicket_status_surveyDueAt_idx" ON "SupportTicket"("status", "surveyDueAt");

-- CreateIndex
CREATE INDEX "SupportTicket_sourceSurface_idx" ON "SupportTicket"("sourceSurface");

-- CreateIndex
CREATE INDEX "SupportTicket_audience_idx" ON "SupportTicket"("audience");

-- CreateIndex
CREATE INDEX "SupportTicket_mergedIntoId_idx" ON "SupportTicket"("mergedIntoId");

-- CreateIndex
CREATE UNIQUE INDEX "TicketMessage_emailMessageId_key" ON "TicketMessage"("emailMessageId");

-- CreateIndex
CREATE INDEX "TicketMessage_ticketId_automationRuleId_idx" ON "TicketMessage"("ticketId", "automationRuleId");

-- AddForeignKey
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "SupportTicket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketAttachment" ADD CONSTRAINT "TicketAttachment_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketAttachment" ADD CONSTRAINT "TicketAttachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "TicketMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HiringEnquiry" ADD CONSTRAINT "HiringEnquiry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HiringEnquiry" ADD CONSTRAINT "HiringEnquiry_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HiringEnquiry" ADD CONSTRAINT "HiringEnquiry_companyProfileId_fkey" FOREIGN KEY ("companyProfileId") REFERENCES "CompanyProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HiringEnquiryActivity" ADD CONSTRAINT "HiringEnquiryActivity_enquiryId_fkey" FOREIGN KEY ("enquiryId") REFERENCES "HiringEnquiry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HiringEnquiryActivity" ADD CONSTRAINT "HiringEnquiryActivity_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

