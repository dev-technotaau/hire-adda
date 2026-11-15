-- Large-broadcast approval, the follow-up flag (and Hire Adda's fallback email), the media library

-- AlterTable
ALTER TABLE "WaSettings" ADD COLUMN "campaignApprovalAbove" INTEGER,
ADD COLUMN "fallbackEmailEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "WaConversation" ADD COLUMN "followUpAt" TIMESTAMP(3),
ADD COLUMN "followUpReason" TEXT;

-- AlterTable
ALTER TABLE "WaCampaign" ADD COLUMN "approvalStatus" TEXT,
ADD COLUMN "approvalRequestedBy" TEXT,
ADD COLUMN "approvalRequestedAt" TIMESTAMP(3),
ADD COLUMN "approvalAudience" INTEGER,
ADD COLUMN "approvedBy" TEXT,
ADD COLUMN "approvedAt" TIMESTAMP(3),
ADD COLUMN "approvalNote" TEXT;

-- CreateTable
CREATE TABLE "WaMediaLibraryItem" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "file" JSONB NOT NULL,
    "caption" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMP(3),
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaMediaLibraryItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WaMediaLibraryItem_createdAt_idx" ON "WaMediaLibraryItem"("createdAt");
