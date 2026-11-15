-- WhatsApp Cloud Module re-sync (13 Nov 2026; docs/whatsapp-resync/MASTER_PLAN.md §5).
-- The module's schema progress since its strip-down (f24f51e..dd0ed04), merged
-- model by model into Hire Adda's: 9 tables, 6 enum types, 99 nullable or
-- defaulted columns, indexes. The 9 dropped indexes are each replaced by the
-- module's better version (DESC for keyset paging, GIN for tags, unique wamid).
-- User decisions (13 Nov): D1 new contacts default to OPTED_IN, as in the
-- module (existing rows keep their status); D2 five String columns become
-- their enums in this deploy, cast in place (USING col::text::enum) rather than
-- Prisma's drop/re-add, so any row written before the deploy keeps its value
-- and NOT NULL holds. Not here: the module's own MFA tables (Hire Adda has its
-- own auth). Production on 13 Nov: WhatsApp tables hold a few dozen rows, the
-- five converted tables are empty, no duplicate wamid, so every statement runs
-- instantly inside this transaction.

-- Trigram indexes on message text and contact name/phone (inbox and contacts
-- search). The module created these at boot; here they are declared in the schema.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateEnum
CREATE TYPE "WaAudienceType" AS ENUM ('segment', 'upload', 'manual');

-- CreateEnum
CREATE TYPE "WaStepCondition" AS ENUM ('any', 'no_reply', 'replied');

-- CreateEnum
CREATE TYPE "WaKeywordMatchType" AS ENUM ('exact', 'contains', 'starts', 'substring', 'regex');

-- CreateEnum
CREATE TYPE "WaScheduledMessageKind" AS ENUM ('text', 'template', 'media');

-- CreateEnum
CREATE TYPE "WaConsentEventType" AS ENUM ('OPT_IN', 'OPT_OUT');

-- CreateEnum
CREATE TYPE "WaImportJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED');

-- AlterEnum
ALTER TYPE "WaMessageType" ADD VALUE 'ORDER';

-- DropIndex
DROP INDEX "AuditLog_entity_idx";

-- DropIndex
DROP INDEX "WaContact_tags_idx";

-- DropIndex
DROP INDEX "WaConversation_lastMessageAt_idx";

-- DropIndex
DROP INDEX "WaConversation_status_lastMessageAt_idx";

-- DropIndex
DROP INDEX "WaConversation_assignedTo_lastMessageAt_idx";

-- DropIndex
DROP INDEX "WaMessage_status_idx";

-- DropIndex
DROP INDEX "WaCampaignRecipient_wamid_idx";

-- DropIndex
DROP INDEX "WaWebhookEvent_wamid_idx";

-- DropIndex
DROP INDEX "WaKeywordRule_isActive_idx";

-- AlterTable
ALTER TABLE "WebhookDelivery" ADD COLUMN     "phones" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "WaChannel" ADD COLUMN     "accessToken" TEXT,
ADD COLUMN     "catalogId" TEXT,
ADD COLUMN     "healthCheckedAt" TIMESTAMP(3),
ADD COLUMN     "healthEntities" JSONB,
ADD COLUMN     "healthStatus" TEXT,
ADD COLUMN     "pinUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "registeredAt" TIMESTAMP(3),
ADD COLUMN     "tokenCheckedAt" TIMESTAMP(3),
ADD COLUMN     "tokenExpiresAt" TIMESTAMP(3),
ADD COLUMN     "tokenScopes" TEXT[],
ADD COLUMN     "tokenUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "tokenValid" BOOLEAN;

