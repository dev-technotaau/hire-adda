-- Contact fields (typed, values in WaContact.attributes) and lead scoring

-- CreateEnum
CREATE TYPE "WaFieldType" AS ENUM ('TEXT', 'NUMBER', 'DATE', 'BOOLEAN', 'SELECT', 'EMAIL', 'URL', 'PHONE');

-- AlterTable
ALTER TABLE "WaContact" ADD COLUMN "score" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "scoreUpdatedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "WaSettings" ADD COLUMN "scoreWindowDays" INTEGER;

-- CreateTable
CREATE TABLE "WaContactField" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" "WaFieldType" NOT NULL DEFAULT 'TEXT',
    "options" TEXT[],
    "description" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaContactField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaScoreRule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "match" JSONB,
    "points" INTEGER NOT NULL,
    "limit" TEXT NOT NULL DEFAULT 'each',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaScoreRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaScoreEvent" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "ruleId" TEXT,
    "points" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaScoreEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WaContact_score_idx" ON "WaContact"("score" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "WaContactField_key_key" ON "WaContactField"("key");

-- CreateIndex
CREATE INDEX "WaContactField_position_idx" ON "WaContactField"("position");

-- CreateIndex
CREATE INDEX "WaScoreRule_isActive_event_idx" ON "WaScoreRule"("isActive", "event");

-- CreateIndex
CREATE INDEX "WaScoreEvent_contactId_createdAt_idx" ON "WaScoreEvent"("contactId", "createdAt");

-- CreateIndex
CREATE INDEX "WaScoreEvent_ruleId_contactId_createdAt_idx" ON "WaScoreEvent"("ruleId", "contactId", "createdAt");

-- CreateIndex
CREATE INDEX "WaScoreEvent_createdAt_idx" ON "WaScoreEvent"("createdAt");

-- AddForeignKey
ALTER TABLE "WaScoreEvent" ADD CONSTRAINT "WaScoreEvent_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "WaContact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaScoreEvent" ADD CONSTRAINT "WaScoreEvent_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "WaScoreRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;
