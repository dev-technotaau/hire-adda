-- The Marketing Messages card counts sends through one endpoint (WaMessage.sentVia)
-- in a time window; without this it read every message of the window off the
-- createdAt index. Additive only.
-- CreateIndex
CREATE INDEX "WaMessage_sentVia_createdAt_idx" ON "WaMessage"("sentVia", "createdAt");