-- AlterTable
ALTER TABLE "WaContact" ADD COLUMN     "blockSyncError" TEXT,
ADD COLUMN     "blockSyncedAt" TIMESTAMP(3),
ADD COLUMN     "ctwaClid" TEXT,
ADD COLUMN     "ctwaFirstClickAt" TIMESTAMP(3),
ADD COLUMN     "ctwaHeadline" TEXT,
ADD COLUMN     "ctwaLastClickAt" TIMESTAMP(3),
ADD COLUMN     "ctwaSourceId" TEXT,
ADD COLUMN     "ctwaSourceType" TEXT,
ADD COLUMN     "marketingRefusedAt" TIMESTAMP(3),
ADD COLUMN     "marketingRefusedCode" TEXT,
ADD COLUMN     "mergedAt" TIMESTAMP(3),
ADD COLUMN     "mergedIntoId" TEXT,
ADD COLUMN     "optOutSource" TEXT,
ADD COLUMN     "profileName" TEXT,
ADD COLUMN     "suppressedAt" TIMESTAMP(3),
ADD COLUMN     "welcomedAt" TIMESTAMP(3),
ALTER COLUMN "optInStatus" SET DEFAULT 'OPTED_IN';

-- AlterTable
ALTER TABLE "WaConversation" ADD COLUMN     "awaitingReplySince" TIMESTAMP(3),
ADD COLUMN     "botPausedUntil" TIMESTAMP(3),
ADD COLUMN     "flowState" JSONB,
ADD COLUMN     "flowStateUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "identityChangedAt" TIMESTAMP(3),
ADD COLUMN     "identityHash" TEXT,
ADD COLUMN     "lastMessageDirection" "WaDirection",
ADD COLUMN     "metaConversationId" TEXT,
ADD COLUMN     "mutedUntil" TIMESTAMP(3),
ADD COLUMN     "pinnedAt" TIMESTAMP(3),
ADD COLUMN     "reopenedAt" TIMESTAMP(3),
ADD COLUMN     "responseCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "responseTotalSeconds" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "WaMessage" ADD COLUMN     "contextData" JSONB,
ADD COLUMN     "conversationOrigin" TEXT,
ADD COLUMN     "costAmount" DECIMAL(12,6),
ADD COLUMN     "costCurrency" TEXT,
ADD COLUMN     "errorDetails" TEXT,
ADD COLUMN     "mediaArchiveStatus" TEXT,
ADD COLUMN     "mediaThumbUrl" TEXT,
ADD COLUMN     "metaConversationId" TEXT,
ADD COLUMN     "starredAt" TIMESTAMP(3),
ADD COLUMN     "templateCategory" "WaTemplateCategory";

-- AlterTable
ALTER TABLE "WaCampaign" ADD COLUMN     "abTestDecidedAt" TIMESTAMP(3),
ADD COLUMN     "abTestMetric" TEXT,
ADD COLUMN     "abTestSamplePct" INTEGER,
ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "respectBusinessHours" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "segmentId" TEXT,
ADD COLUMN     "templateParams" JSONB,
ADD COLUMN     "winnerVariantId" TEXT;

-- D2: WaCampaign.audienceType String -> WaAudienceType, cast in place (keeps NOT NULL and every value)
ALTER TABLE "WaCampaign" ALTER COLUMN "audienceType" TYPE "WaAudienceType" USING ("audienceType"::text::"WaAudienceType");

-- AlterTable
ALTER TABLE "WaCampaignTemplate" ADD COLUMN     "abTestMetric" TEXT,
ADD COLUMN     "abTestSamplePct" INTEGER,
ADD COLUMN     "respectBusinessHours" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "templateParams" JSONB;

-- D2: WaCampaignTemplate.audienceType String -> WaAudienceType, cast in place (keeps NOT NULL and every value)
ALTER TABLE "WaCampaignTemplate" ALTER COLUMN "audienceType" TYPE "WaAudienceType" USING ("audienceType"::text::"WaAudienceType");

-- AlterTable
ALTER TABLE "WaCampaignRecipient" ADD COLUMN     "clickedAt" TIMESTAMP(3),
ADD COLUMN     "lastAttemptAt" TIMESTAMP(3),
ADD COLUMN     "stepAttempts" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "WaWebhookEvent" ADD COLUMN     "abandonReason" TEXT,
ADD COLUMN     "abandonedAt" TIMESTAMP(3),
ADD COLUMN     "bodyHash" TEXT,
ADD COLUMN     "deferAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastAttemptAt" TIMESTAMP(3),
ADD COLUMN     "phones" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "WaFaq" ADD COLUMN     "hitCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastHitAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "WaCampaignStep" ADD COLUMN     "variableMapping" JSONB;

