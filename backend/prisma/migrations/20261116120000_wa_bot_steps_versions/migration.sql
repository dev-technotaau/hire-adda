-- Bot flows: condition, wait, API call, label, tag and go-to-flow steps; waits;
-- published versions (draft vs live); per-step reach and drop-off

-- AlterTable
ALTER TABLE "WaConversation" ADD COLUMN "flowWaitUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "WaBotFlow" ADD COLUMN "liveVersionId" TEXT,
ADD COLUMN "publishedAt" TIMESTAMP(3),
ADD COLUMN "draftUpdatedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "WaBotStep" ADD COLUMN "branches" JSONB,
ADD COLUMN "apiConfig" JSONB,
ADD COLUMN "failStepKey" TEXT,
ADD COLUMN "waitMinutes" INTEGER,
ADD COLUMN "targetFlowId" TEXT,
ADD COLUMN "action" TEXT;

-- CreateTable
CREATE TABLE "WaBotFlowVersion" (
    "id" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "note" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WaBotFlowVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WaBotStepStat" (
    "id" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "stepKey" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "reached" INTEGER NOT NULL DEFAULT 0,
    "dropped" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "WaBotStepStat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WaConversation_flowWaitUntil_idx" ON "WaConversation"("flowWaitUntil");

-- CreateIndex
CREATE UNIQUE INDEX "WaBotFlowVersion_flowId_number_key" ON "WaBotFlowVersion"("flowId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "WaBotStepStat_flowId_stepKey_day_key" ON "WaBotStepStat"("flowId", "stepKey", "day");

-- CreateIndex
CREATE INDEX "WaBotStepStat_flowId_day_idx" ON "WaBotStepStat"("flowId", "day");

-- AddForeignKey
ALTER TABLE "WaBotFlowVersion" ADD CONSTRAINT "WaBotFlowVersion_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "WaBotFlow"("id") ON DELETE CASCADE ON UPDATE CASCADE;
