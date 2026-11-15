-- Tracked links and conversion keys: a link can be named, edited and switched
-- off; the per-recipient token gets its own key ring (it was keyed off the CSRF
-- secret); a website or CRM reports conversions with keys made and revoked in
-- the console; a drip step can branch on whether the recipient clicked.
-- Additive only.

-- AlterEnum
ALTER TYPE "WaStepCondition" ADD VALUE 'clicked';
ALTER TYPE "WaStepCondition" ADD VALUE 'no_click';

-- AlterTable
ALTER TABLE "WaShortLink" ADD COLUMN     "disabledAt" TIMESTAMP(3),
ADD COLUMN     "name" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "WaConversion" ADD COLUMN     "apiKeyId" TEXT;

-- CreateTable
CREATE TABLE "WaLinkKey" (
    "id" TEXT NOT NULL,
    "secretEnc" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaLinkKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaApiKey" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "allowedIps" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "lastUsedIp" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedBy" TEXT,

    CONSTRAINT "WaApiKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WaShortLink_createdAt_idx" ON "WaShortLink"("createdAt");

-- CreateIndex
CREATE INDEX "WaLinkKey_createdAt_idx" ON "WaLinkKey"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WaApiKey_prefix_key" ON "WaApiKey"("prefix");

-- CreateIndex
CREATE UNIQUE INDEX "WaApiKey_keyHash_key" ON "WaApiKey"("keyHash");

-- CreateIndex
CREATE INDEX "WaApiKey_revokedAt_idx" ON "WaApiKey"("revokedAt");

-- CreateIndex
CREATE INDEX "WaConversion_apiKeyId_idx" ON "WaConversion"("apiKeyId");

-- AddForeignKey
ALTER TABLE "WaConversion" ADD CONSTRAINT "WaConversion_apiKeyId_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "WaApiKey"("id") ON DELETE SET NULL ON UPDATE CASCADE;