-- D2: WaCampaignStep.condition String -> WaStepCondition, cast in place (keeps NOT NULL and every value)
ALTER TABLE "WaCampaignStep" ALTER COLUMN "condition" DROP DEFAULT;
ALTER TABLE "WaCampaignStep" ALTER COLUMN "condition" TYPE "WaStepCondition" USING ("condition"::text::"WaStepCondition");
ALTER TABLE "WaCampaignStep" ALTER COLUMN "condition" SET DEFAULT 'any';

-- AlterTable
ALTER TABLE "WaConversationNote" ADD COLUMN     "contactId" TEXT,
ADD COLUMN     "mentions" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "WaKeywordRule" ADD COLUMN     "action" TEXT NOT NULL DEFAULT 'reply',
ADD COLUMN     "handoffAssignee" TEXT,
ADD COLUMN     "handoffLabel" TEXT,
ADD COLUMN     "handoffStatus" TEXT,
ADD COLUMN     "hitCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "lastErrorAt" TIMESTAMP(3),
ADD COLUMN     "lastHitAt" TIMESTAMP(3),
ADD COLUMN     "replyVariables" JSONB;

-- D2: WaKeywordRule.matchType String -> WaKeywordMatchType, cast in place (keeps NOT NULL and every value)
ALTER TABLE "WaKeywordRule" ALTER COLUMN "matchType" DROP DEFAULT;
ALTER TABLE "WaKeywordRule" ALTER COLUMN "matchType" TYPE "WaKeywordMatchType" USING ("matchType"::text::"WaKeywordMatchType");
ALTER TABLE "WaKeywordRule" ALTER COLUMN "matchType" SET DEFAULT 'contains';

-- AlterTable
ALTER TABLE "WaSettings" ADD COLUMN     "awayDebounceMinutes" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "faqFallbackMessage" TEXT,
ADD COLUMN     "optInKeywords" TEXT[] DEFAULT ARRAY['START', 'UNSTOP', 'SUBSCRIBE']::TEXT[],
ADD COLUMN     "optOutConfirmationMessage" TEXT;

-- AlterTable
ALTER TABLE "WaCampaignVariant" ADD COLUMN     "variableMapping" JSONB;

-- AlterTable
ALTER TABLE "WaScheduledMessage" ADD COLUMN     "caption" TEXT,
ADD COLUMN     "mediaFilename" TEXT,
ADD COLUMN     "mediaKey" TEXT,
ADD COLUMN     "mediaMime" TEXT;

-- D2: WaScheduledMessage.kind String -> WaScheduledMessageKind, cast in place (keeps NOT NULL and every value)
ALTER TABLE "WaScheduledMessage" ALTER COLUMN "kind" TYPE "WaScheduledMessageKind" USING ("kind"::text::"WaScheduledMessageKind");

-- AlterTable
ALTER TABLE "WaConversion" ADD COLUMN     "externalId" TEXT,
ADD COLUMN     "occurredAt" TIMESTAMP(3),
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'manual';

