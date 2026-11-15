-- The free assistant: FAQ answers, intent tags and handoff notes; a chat's intent and mood

-- AlterTable
ALTER TABLE "WaSettings" ADD COLUMN "assistFaqAnswer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "assistFaqMinConfidence" INTEGER NOT NULL DEFAULT 70,
ADD COLUMN "assistAutoTag" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "assistHandoffNote" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "assistIntents" JSONB;

-- AlterTable
ALTER TABLE "WaConversation" ADD COLUMN "intent" TEXT,
ADD COLUMN "sentiment" TEXT,
ADD COLUMN "sentimentScore" DOUBLE PRECISION,
ADD COLUMN "assistAt" TIMESTAMP(3);
