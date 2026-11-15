-- The media proxy looks a media id up on WaMessage (its enumeration guard, then
-- the archived copy) for every photo, thumbnail, voice note and file the inbox
-- loads, and read the whole table each time without this. Additive only.
-- CreateIndex
CREATE INDEX "WaMessage_mediaId_idx" ON "WaMessage"("mediaId");