-- CreateTable
CREATE TABLE "WaBotFlow" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "triggerType" TEXT NOT NULL DEFAULT 'keyword',
    "triggerKeywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "triggerMatchType" TEXT NOT NULL DEFAULT 'contains',
    "entryStepKey" TEXT,
    "timeoutMinutes" INTEGER NOT NULL DEFAULT 60,
    "escapeKeywords" TEXT[] DEFAULT ARRAY['cancel', 'stop', 'exit', 'menu']::TEXT[],
    "cancelMessage" TEXT,
    "hitCount" INTEGER NOT NULL DEFAULT 0,
    "completedCount" INTEGER NOT NULL DEFAULT 0,
    "lastHitAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaBotFlow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaBotStep" (
    "id" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'ask',
    "prompt" TEXT,
    "saveAs" TEXT,
    "validation" TEXT NOT NULL DEFAULT 'text',
    "choices" JSONB,
    "retryMessage" TEXT,
    "value" TEXT,
    "templateId" TEXT,
    "templateVariables" JSONB,
    "handoffAssignee" TEXT,
    "handoffLabel" TEXT,
    "handoffStatus" TEXT,
    "nextStepKey" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaBotStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaConsentEvent" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "type" "WaConsentEventType" NOT NULL,
    "source" TEXT NOT NULL,
    "campaignId" TEXT,
    "evidence" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaConsentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaMessageDaily" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "channelId" TEXT NOT NULL,
    "direction" "WaDirection" NOT NULL,
    "category" TEXT NOT NULL,
    "messages" INTEGER NOT NULL DEFAULT 0,
    "delivered" INTEGER NOT NULL DEFAULT 0,
    "read" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "costPaise" INTEGER NOT NULL DEFAULT 0,
    "computedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaMessageDaily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaLinkClickDaily" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "shortLinkId" TEXT NOT NULL,
    "campaignId" TEXT,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "uniqueClickers" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaLinkClickDaily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaMetaCostDaily" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "category" TEXT NOT NULL,
    "type" TEXT,
    "source" TEXT NOT NULL,
    "volume" INTEGER NOT NULL DEFAULT 0,
    "costMinor" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT,
    "syncedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaMetaCostDaily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaFlow" (
    "id" TEXT NOT NULL,
    "metaId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "categories" TEXT[],
    "endpointUri" TEXT,
    "previewUrl" TEXT,
    "previewExpires" TIMESTAMP(3),
    "flowJson" JSONB,
    "validationErrors" JSONB,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaFlow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaFlowResponse" (
    "id" TEXT NOT NULL,
    "flowId" TEXT,
    "flowToken" TEXT,
    "conversationId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "messageId" TEXT,
    "responseJson" JSONB NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaFlowResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaImportJob" (
    "id" TEXT NOT NULL,
    "status" "WaImportJobStatus" NOT NULL DEFAULT 'QUEUED',
    "total" INTEGER NOT NULL DEFAULT 0,
    "processed" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "skippedOptedOut" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "optIn" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "WaImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WaBotFlow_isActive_idx" ON "WaBotFlow"("isActive");

-- CreateIndex
CREATE INDEX "WaBotStep_flowId_order_idx" ON "WaBotStep"("flowId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "WaBotStep_flowId_key_key" ON "WaBotStep"("flowId", "key");

-- CreateIndex
CREATE INDEX "WaConsentEvent_contactId_createdAt_idx" ON "WaConsentEvent"("contactId", "createdAt");

-- CreateIndex
CREATE INDEX "WaConsentEvent_createdAt_idx" ON "WaConsentEvent"("createdAt");

-- CreateIndex
CREATE INDEX "WaConsentEvent_campaignId_idx" ON "WaConsentEvent"("campaignId");

-- CreateIndex
CREATE INDEX "WaMessageDaily_date_idx" ON "WaMessageDaily"("date");

-- CreateIndex
CREATE INDEX "WaMessageDaily_channelId_date_idx" ON "WaMessageDaily"("channelId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "WaMessageDaily_date_channelId_direction_category_key" ON "WaMessageDaily"("date", "channelId", "direction", "category");

-- CreateIndex
CREATE INDEX "WaLinkClickDaily_campaignId_date_idx" ON "WaLinkClickDaily"("campaignId", "date");

-- CreateIndex
CREATE INDEX "WaLinkClickDaily_date_idx" ON "WaLinkClickDaily"("date");

-- CreateIndex
CREATE UNIQUE INDEX "WaLinkClickDaily_date_shortLinkId_key" ON "WaLinkClickDaily"("date", "shortLinkId");

-- CreateIndex
CREATE INDEX "WaMetaCostDaily_date_idx" ON "WaMetaCostDaily"("date");

-- CreateIndex
CREATE UNIQUE INDEX "WaMetaCostDaily_date_category_type_source_key" ON "WaMetaCostDaily"("date", "category", "type", "source");

-- CreateIndex
CREATE UNIQUE INDEX "WaFlow_metaId_key" ON "WaFlow"("metaId");

-- CreateIndex
CREATE INDEX "WaFlow_status_idx" ON "WaFlow"("status");

-- CreateIndex
CREATE UNIQUE INDEX "WaFlowResponse_messageId_key" ON "WaFlowResponse"("messageId");

-- CreateIndex
CREATE INDEX "WaFlowResponse_conversationId_idx" ON "WaFlowResponse"("conversationId");

-- CreateIndex
CREATE INDEX "WaFlowResponse_contactId_idx" ON "WaFlowResponse"("contactId");

-- CreateIndex
CREATE INDEX "WaFlowResponse_flowToken_idx" ON "WaFlowResponse"("flowToken");

-- CreateIndex
CREATE INDEX "WaImportJob_createdAt_idx" ON "WaImportJob"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entity_entityId_idx" ON "AuditLog"("entity", "entityId");

-- CreateIndex
CREATE INDEX "WebhookDelivery_phones_idx" ON "WebhookDelivery" USING GIN ("phones");

-- CreateIndex
CREATE INDEX "WaContact_ctwaSourceId_idx" ON "WaContact"("ctwaSourceId");

-- CreateIndex
CREATE INDEX "WaContact_suppressedAt_idx" ON "WaContact"("suppressedAt");

-- CreateIndex
CREATE INDEX "WaContact_mergedIntoId_idx" ON "WaContact"("mergedIntoId");

-- CreateIndex
CREATE INDEX "WaContact_tags_idx" ON "WaContact" USING GIN ("tags");

-- CreateIndex
CREATE INDEX "wa_contact_name_trgm" ON "WaContact" USING GIN ("name" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "wa_contact_phone_trgm" ON "WaContact" USING GIN ("phone" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "wa_contact_created_at" ON "WaContact"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "WaConversation_contactId_idx" ON "WaConversation"("contactId");

-- CreateIndex
CREATE INDEX "WaConversation_lastMessageAt_idx" ON "WaConversation"("lastMessageAt" DESC);

-- CreateIndex
CREATE INDEX "WaConversation_status_lastMessageAt_idx" ON "WaConversation"("status", "lastMessageAt" DESC);

-- CreateIndex
CREATE INDEX "WaConversation_assignedTo_lastMessageAt_idx" ON "WaConversation"("assignedTo", "lastMessageAt" DESC);

-- CreateIndex
CREATE INDEX "WaConversation_archivedAt_lastMessageAt_idx" ON "WaConversation"("archivedAt", "lastMessageAt" DESC);

-- CreateIndex
CREATE INDEX "WaConversation_awaitingReplySince_idx" ON "WaConversation"("awaitingReplySince");

-- CreateIndex
CREATE INDEX "WaConversation_pinnedAt_idx" ON "WaConversation"("pinnedAt" DESC);

-- CreateIndex
CREATE INDEX "wa_conversation_labels_gin" ON "WaConversation" USING GIN ("labels");

-- CreateIndex
CREATE INDEX "WaMessage_createdAt_idx" ON "WaMessage"("createdAt");

-- CreateIndex
CREATE INDEX "WaMessage_direction_createdAt_idx" ON "WaMessage"("direction", "createdAt");

-- CreateIndex
CREATE INDEX "WaMessage_contactId_templateCategory_createdAt_idx" ON "WaMessage"("contactId", "templateCategory", "createdAt");

-- CreateIndex
CREATE INDEX "WaMessage_conversationId_starredAt_idx" ON "WaMessage"("conversationId", "starredAt");

-- CreateIndex
CREATE INDEX "wa_message_text_trgm" ON "WaMessage" USING GIN ("text" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "WaCampaign_archivedAt_idx" ON "WaCampaign"("archivedAt");

-- CreateIndex
CREATE INDEX "WaCampaignTemplate_templateId_idx" ON "WaCampaignTemplate"("templateId");

-- CreateIndex
CREATE INDEX "WaCampaignRecipient_campaignId_createdAt_id_idx" ON "WaCampaignRecipient"("campaignId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "WaCampaignRecipient_campaignId_clickedAt_idx" ON "WaCampaignRecipient"("campaignId", "clickedAt");

-- CreateIndex
CREATE INDEX "WaCampaignRecipient_contactId_repliedAt_idx" ON "WaCampaignRecipient"("contactId", "repliedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WaCampaignRecipient_wamid_key" ON "WaCampaignRecipient"("wamid");

-- CreateIndex
CREATE UNIQUE INDEX "WaWebhookEvent_bodyHash_key" ON "WaWebhookEvent"("bodyHash");

-- CreateIndex
CREATE INDEX "WaWebhookEvent_processedAt_createdAt_idx" ON "WaWebhookEvent"("processedAt", "createdAt");

-- CreateIndex
CREATE INDEX "WaWebhookEvent_processedAt_deferAttempts_idx" ON "WaWebhookEvent"("processedAt", "deferAttempts");

-- CreateIndex
CREATE INDEX "WaWebhookEvent_phones_idx" ON "WaWebhookEvent" USING GIN ("phones");

-- CreateIndex
CREATE INDEX "WaCampaignStep_templateId_idx" ON "WaCampaignStep"("templateId");

-- CreateIndex
CREATE INDEX "WaConversationNote_contactId_createdAt_idx" ON "WaConversationNote"("contactId", "createdAt");

-- CreateIndex
CREATE INDEX "WaKeywordRule_isActive_priority_createdAt_idx" ON "WaKeywordRule"("isActive", "priority", "createdAt");

-- CreateIndex
CREATE INDEX "WaKeywordRule_replyTemplateId_idx" ON "WaKeywordRule"("replyTemplateId");

-- CreateIndex
CREATE INDEX "WaCampaignVariant_templateId_idx" ON "WaCampaignVariant"("templateId");

-- CreateIndex
CREATE INDEX "WaLinkClick_createdAt_idx" ON "WaLinkClick"("createdAt");

-- CreateIndex
CREATE INDEX "WaLinkClick_contactId_idx" ON "WaLinkClick"("contactId");

-- CreateIndex
CREATE INDEX "WaScheduledMessage_templateId_idx" ON "WaScheduledMessage"("templateId");

-- CreateIndex
CREATE UNIQUE INDEX "WaConversion_externalId_key" ON "WaConversion"("externalId");

-- CreateIndex
CREATE INDEX "WaConversion_createdAt_idx" ON "WaConversion"("createdAt");

-- AddForeignKey
ALTER TABLE "WaCampaignTemplate" ADD CONSTRAINT "WaCampaignTemplate_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "WaTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaCampaignStep" ADD CONSTRAINT "WaCampaignStep_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "WaTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaConversationNote" ADD CONSTRAINT "WaConversationNote_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "WaContact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaKeywordRule" ADD CONSTRAINT "WaKeywordRule_replyTemplateId_fkey" FOREIGN KEY ("replyTemplateId") REFERENCES "WaTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaCampaignVariant" ADD CONSTRAINT "WaCampaignVariant_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "WaTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaShortLink" ADD CONSTRAINT "WaShortLink_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "WaCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaLinkClick" ADD CONSTRAINT "WaLinkClick_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "WaContact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaScheduledMessage" ADD CONSTRAINT "WaScheduledMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "WaConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaScheduledMessage" ADD CONSTRAINT "WaScheduledMessage_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "WaTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaConversion" ADD CONSTRAINT "WaConversion_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "WaCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaConversion" ADD CONSTRAINT "WaConversion_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "WaContact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaBotStep" ADD CONSTRAINT "WaBotStep_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "WaBotFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaConsentEvent" ADD CONSTRAINT "WaConsentEvent_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "WaContact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaFlowResponse" ADD CONSTRAINT "WaFlowResponse_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "WaFlow"("id") ON DELETE SET NULL ON UPDATE CASCADE;

