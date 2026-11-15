-- WhatsApp platform features: voice-note plays, Marketing Messages API routing and
-- events, Conversions API reporting, Flows key rotation, display name / Official
-- Business Account status, portfolio messaging limits, template max price and
-- creative optimisations. Additive only.

-- AlterTable
ALTER TABLE "WaChannel" ADD COLUMN     "flowKeyCheckedAt" TIMESTAMP(3),
ADD COLUMN     "flowKeyStatus" TEXT,
ADD COLUMN     "messagingLimit" TEXT,
ADD COLUMN     "mmCheckedAt" TIMESTAMP(3),
ADD COLUMN     "mmCloudApiMarketingDisabled" BOOLEAN,
ADD COLUMN     "mmOnboardingStatus" TEXT,
ADD COLUMN     "nameDecisionAt" TIMESTAMP(3),
ADD COLUMN     "nameRejectionReason" TEXT,
ADD COLUMN     "nameStatus" TEXT,
ADD COLUMN     "newDisplayName" TEXT,
ADD COLUMN     "newNameStatus" TEXT,
ADD COLUMN     "obaCheckedAt" TIMESTAMP(3),
ADD COLUMN     "obaStatus" TEXT;

-- AlterTable
ALTER TABLE "WaMessage" ADD COLUMN     "playedAt" TIMESTAMP(3),
ADD COLUMN     "sentVia" TEXT;

-- AlterTable
ALTER TABLE "WaTemplate" ADD COLUMN     "creativeFeatures" JSONB,
ADD COLUMN     "optimizationSpec" JSONB;

-- AlterTable
ALTER TABLE "WaSettings" ADD COLUMN     "capiCurrency" TEXT NOT NULL DEFAULT 'INR',
ADD COLUMN     "capiDatasetId" TEXT,
ADD COLUMN     "capiDefaultEvent" TEXT,
ADD COLUMN     "capiEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "capiPageId" TEXT,
ADD COLUMN     "mmActivitySharing" BOOLEAN,
ADD COLUMN     "mmProductPolicy" TEXT NOT NULL DEFAULT 'CLOUD_API_FALLBACK',
ADD COLUMN     "mmRouteMarketing" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "WaConversion" ADD COLUMN     "metaAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "metaError" TEXT,
ADD COLUMN     "metaEventName" TEXT,
ADD COLUMN     "metaSentAt" TIMESTAMP(3),
ADD COLUMN     "metaStatus" TEXT;

-- CreateTable
CREATE TABLE "WaFlowKey" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "publicKeyPem" TEXT NOT NULL,
    "privateKeyEnc" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),
    "retireAt" TIMESTAMP(3),

    CONSTRAINT "WaFlowKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaMarketingEvent" (
    "id" TEXT NOT NULL,
    "channelId" TEXT,
    "actionType" TEXT NOT NULL,
    "clickId" TEXT,
    "trackingToken" TEXT,
    "component" TEXT,
    "productId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaMarketingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WaFlowKey_channelId_status_idx" ON "WaFlowKey"("channelId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "WaMarketingEvent_dedupeKey_key" ON "WaMarketingEvent"("dedupeKey");

-- CreateIndex
CREATE INDEX "WaMarketingEvent_occurredAt_idx" ON "WaMarketingEvent"("occurredAt");

-- CreateIndex
CREATE INDEX "WaMarketingEvent_actionType_occurredAt_idx" ON "WaMarketingEvent"("actionType", "occurredAt");

-- CreateIndex
CREATE INDEX "WaConversion_metaStatus_idx" ON "WaConversion"("metaStatus");

