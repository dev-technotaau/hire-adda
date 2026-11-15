-- Flow tracking: an outbound message records the Flow it opened and its
-- flow_token, so the Flows page counts sends and exact completions (a send
-- whose token has a submission); a flow keeps Meta's health status. Additive only.
-- AlterTable
ALTER TABLE "WaMessage" ADD COLUMN     "flowMetaId" TEXT,
ADD COLUMN     "flowToken" TEXT;

-- AlterTable
ALTER TABLE "WaFlow" ADD COLUMN     "healthCheckedAt" TIMESTAMP(3),
ADD COLUMN     "healthStatus" JSONB;

-- CreateIndex
CREATE INDEX "WaMessage_flowMetaId_createdAt_idx" ON "WaMessage"("flowMetaId", "createdAt");

-- CreateIndex
CREATE INDEX "WaMessage_flowToken_idx" ON "WaMessage"("flowToken");
