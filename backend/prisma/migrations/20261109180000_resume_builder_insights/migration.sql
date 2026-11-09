-- CreateEnum
CREATE TYPE "ResumeBuilderAction" AS ENUM ('PREVIEW', 'GENERATE', 'USE_GENERATED');

-- CreateEnum
CREATE TYPE "ResumeBuilderOutcome" AS ENUM ('SUCCEEDED', 'FAILED', 'BLOCKED');

-- AlterTable
ALTER TABLE "ResumeParseUsage" ADD COLUMN     "attempts" INTEGER,
ADD COLUMN     "confidence" DOUBLE PRECISION,
ADD COLUMN     "durationMs" INTEGER,
ADD COLUMN     "educationCount" INTEGER,
ADD COLUMN     "error" TEXT,
ADD COLUMN     "experienceCount" INTEGER,
ADD COLUMN     "extractor" TEXT,
ADD COLUMN     "fileSize" INTEGER,
ADD COLUMN     "mimeType" TEXT,
ADD COLUMN     "skillCount" INTEGER,
ADD COLUMN     "warningCount" INTEGER;

-- CreateTable
CREATE TABLE "ResumeBuilderEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" "ResumeBuilderAction" NOT NULL,
    "templateId" TEXT,
    "outcome" "ResumeBuilderOutcome" NOT NULL DEFAULT 'SUCCEEDED',
    "premium" BOOLEAN NOT NULL DEFAULT false,
    "durationMs" INTEGER,
    "bytes" INTEGER,
    "sections" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "options" JSONB,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResumeBuilderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ResumeBuilderEvent_createdAt_idx" ON "ResumeBuilderEvent"("createdAt");

-- CreateIndex
CREATE INDEX "ResumeBuilderEvent_action_createdAt_idx" ON "ResumeBuilderEvent"("action", "createdAt");

-- CreateIndex
CREATE INDEX "ResumeBuilderEvent_templateId_createdAt_idx" ON "ResumeBuilderEvent"("templateId", "createdAt");

-- CreateIndex
CREATE INDEX "ResumeBuilderEvent_userId_createdAt_idx" ON "ResumeBuilderEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ResumeParseUsage_createdAt_idx" ON "ResumeParseUsage"("createdAt");

-- CreateIndex
CREATE INDEX "ResumeParseUsage_status_createdAt_idx" ON "ResumeParseUsage"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "ResumeBuilderEvent" ADD CONSTRAINT "ResumeBuilderEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

