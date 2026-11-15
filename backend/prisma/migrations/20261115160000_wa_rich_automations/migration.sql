-- Rich automations: the welcome and away messages, FAQ answers, saved replies,
-- keyword rule replies and bot steps can each be any WhatsApp message (a photo,
-- video, audio, document or sticker, buttons, a list, a link button, a location,
-- contact cards, a template), not text only. A saved reply gets a "/" shortcut.
-- Their files are kept in WaAutoMedia. Additive only: the text columns stay.

-- AlterTable
ALTER TABLE "WaSettings" ADD COLUMN     "awayContent" JSONB,
ADD COLUMN     "welcomeContent" JSONB;

-- AlterTable
ALTER TABLE "WaCannedReply" ADD COLUMN     "content" JSONB,
ADD COLUMN     "shortcut" TEXT;

-- AlterTable
ALTER TABLE "WaFaq" ADD COLUMN     "answerContent" JSONB;

-- AlterTable
ALTER TABLE "WaKeywordRule" ADD COLUMN     "replyContent" JSONB;

-- AlterTable
ALTER TABLE "WaBotStep" ADD COLUMN     "content" JSONB,
ADD COLUMN     "menuFooter" TEXT,
ADD COLUMN     "menuHeader" JSONB;

-- CreateTable
CREATE TABLE "WaAutoMedia" (
    "key" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "owner" TEXT,
    "metaIds" JSONB,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaAutoMedia_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "WaCannedReply_shortcut_key" ON "WaCannedReply"("shortcut");

-- CreateIndex
CREATE INDEX "WaAutoMedia_owner_idx" ON "WaAutoMedia"("owner");

-- CreateIndex
CREATE INDEX "WaAutoMedia_createdAt_idx" ON "WaAutoMedia"("createdAt");
