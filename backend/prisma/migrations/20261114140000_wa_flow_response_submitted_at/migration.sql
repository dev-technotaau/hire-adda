-- Flow answers now follow the WhatsApp message-retention window: the hourly
-- prune deletes them by "submittedAt", and the Flow submissions page filters
-- and sorts on it.

-- CreateIndex
CREATE INDEX "WaFlowResponse_submittedAt_idx" ON "WaFlowResponse"("submittedAt");
